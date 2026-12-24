package models

import (
	"cmp"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/store"
)

// Key 是来源的一个密钥，不含密钥本身。
type Key struct {
	ID string `json:"id"`
	// Tail 是末尾几位，用于辨认，密钥太短时为空。
	Tail string `json:"tail,omitempty"`
	// Trouble 是它暂时停用的原因，取值见 llm.KeyTrouble。
	Trouble string `json:"trouble,omitempty"`
}

func describeKey(provider, key string) Key {
	sum := sha256.Sum256([]byte(provider + "\x00" + key))
	k := Key{ID: hex.EncodeToString(sum[:6])}
	if len(key) >= 16 {
		k.Tail = key[len(key)-4:]
	}
	return k
}

// openKeys 解密来源的全部密钥，第一个来自 api_key。
func (s *Service) openKeys(first, spare string) ([]string, error) {
	var keys []string
	if first != "" {
		key, err := s.box.Open(first)
		if err != nil {
			return nil, err
		}
		keys = append(keys, key)
	}
	if spare != "" {
		raw, err := s.box.Open(spare)
		if err != nil {
			return nil, err
		}
		var rest []string
		if err := json.Unmarshal([]byte(raw), &rest); err != nil {
			return nil, err
		}
		keys = append(keys, rest...)
	}
	return unique(keys), nil
}

func (s *Service) sealKeys(keys []string) (first, spare string) {
	if len(keys) > 0 {
		first = s.box.Seal(keys[0])
	}
	if len(keys) > 1 {
		spare = s.box.Seal(jsonText(keys[1:]))
	}
	return first, spare
}

func unique(list []string) (out []string) {
	for _, v := range list {
		if v != "" && !slices.Contains(out, v) {
			out = append(out, v)
		}
	}
	return out
}

// editKeys 按提交的内容修改已有的密钥。
func editKeys(p Provider, keys []string) []string {
	switch key := strings.TrimSpace(p.APIKey); key {
	case "":
	case "-":
		keys = nil
	default:
		keys = strings.Fields(key)
	}
	keys = slices.DeleteFunc(slices.Clone(keys), func(key string) bool { return slices.Contains(p.DropKeys, describeKey(p.ID, key).ID) })
	if len(p.KeyOrder) > 0 {
		place := func(key string) int {
			if i := slices.Index(p.KeyOrder, describeKey(p.ID, key).ID); i >= 0 {
				return i
			}
			return len(p.KeyOrder)
		}
		slices.SortStableFunc(keys, func(a, b string) int { return place(a) - place(b) })
	}
	return unique(append(keys, strings.Fields(p.AddKeys)...))
}

const (
	// limitedRest 是限流的密钥停用多久，troubledRest 是无效或没有余额的。
	limitedRest  = time.Minute
	troubledRest = 10 * time.Minute
)

// ring 是一个来源的各个密钥。一直使用同一个，出问题时才换，服务商按账号保存的缓存因此不会白费。
type ring struct {
	keys    []string
	clients []llm.Provider

	mu      sync.Mutex
	at      int
	until   []time.Time
	trouble []string
}

func newRing(p *Provider, keys []string) (*ring, error) {
	if len(keys) == 0 {
		keys = []string{""}
	}
	r := &ring{keys: keys, until: make([]time.Time, len(keys)), trouble: make([]string, len(keys))}
	for _, key := range keys {
		c, err := llm.NewProvider(p.Kind, llm.ProviderConfig{BaseURL: p.BaseURL, APIKey: key, Headers: p.Headers, Options: p.Options})
		if err != nil {
			return nil, err
		}
		r.clients = append(r.clients, c)
	}
	return r, nil
}

// order 从正在使用的密钥开始排列，停用的放在最后，先恢复的在前：全部停用时仍然要试。
func (r *ring) order(now time.Time) []int {
	r.mu.Lock()
	defer r.mu.Unlock()
	list := make([]int, len(r.clients))
	for i := range list {
		list[i] = (r.at + i) % len(r.clients)
	}
	rest := func(i int) time.Time {
		if r.until[i].After(now) {
			return r.until[i]
		}
		return time.Time{}
	}
	slices.SortStableFunc(list, func(a, b int) int { return rest(a).Compare(rest(b)) })
	return list
}

func (r *ring) worked(i int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.at, r.until[i], r.trouble[i] = i, time.Time{}, ""
}

func (r *ring) failed(i int, trouble string, now time.Time) {
	r.mu.Lock()
	defer r.mu.Unlock()
	rest := troubledRest
	if trouble == llm.KeyLimited {
		rest = limitedRest
	}
	r.until[i], r.trouble[i] = now.Add(rest), trouble
	if r.at == i {
		r.at = (i + 1) % len(r.clients)
	}
}

func (r *ring) troubleOf(key string, now time.Time) string {
	r.mu.Lock()
	defer r.mu.Unlock()
	if i := slices.Index(r.keys, key); i >= 0 && r.until[i].After(now) {
		return r.trouble[i]
	}
	return ""
}

func (s *Service) ring(ctx context.Context, id string) (*ring, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if r := s.cache[id]; r != nil {
		return r, nil
	}
	p, first, spare, err := s.scanProvider(s.db.Read.QueryRowContext(ctx, `SELECT `+providerColumns+` FROM providers WHERE id = ?`, id))
	if err != nil {
		return nil, err
	}
	keys, err := s.openKeys(first, spare)
	if err != nil {
		return nil, fmt.Errorf("读取来源 %s 的密钥: %w", p.Name, err)
	}
	r, err := newRing(p, keys)
	if err != nil {
		return nil, err
	}
	s.cache[id] = r
	return r, nil
}

// client 返回来源的一个实例，只用于判断它支持哪些能力，真正的请求经过 withKeys。
func (s *Service) client(ctx context.Context, id string) (llm.Provider, error) {
	r, err := s.ring(ctx, id)
	if err != nil {
		return nil, err
	}
	return r.clients[0], nil
}

// settled 表示这次失败不能换密钥重来，例如已经输出了一部分内容。
type settled struct{ error }

func (e settled) Unwrap() error { return e.error }

// withKeys 用来源的密钥执行一次请求，密钥限流、失效或没有余额时换下一个。
func withKeys[T any](ctx context.Context, s *Service, providerID string, do func(llm.Provider) (T, error)) (out T, err error) {
	r, err := s.ring(ctx, providerID)
	if err != nil {
		return out, err
	}
	for _, i := range r.order(time.Now()) {
		out, err = do(r.clients[i])
		if err == nil {
			r.worked(i)
			return out, nil
		}
		trouble := llm.KeyTrouble(err)
		if trouble == "" {
			return out, err
		}
		r.failed(i, trouble, time.Now())
		if _, ok := errors.AsType[settled](err); ok || ctx.Err() != nil {
			return out, err
		}
	}
	if len(r.clients) > 1 {
		err = fmt.Errorf("%d 个密钥都用不了，最后一个：%w", len(r.clients), err)
	}
	return out, err
}

// sameSource 判断两个来源除了密钥和名称之外是否相同。
func sameSource(a, b Provider) bool {
	address := func(p Provider) string {
		return strings.TrimRight(cmp.Or(p.BaseURL, llm.KindOf(p.Kind).DefaultBaseURL), "/")
	}
	extra := func(p Provider) string {
		if len(p.Headers) == 0 {
			p.Headers = nil
		}
		if len(p.Options) == 0 {
			p.Options = nil
		}
		return jsonText([]any{p.Headers, p.Options})
	}
	return a.Kind == b.Kind && a.Enabled == b.Enabled && address(a) == address(b) && extra(a) == extra(b)
}

// MergeProviders 把其他相同的来源并入这一个：密钥合在一起，相同的模型只留一个，任务分配的先后不变。
func (s *Service) MergeProviders(ctx context.Context, id string) (*Provider, error) {
	defer s.Reset()
	err := s.db.Tx(ctx, func(tx *sql.Tx) error {
		type source struct {
			Provider
			keys []string
		}
		var target *source
		var twins []source
		rows, err := tx.QueryContext(ctx, `SELECT `+providerColumns+` FROM providers ORDER BY created_at, id`)
		if err != nil {
			return err
		}
		defer func() { _ = rows.Close() }()
		for rows.Next() {
			p, first, spare, err := s.scanProvider(rows)
			if err != nil {
				return err
			}
			keys, err := s.openKeys(first, spare)
			if err != nil {
				return fmt.Errorf("读取来源 %s 的密钥: %w", p.Name, err)
			}
			if p.ID == id {
				target = &source{*p, keys}
			} else {
				twins = append(twins, source{*p, keys})
			}
		}
		if err := errors.Join(rows.Err(), rows.Close()); err != nil {
			return err
		}
		if target == nil {
			return store.ErrNotFound
		}
		twins = slices.DeleteFunc(twins, func(p source) bool { return !sameSource(target.Provider, p.Provider) })
		if len(twins) == 0 {
			return fmt.Errorf("%w: 没有可以合并的来源", ErrInvalid)
		}
		for _, p := range twins {
			target.keys = append(target.keys, p.keys...)
			if err := moveModels(ctx, tx, p.ID, id); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `DELETE FROM providers WHERE id = ?`, p.ID); err != nil {
				return err
			}
		}
		first, spare := s.sealKeys(unique(target.keys))
		_, err = tx.ExecContext(ctx, `UPDATE providers SET api_key = ?, spare_keys = ? WHERE id = ?`, first, spare, id)
		return err
	})
	if err != nil {
		return nil, err
	}
	s.Reset()
	return s.provider(ctx, id)
}

// moveModels 把一个来源的模型移到另一个来源。两边都有的模型留下已经分配了任务的那个，
// 另一个的分配、音色和用量记到它名下。
func moveModels(ctx context.Context, tx *sql.Tx, from, to string) error {
	routed := `EXISTS (SELECT 1 FROM model_routes r WHERE r.model_id = `
	rows, err := tx.QueryContext(ctx, `SELECT a.id, b.id, `+routed+`a.id) AND NOT `+routed+`b.id) FROM models a JOIN models b ON b.model = a.model AND b.provider_id = ?
		WHERE a.provider_id = ? GROUP BY a.id`, to, from)
	if err != nil {
		return err
	}
	defer func() { _ = rows.Close() }()
	type pair struct{ keep, drop string }
	var pairs []pair
	for rows.Next() {
		var moved, stays string
		var better bool
		if err := rows.Scan(&moved, &stays, &better); err != nil {
			return err
		}
		if better {
			pairs = append(pairs, pair{moved, stays})
		} else {
			pairs = append(pairs, pair{stays, moved})
		}
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return err
	}
	for _, p := range pairs {
		for _, query := range []string{
			// 同一项任务里两个都有时，留在靠前的位置。
			`UPDATE model_routes AS r SET model_id = ?1 WHERE model_id = ?2 AND NOT EXISTS (SELECT 1 FROM model_routes o WHERE o.task = r.task AND o.model_id = ?1 AND o.position < r.position)`,
			`DELETE FROM model_routes AS r WHERE model_id = ?1 AND EXISTS (SELECT 1 FROM model_routes o WHERE o.task = r.task AND o.model_id = ?1 AND o.position < r.position) AND ?2 <> ''`,
			`UPDATE OR IGNORE persona_voices SET model_id = ?1 WHERE model_id = ?2`,
			`UPDATE OR IGNORE voice_matches SET model_id = ?1 WHERE model_id = ?2`,
			`UPDATE usage_log SET model_id = ?1 WHERE model_id = ?2`,
			`DELETE FROM models WHERE id = ?2 AND ?1 <> ''`,
		} {
			if _, err := tx.ExecContext(ctx, query, p.keep, p.drop); err != nil {
				return err
			}
		}
	}
	_, err = tx.ExecContext(ctx, `UPDATE models SET provider_id = ? WHERE provider_id = ?`, to, from)
	return err
}
