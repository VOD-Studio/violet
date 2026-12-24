// Package site 管理接入的网站及其推送的内容和登记的功能。
package site

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

// ErrInvalid 表示网站提交的数据不符合协议。
var ErrInvalid = errors.New("请求不符合协议")

// ErrUnauthorized 表示站点密钥无效或站点已停用。
var ErrUnauthorized = errors.New("站点密钥无效")

// Site 是一个接入的网站。
type Site struct {
	ID          string         `json:"id"`
	Name        string         `json:"name"`
	Enabled     bool           `json:"enabled"`
	Hello       protocol.Hello `json:"hello"`
	CreatedAt   time.Time      `json:"created_at"`
	ConnectedAt time.Time      `json:"connected_at"`
}

// AllowsOrigin 判断页面来源是否可以嵌入聊天窗口。
func (s Site) AllowsOrigin(origin string) bool { return slices.Contains(s.Hello.Origins, origin) }

// VerifyIdentity 校验该网站签发的用户身份。
func (s Site) VerifyIdentity(token string, now time.Time) (*protocol.Identity, error) {
	keys := make(map[string]ed25519.PublicKey, len(s.Hello.IdentityKeys))
	for _, k := range s.Hello.IdentityKeys {
		if key, err := k.Decode(); err == nil {
			keys[k.ID] = key
		}
	}
	return protocol.VerifyIdentity(token, keys, now)
}

// DocumentObserver 在内容写入或删除的同一事务内得到通知，用于维护检索索引。
type DocumentObserver interface {
	DocumentSaved(ctx context.Context, tx *sql.Tx, siteID string, rowID int64, doc protocol.Document) error
	DocumentRemoved(ctx context.Context, tx *sql.Tx, siteID string, rowID int64) error
}

// Service 是站点数据的读写入口。
type Service struct {
	db       *store.DB
	observer DocumentObserver
	now      func() time.Time
}

// NewService 创建站点服务。observer 可以为空。
func NewService(db *store.DB, observer DocumentObserver) *Service {
	return &Service{db: db, observer: observer, now: time.Now}
}

func randomToken(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func newKey() (key string, hash []byte) {
	key = "mofu_sk_" + randomToken(24)
	sum := sha256.Sum256([]byte(key))
	return key, sum[:]
}

// Create 登记网站并返回只显示一次的站点密钥。
func (s *Service) Create(ctx context.Context, name string) (*Site, string, error) {
	name = strings.TrimSpace(name)
	if name == "" || len(name) > 100 {
		return nil, "", fmt.Errorf("%w: 站点名称必须为 1-100 字节", ErrInvalid)
	}
	key, hash := newKey()
	site := &Site{ID: "site_" + randomToken(8), Name: name, Enabled: true, CreatedAt: s.now().UTC().Truncate(time.Second)}
	_, err := s.db.Write.ExecContext(ctx, `INSERT INTO sites (id, name, key_hash, created_at) VALUES (?, ?, ?, ?)`,
		site.ID, site.Name, hash, site.CreatedAt.Unix())
	return site, key, err
}

// EnsureKey 让指定名称的站点使用给定密钥，供容器编排时预先约定密钥。
func (s *Service) EnsureKey(ctx context.Context, name, key string) (*Site, error) {
	if len(key) < 32 {
		return nil, fmt.Errorf("%w: 站点密钥至少 32 个字符", ErrInvalid)
	}
	sum := sha256.Sum256([]byte(key))
	if site, err := s.Authenticate(ctx, key); err == nil {
		return site, nil
	}
	var id string
	err := s.db.Read.QueryRowContext(ctx, `SELECT id FROM sites WHERE name = ? ORDER BY created_at LIMIT 1`, name).Scan(&id)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		site, _, err := s.Create(ctx, name)
		if err != nil {
			return nil, err
		}
		id = site.ID
	case err != nil:
		return nil, err
	}
	if _, err := s.db.Write.ExecContext(ctx, `UPDATE sites SET key_hash = ? WHERE id = ?`, sum[:], id); err != nil {
		return nil, err
	}
	return s.Get(ctx, id)
}

// RotateKey 更换站点密钥，旧密钥立即失效。
func (s *Service) RotateKey(ctx context.Context, id string) (string, error) {
	key, hash := newKey()
	return key, s.update(ctx, `UPDATE sites SET key_hash = ? WHERE id = ?`, hash, id)
}

// SetEnabled 启用或停用站点。
func (s *Service) SetEnabled(ctx context.Context, id string, enabled bool) error {
	return s.update(ctx, `UPDATE sites SET enabled = ? WHERE id = ?`, enabled, id)
}

// Delete 删除站点及其全部数据。
func (s *Service) Delete(ctx context.Context, id string) error {
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		if err := s.removeDocuments(ctx, tx, id, `SELECT rowid FROM documents WHERE site_id = ?`, id); err != nil {
			return err
		}
		return affected(tx.ExecContext(ctx, `DELETE FROM sites WHERE id = ?`, id))
	})
}

func affected(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return errors.Join(err, store.ErrNotFound)
	}
	return nil
}

func (s *Service) update(ctx context.Context, query string, args ...any) error {
	return affected(s.db.Write.ExecContext(ctx, query, args...))
}

const siteColumns = `id, name, enabled, hello, created_at, connected_at`

func scanSite(row interface{ Scan(...any) error }) (*Site, error) {
	var (
		site               Site
		hello              string
		created, connected int64
	)
	if err := row.Scan(&site.ID, &site.Name, &site.Enabled, &hello, &created, &connected); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, store.ErrNotFound
		}
		return nil, err
	}
	site.CreatedAt = time.Unix(created, 0).UTC()
	if connected > 0 {
		site.ConnectedAt = time.Unix(connected, 0).UTC()
	}
	return &site, json.Unmarshal([]byte(hello), &site.Hello)
}

// SetReleases 替换网站的版本更新。
func (s *Service) SetReleases(ctx context.Context, id string, list []protocol.Release) error {
	if len(list) > protocol.MaxReleases {
		return fmt.Errorf("%w: 版本更新最多 %d 个", ErrInvalid, protocol.MaxReleases)
	}
	for _, r := range list {
		if err := r.Validate(); err != nil {
			return fmt.Errorf("%w: %w", ErrInvalid, err)
		}
	}
	list = slices.Clone(list)
	slices.SortStableFunc(list, func(a, b protocol.Release) int { return b.PublishedAt.Compare(a.PublishedAt) })
	data, err := json.Marshal(list)
	if err != nil {
		return err
	}
	return s.update(ctx, `UPDATE sites SET releases = ? WHERE id = ?`, string(data), id)
}

// Releases 返回网站的版本更新，最新的在前。
func (s *Service) Releases(ctx context.Context, id string) (list []protocol.Release, err error) {
	var data string
	if err := s.db.Read.QueryRowContext(ctx, `SELECT releases FROM sites WHERE id = ?`, id).Scan(&data); err != nil {
		return nil, err
	}
	return list, json.Unmarshal([]byte(data), &list)
}

// Get 返回一个站点。
func (s *Service) Get(ctx context.Context, id string) (*Site, error) {
	return scanSite(s.db.Read.QueryRowContext(ctx, `SELECT `+siteColumns+` FROM sites WHERE id = ?`, id))
}

// List 按创建时间列出站点。
func (s *Service) List(ctx context.Context) ([]Site, error) {
	rows, err := s.db.Read.QueryContext(ctx, `SELECT `+siteColumns+` FROM sites ORDER BY created_at, id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	sites := []Site{}
	for rows.Next() {
		site, err := scanSite(rows)
		if err != nil {
			return nil, err
		}
		sites = append(sites, *site)
	}
	return sites, rows.Err()
}

// Authenticate 用站点密钥找到已启用的站点。
func (s *Service) Authenticate(ctx context.Context, key string) (*Site, error) {
	sum := sha256.Sum256([]byte(key))
	site, err := scanSite(s.db.Read.QueryRowContext(ctx, `SELECT `+siteColumns+` FROM sites WHERE key_hash = ? AND enabled = 1`, sum[:]))
	if errors.Is(err, store.ErrNotFound) {
		return nil, ErrUnauthorized
	}
	return site, err
}

// Hello 保存网站的登记信息。
func (s *Service) Hello(ctx context.Context, siteID string, h protocol.Hello) (*protocol.HelloResponse, error) {
	if h.ProtocolVersion != protocol.Version {
		return nil, fmt.Errorf("%w: 协议版本 %d 不受支持，需要 %d", ErrInvalid, h.ProtocolVersion, protocol.Version)
	}
	for _, o := range h.Origins {
		u, err := url.Parse(o)
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.Scheme+"://"+u.Host != o {
			return nil, fmt.Errorf("%w: origin %q 应形如 https://example.com", ErrInvalid, o)
		}
	}
	for _, k := range h.IdentityKeys {
		if _, err := k.Decode(); err != nil {
			return nil, fmt.Errorf("%w: %w", ErrInvalid, err)
		}
	}
	for i, c := range h.Cards {
		if c.Type == "" || strings.TrimSpace(c.Description) == "" || slices.ContainsFunc(h.Cards[:i], func(v protocol.CardKind) bool { return v.Type == c.Type }) {
			return nil, fmt.Errorf("%w: 卡片种类需要不重复的 type 和 description", ErrInvalid)
		}
	}
	if len(h.Emojis) > protocol.MaxEmojis || slices.ContainsFunc(h.Emojis, func(v string) bool {
		return v == "" || len(v) > protocol.MaxEmojiBytes || strings.ContainsFunc(v, unicode.IsSpace)
	}) {
		return nil, fmt.Errorf("%w: emojis 最多 %d 个，每个 1-%d 字节且不含空白", ErrInvalid, protocol.MaxEmojis, protocol.MaxEmojiBytes)
	}
	data, err := json.Marshal(h)
	if err != nil {
		return nil, err
	}
	if err := s.update(ctx, `UPDATE sites SET hello = ?, connected_at = ? WHERE id = ?`, string(data), s.now().Unix(), siteID); err != nil {
		return nil, err
	}
	counts, err := s.Counts(ctx, siteID)
	return &protocol.HelloResponse{SiteID: siteID, ProtocolVersion: protocol.Version, Documents: counts.Documents, Functions: counts.Functions}, err
}

// Counts 是网站推送的内容与登记的功能数量。
type Counts struct {
	Documents int `json:"documents"`
	Functions int `json:"functions"`
}

// Counts 统计站点的内容与功能数量。
func (s *Service) Counts(ctx context.Context, siteID string) (c Counts, err error) {
	err = s.db.Read.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM documents WHERE site_id = ?1 AND added = 0), (SELECT count(*) FROM functions WHERE site_id = ?1)`, siteID).
		Scan(&c.Documents, &c.Functions)
	return c, err
}

// PushDocuments 新增或覆盖内容。整批在一个事务内完成。
func (s *Service) PushDocuments(ctx context.Context, siteID string, docs []protocol.Document) error {
	if len(docs) == 0 || len(docs) > protocol.MaxDocumentsPerPush {
		return fmt.Errorf("%w: 每次推送 1-%d 份内容", ErrInvalid, protocol.MaxDocumentsPerPush)
	}
	for _, d := range docs {
		if err := d.Validate(); err != nil {
			return fmt.Errorf("%w: %w", ErrInvalid, err)
		}
	}
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		for _, d := range docs {
			if err := s.saveDocument(ctx, tx, siteID, d, false); err != nil {
				return err
			}
		}
		return nil
	})
}

// saveDocument 写入一份内容并更新索引。added 不同的同名内容互不覆盖。
func (s *Service) saveDocument(ctx context.Context, tx *sql.Tx, siteID string, d protocol.Document, added bool) error {
	data, err := json.Marshal(d)
	if err != nil {
		return err
	}
	var rowID int64
	err = tx.QueryRowContext(ctx, `INSERT INTO documents (site_id, id, revision, data, updated_at, added) VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT (site_id, id) DO UPDATE SET revision = excluded.revision, data = excluded.data, updated_at = excluded.updated_at WHERE added = excluded.added
		RETURNING rowid`, siteID, d.ID, d.Revision, string(data), d.UpdatedAt.Unix(), added).Scan(&rowID)
	if errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("%w: 内容编号 %q 已被占用", ErrInvalid, d.ID)
	}
	if err != nil || s.observer == nil {
		return err
	}
	return s.observer.DocumentSaved(ctx, tx, siteID, rowID, d)
}

func (s *Service) removeDocuments(ctx context.Context, tx *sql.Tx, siteID, query string, args ...any) error {
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return errors.Join(err, rows.Close())
		}
		ids = append(ids, id)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return err
	}
	for _, id := range ids {
		if s.observer != nil {
			if err := s.observer.DocumentRemoved(ctx, tx, siteID, id); err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM documents WHERE rowid = ?`, id); err != nil {
			return err
		}
	}
	return nil
}

// DeleteDocuments 移除内容，不存在的 ID 会被忽略。
func (s *Service) DeleteDocuments(ctx context.Context, siteID string, ids []string) error {
	data, err := json.Marshal(ids)
	if err != nil {
		return err
	}
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		return s.removeDocuments(ctx, tx, siteID,
			`SELECT rowid FROM documents WHERE site_id = ? AND added = 0 AND id IN (SELECT value FROM json_each(?))`, siteID, string(data))
	})
}

// RevokeIdentities 撤销网站签发的身份令牌，重复撤销没有影响。
func (s *Service) RevokeIdentities(ctx context.Context, siteID string, tokenIDs []string) error {
	if len(tokenIDs) > protocol.MaxRevocations {
		return fmt.Errorf("%w: 每次最多撤销 %d 个身份", ErrInvalid, protocol.MaxRevocations)
	}
	data, err := json.Marshal(tokenIDs)
	if err != nil {
		return err
	}
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		now := s.now()
		// 多留一倍时间，容许网站的时钟略快。
		if _, err := tx.ExecContext(ctx, `DELETE FROM revoked_identities WHERE revoked_at < ?`, now.Add(-2*protocol.MaxIdentityTTL).Unix()); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO revoked_identities (site_id, token_id, revoked_at) SELECT ?, value, ? FROM json_each(?)`,
			siteID, now.Unix(), string(data))
		return err
	})
}

// Identify 校验用户身份，并拒绝网站已撤销的令牌。
func (s *Service) Identify(ctx context.Context, site *Site, token string) (*protocol.Identity, error) {
	id, err := site.VerifyIdentity(token, s.now())
	if err != nil {
		return nil, err
	}
	var revoked bool
	if err := s.db.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM revoked_identities WHERE site_id = ? AND token_id = ?)`,
		site.ID, id.TokenID).Scan(&revoked); err != nil {
		return nil, err
	}
	if revoked {
		return nil, protocol.ErrInvalidIdentity
	}
	return id, nil
}

// Reconcile 按清单删除多余内容，并返回缺失或过期的内容 ID。
func (s *Service) Reconcile(ctx context.Context, siteID string, m protocol.Manifest) (*protocol.ManifestResponse, error) {
	if len(m.Entries) > protocol.MaxManifestEntries {
		return nil, fmt.Errorf("%w: 清单最多 %d 条", ErrInvalid, protocol.MaxManifestEntries)
	}
	if len(m.Entries) == 0 && !m.AllowEmpty {
		return nil, fmt.Errorf("%w: 空清单会删除全部内容，请显式设置 allow_empty", ErrInvalid)
	}
	want := make(map[string]string, len(m.Entries))
	for _, e := range m.Entries {
		if e.ID == "" || e.Revision == "" {
			return nil, fmt.Errorf("%w: 清单条目缺少 id 或 revision", ErrInvalid)
		}
		want[e.ID] = e.Revision
	}
	resp := &protocol.ManifestResponse{Missing: []string{}}
	err := s.db.Tx(ctx, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT id, revision FROM documents WHERE site_id = ? AND added = 0`, siteID)
		if err != nil {
			return err
		}
		have := map[string]string{}
		var stale []string
		for rows.Next() {
			var id, rev string
			if err := rows.Scan(&id, &rev); err != nil {
				return errors.Join(err, rows.Close())
			}
			have[id] = rev
			if _, ok := want[id]; !ok {
				stale = append(stale, id)
			}
		}
		if err := errors.Join(rows.Err(), rows.Close()); err != nil {
			return err
		}
		for _, e := range m.Entries {
			if have[e.ID] != e.Revision {
				resp.Missing = append(resp.Missing, e.ID)
			}
		}
		resp.Removed = len(stale)
		data, err := json.Marshal(stale)
		if err != nil {
			return err
		}
		return s.removeDocuments(ctx, tx, siteID,
			`SELECT rowid FROM documents WHERE site_id = ? AND added = 0 AND id IN (SELECT value FROM json_each(?))`, siteID, string(data))
	})
	return resp, err
}

// Document 返回一份内容。
func (s *Service) Document(ctx context.Context, siteID, id string) (*protocol.Document, error) {
	return scanJSON[protocol.Document](s.db.Read.QueryRowContext(ctx, `SELECT data FROM documents WHERE site_id = ? AND id = ?`, siteID, id))
}

// RegisterFunctions 整体替换站点登记的功能。
func (s *Service) RegisterFunctions(ctx context.Context, siteID string, functions []protocol.Function) error {
	if len(functions) > protocol.MaxFunctions {
		return fmt.Errorf("%w: 最多登记 %d 项功能", ErrInvalid, protocol.MaxFunctions)
	}
	seen := map[string]bool{}
	for _, f := range functions {
		if err := f.Validate(); err != nil {
			return fmt.Errorf("%w: %w", ErrInvalid, err)
		}
		if seen[f.Name] {
			return fmt.Errorf("%w: function %q 重复", ErrInvalid, f.Name)
		}
		seen[f.Name] = true
	}
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `DELETE FROM functions WHERE site_id = ?`, siteID); err != nil {
			return err
		}
		for _, f := range functions {
			if f.Target == "" {
				f.Target = protocol.TargetServer
			}
			data, err := json.Marshal(f)
			if err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `INSERT INTO functions (site_id, name, data) VALUES (?, ?, ?)`, siteID, f.Name, string(data)); err != nil {
				return err
			}
		}
		return nil
	})
}

// Function 返回一项已登记的功能。
func (s *Service) Function(ctx context.Context, siteID, name string) (*protocol.Function, error) {
	return scanJSON[protocol.Function](s.db.Read.QueryRowContext(ctx, `SELECT data FROM functions WHERE site_id = ? AND name = ?`, siteID, name))
}

// Functions 按名称列出已登记的功能。
func (s *Service) Functions(ctx context.Context, siteID string) ([]protocol.Function, error) {
	rows, err := s.db.Read.QueryContext(ctx, `SELECT data FROM functions WHERE site_id = ? ORDER BY name`, siteID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	list := []protocol.Function{}
	for rows.Next() {
		f, err := scanJSON[protocol.Function](rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *f)
	}
	return list, rows.Err()
}

func scanJSON[T any](row interface{ Scan(...any) error }) (*T, error) {
	var data string
	if err := row.Scan(&data); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, store.ErrNotFound
		}
		return nil, err
	}
	var v T
	return &v, json.Unmarshal([]byte(data), &v)
}
