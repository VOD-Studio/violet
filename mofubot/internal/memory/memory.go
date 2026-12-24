// Package memory 保存并回忆用户在聊天中透露的长期信息。
//
// 记忆按网站与用户隔离，只为登录用户保存，用户可以随时查看、删除和关闭。
package memory

import (
	"cmp"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/knowledge"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/store"
)

const (
	// maxPerOwner 是每个用户的记忆上限，超出后淘汰最不重要且最久未用的。
	maxPerOwner = 300
	maxContent  = 500
	maxProfile  = 600
)

// ErrInvalid 表示记忆内容不合法。
var ErrInvalid = errors.New("记忆无效")

// 记忆种类。
var kinds = []string{"fact", "preference", "event", "relation"}

// Memory 是一条记忆。
type Memory struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	// Content 是第三人称的一句话。
	Content string `json:"content"`
	// Importance 从 1 到 5。
	Importance int       `json:"importance"`
	Entities   []string  `json:"entities"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`

	vector      []byte
	vectorModel string
	recalledAt  time.Time
}

// Owner 标识某个网站中的一个用户。
type Owner struct{ SiteID, ID string }

// Service 管理长期记忆。
type Service struct {
	db       *store.DB
	models   *models.Service
	settings *settings.Service

	mu       sync.Mutex
	learning map[Owner]bool
	// failed 记录上次整理失败的时间，避免模型异常时每条消息都重试。
	failed map[Owner]time.Time
}

// New 创建记忆服务。
func New(db *store.DB, m *models.Service, s *settings.Service) *Service {
	return &Service{db: db, models: m, settings: s, learning: map[Owner]bool{}, failed: map[Owner]time.Time{}}
}

func newID() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// State 是用户的记忆开关与画像。
type State struct {
	// Available 表示网站开启了长期记忆。
	Available bool `json:"available"`
	Enabled   bool `json:"enabled"`
	// Shared 表示本人同意聊天窗口与聊天室共用关于他的记忆，默认关闭。
	Shared bool `json:"shared"`
	// Rooms 表示网站有聊天室，此时 Shared 才有意义。
	Rooms   bool   `json:"rooms"`
	Profile string `json:"profile"`
	learned int64
}

// State 读取用户的记忆状态。
func (s *Service) State(ctx context.Context, o Owner) (State, error) {
	v := State{Enabled: true}
	site, err := s.settings.Get(ctx, o.SiteID)
	if err != nil {
		return v, err
	}
	// 访客编号可以随意更换，不足以证明是同一个人。
	v.Available = site.Memory && strings.HasPrefix(o.ID, "user:")
	if err = s.db.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM chat_rooms WHERE site_id = ? AND comments = 0)`, o.SiteID).Scan(&v.Rooms); err != nil {
		return v, err
	}
	err = s.db.Read.QueryRowContext(ctx, `SELECT enabled, shared, profile, learned FROM memory_owners WHERE site_id = ? AND owner = ?`, o.SiteID, o.ID).Scan(&v.Enabled, &v.Shared, &v.Profile, &v.learned)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return v, err
}

func (s State) active() bool { return s.Available && s.Enabled }

// SetEnabled 打开或关闭用户的记忆。关闭期间的对话以后也不会被整理，与聊天室共用也需要重新同意。
func (s *Service) SetEnabled(ctx context.Context, o Owner, enabled bool) error {
	_, err := s.db.Write.ExecContext(ctx, `INSERT INTO memory_owners (site_id, owner, enabled, learned) VALUES (?, ?, ?, (SELECT coalesce(max(id), 0) FROM messages))
		ON CONFLICT (site_id, owner) DO UPDATE SET enabled = excluded.enabled, learned = excluded.learned, shared = shared AND excluded.enabled`, o.SiteID, o.ID, enabled)
	return err
}

// SetShared 记录本人是否同意聊天窗口与聊天室共用关于他的记忆，记忆关闭时始终不共用。
func (s *Service) SetShared(ctx context.Context, o Owner, shared bool) error {
	_, err := s.db.Write.ExecContext(ctx, `INSERT INTO memory_owners (site_id, owner, shared) VALUES (?, ?, ?) ON CONFLICT (site_id, owner) DO UPDATE SET shared = excluded.shared AND enabled`, o.SiteID, o.ID, shared)
	return err
}

// said 列出聊天室里记住的、关于本人的事，包括他绑定的其他平台账号说过的。
func (s *Service) said(ctx context.Context, o Owner) ([]Memory, error) {
	return store.Query(ctx, s.db.Read, func(r *sql.Rows) (m Memory, err error) {
		var things string
		var updated int64
		if err = r.Scan(&m.ID, &m.Content, &things, &m.Importance, &m.vector, &m.vectorModel, &updated); err == nil {
			err = json.Unmarshal([]byte(things), &m.Entities)
		}
		m.UpdatedAt = time.Unix(updated, 0).UTC()
		return m, err
	}, `SELECT m.id, m.content, m.things, m.importance, m.vector, m.vector_model, m.updated_at
		FROM room_memories m JOIN chat_rooms r ON r.site_id = m.site_id AND r.id = m.room_id
		WHERE m.site_id = ?1 AND r.remember = 1 AND r.comments = 0 AND (m.person = ?2
			OR m.person IN (SELECT p.kind || ':' || l.person FROM platform_links l JOIN platforms p ON p.id = l.platform_id WHERE p.site_id = ?1 AND l.owner = ?3))
		ORDER BY m.updated_at DESC, m.id`, o.SiteID, strings.TrimPrefix(o.ID, "user:"), o.ID)
}

// List 按更新时间倒序列出用户的记忆。
func (s *Service) List(ctx context.Context, o Owner) ([]Memory, error) {
	return store.Query(ctx, s.db.Read, func(r *sql.Rows) (m Memory, err error) {
		var entities string
		var created, updated, recalled int64
		if err = r.Scan(&m.ID, &m.Kind, &m.Content, &m.Importance, &entities, &m.vector, &m.vectorModel, &created, &updated, &recalled); err == nil {
			err = json.Unmarshal([]byte(entities), &m.Entities)
		}
		m.CreatedAt, m.UpdatedAt, m.recalledAt = time.Unix(created, 0).UTC(), time.Unix(updated, 0).UTC(), time.Unix(recalled, 0).UTC()
		return m, err
	}, `SELECT id, kind, content, importance, entities, vector, vector_model, created_at, updated_at, recalled_at FROM memories WHERE site_id = ? AND owner = ? ORDER BY updated_at DESC, id`, o.SiteID, o.ID)
}

func (m *Memory) normalize() error {
	m.Content = strings.TrimSpace(m.Content)
	if n := utf8.RuneCountInString(m.Content); n == 0 || n > maxContent {
		return fmt.Errorf("%w: 内容必须为 1-%d 字", ErrInvalid, maxContent)
	}
	if !slices.Contains(kinds, m.Kind) {
		m.Kind = "fact"
	}
	m.Importance = min(max(m.Importance, 1), 5)
	entities := []string{}
	for _, e := range m.Entities {
		if e = strings.TrimSpace(e); e != "" && utf8.RuneCountInString(e) <= 40 && len(entities) < 8 && !slices.Contains(entities, e) {
			entities = append(entities, e)
		}
	}
	m.Entities = entities
	return nil
}

// change 是对一个用户记忆的一组修改，在同一个事务中生效。
type change struct {
	add    []Memory
	update []Memory
	remove []string
	// profile 为 nil 时保持不变。
	profile *string
	// learned 大于 0 时把整理进度从 from 推进到 learned。
	from, learned int64
}

func (s *Service) apply(ctx context.Context, o Owner, c change) error {
	now := time.Now().Unix()
	for _, list := range [][]Memory{c.add, c.update} {
		for i := range list {
			if err := list[i].normalize(); err != nil {
				return err
			}
		}
		s.embed(ctx, o, list)
	}
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		exec := func(query string, args ...any) error {
			_, err := tx.ExecContext(ctx, query, args...)
			return err
		}
		if err := exec(`INSERT INTO memory_owners (site_id, owner) VALUES (?, ?) ON CONFLICT DO NOTHING`, o.SiteID, o.ID); err != nil {
			return err
		}
		if c.learned > 0 {
			// 整理期间用户可能关闭或删除了记忆，进度会随之改变，此时放弃结果。
			err := store.MustAffect(tx.ExecContext(ctx, `UPDATE memory_owners SET learned = ? WHERE site_id = ? AND owner = ? AND enabled = 1 AND learned = ?`, c.learned, o.SiteID, o.ID, c.from))
			if errors.Is(err, store.ErrNotFound) {
				return nil
			}
			if err != nil {
				return err
			}
		}
		for _, id := range c.remove {
			if err := exec(`DELETE FROM memories WHERE id = ? AND site_id = ? AND owner = ?`, id, o.SiteID, o.ID); err != nil {
				return err
			}
		}
		for _, m := range c.update {
			entities, _ := json.Marshal(m.Entities)
			if err := exec(`UPDATE memories SET kind = ?, content = ?, importance = ?, entities = ?, vector = ?, vector_model = ?, updated_at = ? WHERE id = ? AND site_id = ? AND owner = ?`,
				m.Kind, m.Content, m.Importance, string(entities), m.vector, m.vectorModel, now, m.ID, o.SiteID, o.ID); err != nil {
				return err
			}
		}
		for _, m := range c.add {
			entities, _ := json.Marshal(m.Entities)
			if err := exec(`INSERT INTO memories (id, site_id, owner, kind, content, importance, entities, vector, vector_model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				cmp.Or(m.ID, newID()), o.SiteID, o.ID, m.Kind, m.Content, m.Importance, string(entities), m.vector, m.vectorModel, now, now); err != nil {
				return err
			}
		}
		if c.profile != nil {
			if err := exec(`UPDATE memory_owners SET profile = ? WHERE site_id = ? AND owner = ?`, *c.profile, o.SiteID, o.ID); err != nil {
				return err
			}
		}
		return exec(`DELETE FROM memories WHERE id IN (SELECT id FROM memories WHERE site_id = ? AND owner = ? ORDER BY importance DESC, max(updated_at, recalled_at) DESC LIMIT -1 OFFSET ?)`, o.SiteID, o.ID, maxPerOwner)
	})
}

// embed 补上向量。向量服务不可用时仍保存记忆，回忆时改用关键词。
func (s *Service) embed(ctx context.Context, o Owner, list []Memory) {
	if len(list) == 0 || s.models.EmbeddingModel(ctx) == "" {
		return
	}
	texts := make([]string, len(list))
	for i, m := range list {
		texts[i] = m.Content
	}
	vectors, model, err := s.models.Embed(ctx, o.SiteID, texts)
	if err != nil {
		slog.Warn("计算记忆向量失败", "error", err)
		return
	}
	for i := range list {
		list[i].vector, list[i].vectorModel = knowledge.EncodeVector(vectors[i]), model
	}
}

// Delete 删除一条记忆。画像由记忆归纳而来，一并清空以免继续使用已删除的内容。
func (s *Service) Delete(ctx context.Context, o Owner, id string) error {
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		if err := store.MustAffect(tx.ExecContext(ctx, `DELETE FROM memories WHERE id = ? AND site_id = ? AND owner = ?`, id, o.SiteID, o.ID)); err != nil {
			return err
		}
		return forget(ctx, tx, o)
	})
}

// Clear 删除用户的全部记忆。
func (s *Service) Clear(ctx context.Context, o Owner) error {
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `DELETE FROM memories WHERE site_id = ? AND owner = ?`, o.SiteID, o.ID); err != nil {
			return err
		}
		return forget(ctx, tx, o)
	})
}

// forget 清空画像，并把已有消息标记为整理过，避免删除的内容从旧对话中再次学到。
func forget(ctx context.Context, tx *sql.Tx, o Owner) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO memory_owners (site_id, owner, learned) VALUES (?, ?, (SELECT coalesce(max(id), 0) FROM messages))
		ON CONFLICT (site_id, owner) DO UPDATE SET profile = '', learned = excluded.learned`, o.SiteID, o.ID)
	return err
}

const recallLimit = 6

// Recall 找出与文本相关的记忆，并沿共同的实体补充关联内容。
func (s *Service) Recall(ctx context.Context, o Owner, text string, limit int) ([]Memory, error) {
	all, err := s.List(ctx, o)
	if err != nil {
		return nil, err
	}
	out := s.pick(ctx, o, all, text, limit)
	s.touch(ctx, out)
	return out, nil
}

func (s *Service) pick(ctx context.Context, o Owner, all []Memory, text string, limit int) []Memory {
	if len(all) == 0 {
		return nil
	}
	query, model := s.queryVector(ctx, o, text)
	terms := knowledge.Terms(text)
	now := time.Now()
	type scored struct {
		Memory
		score float64
	}
	var hits []scored
	for _, m := range all {
		lower, matched := strings.ToLower(m.Content+" "+strings.Join(m.Entities, " ")), 0
		for _, t := range terms {
			if strings.Contains(lower, t) {
				matched++
			}
		}
		// 长句里只要有两三个词命中就算相关，因此不按全部词数归一。
		relevance := min(float64(matched)/3, 1)
		if len(query) > 0 && m.vectorModel == model {
			if v := knowledge.Similarity(query, m.vector); v > 0.4 {
				relevance += v
			}
		}
		if relevance == 0 {
			continue
		}
		age := now.Sub(m.UpdatedAt).Hours() / 24 / 180
		hits = append(hits, scored{m, relevance + float64(m.Importance)*0.05 - min(age, 1)*0.1})
	}
	rank := func() {
		slices.SortStableFunc(hits, func(a, b scored) int { return cmp.Compare(b.score, a.score) })
	}
	rank()
	hits = hits[:min(len(hits), limit)]
	for _, h := range slices.Clone(hits[:min(len(hits), 3)]) {
		for _, m := range all {
			related := slices.ContainsFunc(m.Entities, func(e string) bool { return slices.Contains(h.Entities, e) })
			if related && !slices.ContainsFunc(hits, func(v scored) bool { return v.ID == m.ID }) {
				hits = append(hits, scored{m, h.score / 2})
			}
		}
	}
	rank()
	out := make([]Memory, 0, limit)
	for _, h := range hits[:min(len(hits), limit)] {
		out = append(out, h.Memory)
	}
	return out
}

func (s *Service) queryVector(ctx context.Context, o Owner, text string) ([]byte, string) {
	if s.models.EmbeddingModel(ctx) == "" {
		return nil, ""
	}
	// 回忆发生在回答之前，不能让向量服务拖慢每一次对话。
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	vectors, model, err := s.models.Embed(ctx, o.SiteID, []string{text})
	if err != nil {
		slog.Warn("回忆时计算向量失败，改用关键词", "error", err)
		return nil, ""
	}
	return knowledge.EncodeVector(vectors[0]), model
}

func (s *Service) touch(ctx context.Context, list []Memory) {
	now := time.Now().Unix()
	for _, m := range list {
		if _, err := s.db.Write.ExecContext(ctx, `UPDATE memories SET recalled_at = ? WHERE id = ?`, now, m.ID); err != nil {
			slog.Warn("记录回忆时间失败", "error", err)
			return
		}
	}
}
