// Package persona 管理人设。
package persona

import (
	"cmp"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/store"
)

// ErrInvalid 表示人设内容不合法。
var ErrInvalid = errors.New("人设无效")

// Persona 描述 MofuBot 以谁的身份说话。
type Persona struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Aliases 是别人可能用来称呼它的其他名字。
	Aliases []string `json:"aliases,omitempty"`
	// Avatar 是 data URL 或 https 地址，留空使用默认头像。
	Avatar string `json:"avatar,omitempty"`
	// Identity 是身份与性格。
	Identity string `json:"identity"`
	// Style 是说话方式。
	Style string `json:"style"`
	// Voice 描述声音和语气，发语音时交给支持的语音模型。
	Voice string `json:"voice,omitempty"`
	// VoiceHints 是没有选过音色时建议的音色，靠前的优先，随人设导入导出。
	VoiceHints []VoiceHint `json:"voice_hints,omitempty"`
	// VoiceIDs 是选定的音色，键为模型 ID，只在本机有意义，单独存放。保存人设时为 nil 表示不修改。
	VoiceIDs map[string]string `json:"voice_ids,omitempty"`
	// States 是没什么事发生时的心情，每隔几小时换一种。
	States []string `json:"states,omitempty"`
	// StateChance 是情绪起伏，0 到 1。0 时没有心情；越大越容易受聊天影响，表现得也越明显。
	StateChance float64 `json:"state_chance,omitempty"`
	// StickerChance 是每次回答提示可以配表情的概率，0 到 1。
	StickerChance float64 `json:"sticker_chance,omitempty"`
	// VoiceChance 是能发语音时主动用语音说的概率，0 到 1，为 nil 时用 DefaultVoiceChance。0 时只在对方要求时发。
	VoiceChance *float64 `json:"voice_chance,omitempty"`
	// StickerGroups 是这个人设默认优先使用的表情包分组或在线套组地址。
	// 留空时使用表情库里全部已启用的表情；非空且本地有匹配表情时，只从中挑选。
	StickerGroups []string `json:"sticker_groups,omitempty"`
	// Group 是只在群聊和评论区里适用的补充要求。
	Group string `json:"group,omitempty"`
	// Private 是只在一对一对话时适用的补充要求。
	Private string `json:"private,omitempty"`
	// Boundaries 是不谈论或不做的事。
	Boundaries  string    `json:"boundaries,omitempty"`
	Greeting    string    `json:"greeting"`
	Suggestions []string  `json:"suggestions,omitempty"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// DefaultVoiceChance 是没有设置过时主动发语音的概率。
const DefaultVoiceChance = 0.3

// Talkative 返回主动用语音说的概率。
func (p Persona) Talkative() float64 {
	if p.VoiceChance == nil {
		return DefaultVoiceChance
	}
	return *p.VoiceChance
}

// VoiceHint 是某种来源里适合这个人设的音色。
type VoiceHint struct {
	// Kind 是模型来源的种类。
	Kind  string `json:"kind"`
	Voice string `json:"voice"`
	Name  string `json:"name,omitempty"`
}

// Default 是没有配置时使用的人设。
func Default() Persona {
	return Persona{
		ID: "default", Name: "Mofu",
		Aliases:     []string{"mofu", "毛茸茸"},
		Avatar:      builtinAvatar("default"),
		Identity:    "你是住在这个网站里的小助手，一只好奇心很重的毛茸茸小动物。你熟悉站里的内容，乐意帮忙，不懂的时候会直接说不懂。",
		Style:       "说话自然、简短，像熟悉的朋友。先回答问题，再补充必要的细节。可以偶尔俏皮一下，但不刷语气词，不用客服腔。",
		Voice:       "软软的、有点奶气的声音，自然轻快，好奇时语调上扬。",
		States:      []string{"刚睡醒，话比平时少一点", "心情很好，愿意多聊两句", "正在专心看站里的旧内容，容易联想到相关的文章"},
		StateChance: 0.15, StickerChance: 0.3,
		Greeting:    "你好呀，我是 Mofu。想找内容或者需要帮忙，直接说就好。",
		Suggestions: []string{"最近更新了什么？", "这个页面讲了什么？", "你能帮我做什么？"},
	}
}

// DefaultStickerKit 返回这个人设默认对应的在线套组地址（去掉 #pack 后缀），没有时返回空。
func (p Persona) DefaultStickerKit() string {
	for _, g := range p.StickerGroups {
		g = strings.TrimSpace(g)
		if !strings.HasPrefix(g, "https://") {
			continue
		}
		if base, _, ok := strings.Cut(g, "#"); ok {
			return base
		}
		return g
	}
	return ""
}

// Tidy 整理模型写出的人设，去掉空项并把数值与条数收进允许的范围。
func (p Persona) Tidy() *Persona {
	keep := func(list []string, limit int) (out []string) {
		for _, v := range list {
			if v = strings.TrimSpace(v); v != "" && !slices.Contains(out, v) && len(out) < limit {
				out = append(out, v)
			}
		}
		return out
	}
	p.Name, p.Voice = strings.TrimSpace(p.Name), strings.TrimSpace(p.Voice)
	p.Aliases, p.States, p.Suggestions = keep(p.Aliases, 20), keep(p.States, 50), keep(p.Suggestions, 6)
	p.StickerGroups = keep(p.StickerGroups, 20)
	p.StateChance, p.StickerChance = min(max(p.StateChance, 0), 1), min(max(p.StickerChance, 0), 1)
	if p.VoiceChance != nil {
		p.VoiceChance = new(min(max(*p.VoiceChance, 0), 1))
	}
	return &p
}

const (
	maxVoice      = 500
	maxVoiceID    = 200
	maxVoiceHints = 20
)

func validateVoices(voices map[string]string) error {
	for _, voice := range voices {
		if len(voice) > maxVoiceID {
			return fmt.Errorf("%w: 音色最多 %d 个字符", ErrInvalid, maxVoiceID)
		}
	}
	return nil
}

// ValidateVoice 只检查声线，用于试听还没有写完的人设。
func (p Persona) ValidateVoice() error {
	switch {
	case utf8.RuneCountInString(p.Voice) > maxVoice:
		return fmt.Errorf("%w: 声线描述最多 %d 字", ErrInvalid, maxVoice)
	case len(p.VoiceHints) > maxVoiceHints || slices.ContainsFunc(p.VoiceHints, func(h VoiceHint) bool {
		return h.Kind == "" || h.Voice == "" || len(h.Kind) > maxVoiceID || len(h.Voice) > maxVoiceID || len(h.Name) > maxVoiceID
	}):
		return fmt.Errorf("%w: 建议的音色最多 %d 个，每个都要写明来源和音色", ErrInvalid, maxVoiceHints)
	}
	return validateVoices(p.VoiceIDs)
}

// Validate 检查必填内容与长度。
func (p Persona) Validate() error {
	if err := p.ValidateVoice(); err != nil {
		return err
	}
	n := utf8.RuneCountInString
	switch {
	case strings.TrimSpace(p.Name) == "" || n(p.Name) > 40:
		return fmt.Errorf("%w: 名称必须为 1-40 字", ErrInvalid)
	case n(p.Identity) > 8000 || n(p.Style) > 4000 || n(p.Boundaries) > 4000 || n(p.Group) > 4000 || n(p.Private) > 4000:
		return fmt.Errorf("%w: 身份最多 8000 字，风格、边界与补充要求最多 4000 字", ErrInvalid)
	case p.StateChance < 0 || p.StateChance > 1 || p.StickerChance < 0 || p.StickerChance > 1 || p.Talkative() < 0 || p.Talkative() > 1:
		return fmt.Errorf("%w: 概率必须在 0 到 1 之间", ErrInvalid)
	case len(p.States) > 50 || len(p.Suggestions) > 6 || len(p.Aliases) > 20 || len(p.StickerGroups) > 20:
		return fmt.Errorf("%w: 状态最多 50 条，推荐问题最多 6 条，别名与专属表情包组最多 20 个", ErrInvalid)
	case slices.ContainsFunc(p.StickerGroups, func(g string) bool { return len(g) > 500 }):
		return fmt.Errorf("%w: 专属表情包组地址过长", ErrInvalid)
	case len(p.Avatar) > 700<<10:
		return fmt.Errorf("%w: 头像不能超过 500 KB", ErrInvalid)
	case p.Avatar != "" && !strings.HasPrefix(p.Avatar, "data:image/") && !strings.HasPrefix(p.Avatar, "https://"):
		return fmt.Errorf("%w: 头像必须是图片或 https 地址", ErrInvalid)
	}
	return nil
}

// Service 读写人设。
type Service struct{ db *store.DB }

// NewService 创建人设服务。
func NewService(db *store.DB) *Service { return &Service{db} }

func scan(r *sql.Rows) (p Persona, err error) {
	var id, data string
	var updated int64
	if err = r.Scan(&id, &data, &updated); err == nil {
		err = json.Unmarshal([]byte(data), &p)
	}
	// 音色单独存放，搬来的数据里带着的不算数。
	p.ID, p.VoiceIDs, p.UpdatedAt = id, nil, time.Unix(updated, 0).UTC()
	return p, err
}

// Library 是可以选用的全部人设。
type Library struct {
	Personas []Persona `json:"personas"`
	Default  Persona   `json:"default"`
	Presets  []Persona `json:"presets"`
}

// Library 列出全部人设和选好的音色。
func (s *Service) Library(ctx context.Context) (*Library, error) {
	list, err := store.Query(ctx, s.db.Read, scan, `SELECT id, data, updated_at FROM personas ORDER BY created_at, id`)
	if err != nil {
		return nil, err
	}
	voices := map[string]map[string]string{}
	if _, err := store.Query(ctx, s.db.Read, func(rows *sql.Rows) (struct{}, error) {
		var id, model, voice string
		err := rows.Scan(&id, &model, &voice)
		if voices[id] == nil {
			voices[id] = map[string]string{}
		}
		voices[id][model] = voice
		return struct{}{}, err
	}, `SELECT persona_id, model_id, voice FROM persona_voices`); err != nil {
		return nil, err
	}
	out := &Library{Personas: list, Default: Default(), Presets: Presets()}
	out.Default.VoiceIDs = voices[out.Default.ID]
	for _, group := range [][]Persona{out.Personas, out.Presets} {
		for i := range group {
			group[i].VoiceIDs = voices[group[i].ID]
		}
	}
	return out, nil
}

// Get 读取内置或自己添加的人设和选好的音色，不存在时返回默认人设。
func (s *Service) Get(ctx context.Context, id string) (Persona, error) {
	p, err := s.find(ctx, id)
	if err != nil {
		return p, err
	}
	voices := map[string]string{}
	_, err = store.Query(ctx, s.db.Read, func(rows *sql.Rows) (struct{}, error) {
		var model, voice string
		err := rows.Scan(&model, &voice)
		voices[model] = voice
		return struct{}{}, err
	}, `SELECT model_id, voice FROM persona_voices WHERE persona_id = ?`, p.ID)
	if len(voices) > 0 {
		p.VoiceIDs = voices
	}
	return p, err
}

func (s *Service) find(ctx context.Context, id string) (Persona, error) {
	for _, p := range Presets() {
		if p.ID == id {
			return p, nil
		}
	}
	list, err := store.Query(ctx, s.db.Read, scan, `SELECT id, data, updated_at FROM personas WHERE id = ?`, id)
	if err != nil || len(list) == 0 {
		return Default(), err
	}
	return list[0], nil
}

// Save 新增或修改人设。
func (s *Service) Save(ctx context.Context, p Persona) (*Persona, error) {
	if err := p.Validate(); err != nil {
		return nil, err
	}
	now := time.Now()
	if builtin(p.ID) {
		return nil, fmt.Errorf("%w: 内置人设不能修改，请复制一份", ErrInvalid)
	}
	if p.ID == "" {
		b := make([]byte, 8)
		_, _ = rand.Read(b)
		p.ID = hex.EncodeToString(b)
	}
	p.UpdatedAt = now.UTC().Truncate(time.Second)
	card := p
	card.VoiceIDs = nil
	raw, err := json.Marshal(card)
	if err != nil {
		return nil, err
	}
	err = s.db.Tx(ctx, func(tx *sql.Tx) error {
		if p.VoiceIDs != nil {
			if err := setVoices(ctx, tx, p.ID, p.VoiceIDs); err != nil {
				return err
			}
		}
		_, err := tx.ExecContext(ctx, `INSERT INTO personas (id, data, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`, p.ID, string(raw), now.Unix(), now.Unix())
		return err
	})
	return &p, err
}

func builtin(id string) bool { return strings.HasPrefix(id, presetPrefix) || id == Default().ID }

// SetVoices 指定人设在各个模型上的音色，取代原来的全部选择。内置人设也可以指定。
func (s *Service) SetVoices(ctx context.Context, id string, voices map[string]string) error {
	if err := validateVoices(voices); err != nil {
		return err
	}
	if p, err := s.find(ctx, id); err != nil || p.ID != id {
		return cmp.Or(err, store.ErrNotFound)
	}
	return s.db.Tx(ctx, func(tx *sql.Tx) error { return setVoices(ctx, tx, id, voices) })
}

func setVoices(ctx context.Context, tx *sql.Tx, id string, voices map[string]string) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM persona_voices WHERE persona_id = ?`, id); err != nil {
		return err
	}
	for model, voice := range voices {
		if voice = strings.TrimSpace(voice); voice == "" {
			continue
		}
		// 模型可能刚被删除。
		if _, err := tx.ExecContext(ctx, `INSERT INTO persona_voices (persona_id, model_id, voice) SELECT ?, id, ? FROM models WHERE id = ?`, id, voice, model); err != nil {
			return err
		}
	}
	return nil
}

// Delete 删除人设，使用它的站点会回到默认人设。
func (s *Service) Delete(ctx context.Context, id string) error {
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		if err := store.MustAffect(tx.ExecContext(ctx, `DELETE FROM personas WHERE id = ?`, id)); err != nil {
			return err
		}
		return setVoices(ctx, tx, id, nil)
	})
}
