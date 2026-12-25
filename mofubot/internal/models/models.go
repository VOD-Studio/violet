// Package models 管理模型来源、模型与任务分配，并按分配调用模型。
package models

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
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/outbound"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/store"
)

// Task 是需要模型完成的一类工作，后台为每类工作分别选择模型。
type Task struct {
	ID       string `json:"id"`
	Label    string `json:"label"`
	Help     string `json:"help"`
	Fallback string `json:"fallback,omitempty"`
}

// 内置任务。未单独配置时使用 Fallback 指向的任务。
const (
	TaskChat      = "chat"
	TaskLight     = "light"
	TaskVision    = "vision"
	TaskEmbedding = "embedding"
	TaskImage     = "image"
	TaskSpeech    = "speech"
	TaskSong      = "song"
	TaskCover     = "cover"
	TaskHearing   = "hearing"
)

// Tasks 列出全部任务。
var Tasks = []Task{
	{TaskChat, "对话", "回答用户、调用功能，要会用工具", ""},
	{TaskLight, "判断与整理", "要不要开口、记忆和摘要，便宜的小模型就够", TaskChat},
	{TaskVision, "看图", "看懂图片和表情", TaskChat},
	{TaskEmbedding, "内容检索", "找网站里意思相近的内容，没有时只按关键词找", ""},
	{TaskImage, "画图", "生成图片，没有时不能画", ""},
	{TaskSpeech, "说话", "把文字念出来，每个人设的音色在“人设”页里选", ""},
	{TaskSong, "唱歌", "没有原曲可唱时，由它写曲并唱出来，按首收费", ""},
	{TaskCover, "翻唱", "把现成的歌换成人设的声音唱，伴奏不变。要另外运行翻唱服务", ""},
	{TaskHearing, "听语音", "把语音写成文字，没有时听不懂", ""},
}

var (
	// ErrNotConfigured 表示任务没有可用模型。
	ErrNotConfigured = errors.New("没有配置可用的模型")
	// ErrInvalid 表示后台提交的配置不合法。
	ErrInvalid = errors.New("模型配置无效")
)

// Provider 是一个模型来源。
type Provider struct {
	ID      string            `json:"id"`
	Kind    string            `json:"kind"`
	Name    string            `json:"name"`
	BaseURL string            `json:"base_url"`
	Headers map[string]string `json:"headers,omitempty"`
	Options map[string]any    `json:"options,omitempty"`
	Enabled bool              `json:"enabled"`
	// APIKey 只在写入时使用，读取时为空。空字符串表示不修改，"-" 表示全部清除，其他内容换掉已有的密钥。
	// 有多个时用空白隔开。
	APIKey string `json:"api_key,omitempty"`
	HasKey bool   `json:"has_key"`
	// Keys 是保存的全部密钥，只用于读取。
	Keys []Key `json:"keys,omitempty"`
	// AddKeys 是要增加的密钥，用空白隔开。DropKeys 是要移除的 Key.ID。两者只用于写入。
	AddKeys  string   `json:"add_keys,omitempty"`
	DropKeys []string `json:"drop_keys,omitempty"`
	// KeyOrder 是已有密钥的新顺序，写 Key.ID，没有写到的排在后面。只用于写入。
	KeyOrder []string `json:"key_order,omitempty"`
	// Twins 是除了密钥和名称之外与它相同的来源数量，可以用 MergeProviders 合并。
	Twins int `json:"twins,omitempty"`
}

// Model 是来源下的一个模型。
type Model struct {
	ID         string `json:"id"`
	ProviderID string `json:"provider_id"`
	Name       string `json:"name"`
	Model      string `json:"model"`
	MaxTokens  int    `json:"max_tokens"`
	Vision     bool   `json:"vision"`
	// Thinking 是 llm.ThinkingLevels 之一，空字符串表示由模型决定。
	Thinking string `json:"thinking"`
	// Extra 合并进请求体，用于温度等厂商参数，同名时优先于其他设置。
	Extra map[string]any `json:"extra,omitempty"`
	// 价格按每百万 token 计，单位为元，仅用于估算费用。输入与输出都为 0 时从公开价目表查找。
	PriceInput  float64 `json:"price_input"`
	PriceOutput float64 `json:"price_output"`
	// PriceCached 是命中缓存的输入价格，0 表示与 PriceInput 相同。
	PriceCached float64 `json:"price_cached"`
	// PriceWritten 是写入缓存的输入价格，只来自价目表，0 表示与 PriceInput 相同。
	PriceWritten float64 `json:"-"`
	// PriceListed 表示价格来自公开价目表，只用于读取。
	PriceListed bool `json:"price_listed"`
	// Use 是 llm.UseChat 等用途，从标识和公开价目表推断，只用于读取。
	Use string `json:"use"`
	// Retired 是服务商公布的下线日期，来自公开价目表，只用于读取。
	Retired string `json:"retired,omitempty"`
	// Levels 是能选的思考档位，由浅到深，不清楚时为空。只用于读取。
	Levels []string `json:"levels,omitempty"`
}

// Service 是模型配置与调用的入口。
type Service struct {
	// PriceTable 是公开价目表的地址，留空时不查价格。
	PriceTable string

	db  *store.DB
	box *secret.Box

	mu    sync.Mutex
	cache map[string]*ring
	// refused 是服务商说用不了的模型和它的说明，键为来源与模型标识。只保存在内存里，修改来源或成功一次后清除。
	refused map[string]string
	// alwaysThinks 记住关不掉思考的模型，键为模型 ID 与标识。
	alwaysThinks sync.Map
	// voices 是最近读到的音色列表，键为模型 ID，值为 voiceList。
	voices sync.Map

	sketches sketchbook
	// copying 保证同一个音色在一个账号里只做一份。
	copying sync.Mutex

	// auto 保证同一时间只有一次自动选择模型。
	auto sync.Mutex
	kick chan struct{}

	// pricing 保证同一时间只有一次更新价格。
	pricing sync.Mutex
	prices  atomic.Pointer[priceTable]
	// loadMu 保护下载的状态。loading 在下载期间不为空，结束时关闭；priceTried 是上次失败的开始时间。
	loadMu     sync.Mutex
	loading    chan struct{}
	loadErr    error
	priceTried time.Time
	priceFile  string
}

// NewService 创建模型服务。
func NewService(db *store.DB, box *secret.Box) *Service {
	return &Service{db: db, box: box, cache: map[string]*ring{}, refused: map[string]string{}, kick: make(chan struct{}, 1)}
}

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// Reset 丢弃已创建的来源实例，用于来源种类变化时。
func (s *Service) Reset() {
	s.mu.Lock()
	clear(s.cache)
	clear(s.refused)
	s.mu.Unlock()
}

func (s *Service) refusal(providerID, model string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.refused[blindKey(Model{ProviderID: providerID, Model: model})]
}

// noteRefusal 记住服务商是否说这个模型用不了。
func (s *Service) noteRefusal(m Model, err error) {
	e, refused := errors.AsType[*llm.APIError](err)
	refused = refused && e.Status == http.StatusNotFound
	if err != nil && !refused {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if refused {
		s.refused[blindKey(m)] = e.Message
	} else {
		delete(s.refused, blindKey(m))
	}
}

func jsonText(v any) string { raw, _ := json.Marshal(v); return string(raw) }

// SaveProvider 新增或修改来源。
func (s *Service) SaveProvider(ctx context.Context, p Provider) (*Provider, error) {
	p.Name, p.BaseURL = strings.TrimSpace(p.Name), strings.TrimSpace(p.BaseURL)
	if !slices.ContainsFunc(llm.Kinds(), func(k llm.Kind) bool { return k.ID == p.Kind }) {
		return nil, fmt.Errorf("%w: 来源种类 %q 不存在", ErrInvalid, p.Kind)
	}
	if p.BaseURL != "" {
		if u, err := url.Parse(p.BaseURL); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return nil, fmt.Errorf("%w: 接口地址必须是 http(s) 地址", ErrInvalid)
		}
	}
	if p.Name == "" {
		p.Name = llm.SourceName(p.Kind, p.BaseURL)
	}
	headers := ""
	if len(p.Headers) > 0 {
		headers = s.box.Seal(jsonText(p.Headers))
	}
	if p.Options == nil {
		p.Options = map[string]any{}
	}
	added := p.ID == ""
	if added {
		p.ID = newID()
	}
	err := s.db.Tx(ctx, func(tx *sql.Tx) error {
		var keys []string
		if !added {
			_, first, spare, err := s.scanProvider(tx.QueryRowContext(ctx, `SELECT `+providerColumns+` FROM providers WHERE id = ?`, p.ID))
			if err != nil {
				return err
			}
			// 全部换掉时不需要读出原来的，加密密钥变了也能重新填写。
			if strings.TrimSpace(p.APIKey) == "" {
				if keys, err = s.openKeys(first, spare); err != nil {
					return fmt.Errorf("读取来源 %s 的密钥: %w", p.Name, err)
				}
			}
		}
		first, spare := s.sealKeys(editKeys(p, keys))
		if added {
			_, err := tx.ExecContext(ctx, `INSERT INTO providers (id, kind, name, base_url, api_key, spare_keys, headers, options, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				p.ID, p.Kind, p.Name, p.BaseURL, first, spare, headers, jsonText(p.Options), p.Enabled, time.Now().Unix())
			return err
		}
		_, err := tx.ExecContext(ctx, `UPDATE providers SET kind = ?, name = ?, base_url = ?, api_key = ?, spare_keys = ?, headers = ?, options = ?, enabled = ? WHERE id = ?`,
			p.Kind, p.Name, p.BaseURL, first, spare, headers, jsonText(p.Options), p.Enabled, p.ID)
		return err
	})
	if err != nil {
		return nil, err
	}
	s.Reset()
	s.wake()
	return s.provider(ctx, p.ID)
}

// Untouched 判断管理员是否从未配置过模型：没有任何来源，也没有指定或清空过对话模型。
// 网站据此决定能否把自己的模型设置交过来，不会违背管理员之后的选择。
func (s *Service) Untouched(ctx context.Context) (bool, error) {
	providers, err := s.Providers(ctx)
	if err != nil || len(providers) > 0 {
		return false, err
	}
	state := autoState{}
	err = s.db.Setting(ctx, autoKey, &state)
	return err == nil && !state.Decided[TaskChat], err
}

// DeleteProvider 删除来源及其模型。
func (s *Service) DeleteProvider(ctx context.Context, id string) error {
	defer s.Reset()
	return store.MustAffect(s.db.Write.ExecContext(ctx, `DELETE FROM providers WHERE id = ?`, id))
}

const providerColumns = `id, kind, name, base_url, api_key, spare_keys, headers, options, enabled`

func (s *Service) scanProvider(row interface{ Scan(...any) error }) (p *Provider, first, spare string, err error) {
	p = &Provider{}
	var headers, options string
	if err := row.Scan(&p.ID, &p.Kind, &p.Name, &p.BaseURL, &first, &spare, &headers, &options, &p.Enabled); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			err = store.ErrNotFound
		}
		return nil, "", "", err
	}
	p.HasKey = first != ""
	if headers != "" {
		plain, err := s.box.Open(headers)
		if err != nil {
			return nil, "", "", fmt.Errorf("读取来源 %s 的请求头: %w", p.Name, err)
		}
		if err := json.Unmarshal([]byte(plain), &p.Headers); err != nil {
			return nil, "", "", err
		}
	}
	return p, first, spare, json.Unmarshal([]byte(options), &p.Options)
}

func (s *Service) provider(ctx context.Context, id string) (*Provider, error) {
	list, err := s.Providers(ctx)
	if err != nil {
		return nil, err
	}
	if i := slices.IndexFunc(list, func(p Provider) bool { return p.ID == id }); i >= 0 {
		return &list[i], nil
	}
	return nil, store.ErrNotFound
}

// Providers 列出全部来源。
func (s *Service) Providers(ctx context.Context) ([]Provider, error) {
	list, err := store.Query(ctx, s.db.Read, func(rows *sql.Rows) (Provider, error) {
		p, first, spare, err := s.scanProvider(rows)
		if err != nil {
			return Provider{}, err
		}
		// 解不开的密钥在使用时才报错，不妨碍列出来源并重新填写。
		keys, _ := s.openKeys(first, spare)
		s.mu.Lock()
		used := s.cache[p.ID]
		s.mu.Unlock()
		for _, key := range keys {
			k := describeKey(p.ID, key)
			if used != nil {
				k.Trouble = used.troubleOf(key, time.Now())
			}
			p.Keys = append(p.Keys, k)
		}
		return *p, nil
	}, `SELECT `+providerColumns+` FROM providers ORDER BY created_at, id`)
	for i := range list {
		for j := range list {
			if i != j && sameSource(list[i], list[j]) {
				list[i].Twins++
			}
		}
	}
	return list, err
}

// SubmitModel 保存管理员填写的模型。新选的对话模型先试一次，服务商明确说没有这个模型或不让用时不保存。
func (s *Service) SubmitModel(ctx context.Context, m Model) (*Model, error) {
	m.Model = strings.TrimSpace(m.Model)
	use := llm.UseOf(m.Model)
	fresh := m.ID == ""
	if !fresh {
		old, err := s.model(ctx, m.ID)
		if err != nil {
			return nil, err
		}
		fresh = old.Model != m.Model || old.ProviderID != m.ProviderID
	}
	if table := s.prices.Load(); fresh && table != nil {
		if p, err := s.provider(ctx, m.ProviderID); err == nil {
			use = settleUse(use, s.listed(*p, m.Model), p.Kind)
		}
	}
	if fresh && m.Model != "" && use == llm.UseChat {
		err := s.try(ctx, &m, s.probeChat)
		if e, ok := errors.AsType[*llm.APIError](err); ok && e.Status == http.StatusNotFound {
			return nil, fmt.Errorf("%w: %s 用不了，服务商说：%s", ErrInvalid, m.Model, e.Message)
		}
	}
	return s.SaveModel(ctx, m)
}

// SaveModel 新增或修改模型。
func (s *Service) SaveModel(ctx context.Context, m Model) (*Model, error) {
	m.Model, m.Name = strings.TrimSpace(m.Model), strings.TrimSpace(m.Name)
	if m.Model == "" {
		return nil, fmt.Errorf("%w: 模型标识不能为空", ErrInvalid)
	}
	if m.Name == "" {
		m.Name = m.Model
	}
	if m.MaxTokens < 0 || m.PriceInput < 0 || m.PriceOutput < 0 || m.PriceCached < 0 {
		return nil, fmt.Errorf("%w: 数值不能为负", ErrInvalid)
	}
	if !slices.Contains(llm.ThinkingLevels, m.Thinking) {
		return nil, fmt.Errorf("%w: 不认识的思考设置 %q", ErrInvalid, m.Thinking)
	}
	if m.Extra == nil {
		m.Extra = map[string]any{}
	}
	provider, err := s.provider(ctx, m.ProviderID)
	if err != nil {
		return nil, err
	}
	// 价目表已经在手时直接填好，否则由后台稍后补上。
	list := func() {
		if m.PriceInput > 0 || m.PriceOutput > 0 {
			return
		}
		if p := s.listed(*provider, m.Model); p.priced() {
			m.PriceListed, m.PriceInput, m.PriceOutput, m.PriceCached, m.PriceWritten = true, p.Input, p.Output, p.Cached, p.Written
		}
	}
	if m.ID == "" {
		if err := s.checkThinking(ctx, m); err != nil {
			return nil, err
		}
		m.ID, m.PriceListed, m.PriceWritten = newID(), false, 0
		list()
		_, err = s.db.Write.ExecContext(ctx, `INSERT INTO models (id, provider_id, name, model, max_tokens, vision, thinking, extra, price_input, price_output, price_cached, price_written, price_listed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			m.ID, m.ProviderID, m.Name, m.Model, m.MaxTokens, m.Vision, m.Thinking, jsonText(m.Extra), m.PriceInput, m.PriceOutput, m.PriceCached, m.PriceWritten, m.PriceListed, time.Now().Unix())
	} else {
		old, err := s.model(ctx, m.ID)
		if err != nil {
			return nil, err
		}
		if m.Thinking != old.Thinking || m.Model != old.Model || m.ProviderID != old.ProviderID {
			if err := s.checkThinking(ctx, m); err != nil {
				return nil, err
			}
		}
		if old.Vision && !m.Vision { // 管理员特意关掉的，不再自动打开
			if err := s.markBlind(ctx, m); err != nil {
				return nil, err
			}
		}
		m.PriceListed = old.PriceListed && m.PriceInput == old.PriceInput && m.PriceOutput == old.PriceOutput && m.PriceCached == old.PriceCached
		if m.PriceListed && (m.Model != old.Model || m.ProviderID != old.ProviderID) {
			// 换成别的模型后，原来查到的价格不再适用。
			m.PriceListed, m.PriceInput, m.PriceOutput, m.PriceCached = false, 0, 0, 0
		}
		m.PriceWritten = 0
		if m.PriceListed {
			m.PriceWritten = old.PriceWritten
		}
		list()
		err = store.MustAffect(s.db.Write.ExecContext(ctx, `UPDATE models SET provider_id = ?, name = ?, model = ?, max_tokens = ?, vision = ?, thinking = ?, extra = ?, price_input = ?, price_output = ?, price_cached = ?, price_written = ?, price_listed = ? WHERE id = ?`,
			m.ProviderID, m.Name, m.Model, m.MaxTokens, m.Vision, m.Thinking, jsonText(m.Extra), m.PriceInput, m.PriceOutput, m.PriceCached, m.PriceWritten, m.PriceListed, m.ID))
		if err != nil {
			return nil, err
		}
		// 换了模型或语言后，原来选的音色不再合适。
		if m.Model != old.Model || m.ProviderID != old.ProviderID || m.Extra["language_code"] != old.Extra["language_code"] {
			s.forgetMatches(ctx, m.ID, nil)
		}
	}
	if err == nil && m.PriceInput == 0 && m.PriceOutput == 0 {
		s.wake()
	}
	return &m, err
}

// checkThinking 用一次很短的请求确认服务商接受这个思考设置，收到第一段输出就停止，关闭思考时要等它说完。
// 只拦下明确不支持的情况，来源暂时连不上时照常保存。
func (s *Service) checkThinking(ctx context.Context, m Model) error {
	if m.Thinking == "" {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, probeTimeout)
	defer cancel()
	thought, off := false, m.Thinking == llm.ThinkingOff
	m.Thinking = s.fit(ctx, m)
	resp, err := withKeys(ctx, s, m.ProviderID, func(client llm.Provider) (*llm.Response, error) {
		return client.Generate(ctx, llm.Request{Model: m.Model, Thinking: m.Thinking, Extra: m.Extra, Messages: []llm.Message{llm.UserText("只回复一个字：好。")}}, func(d llm.Delta) {
			thought = thought || d.Thinking != ""
			if !off || thought {
				cancel()
			}
		})
	})
	// 有的服务不给内容，要等最后的用量才知道想过。
	if off && (thought || resp != nil && resp.Thought) {
		return fmt.Errorf("%w: %s 关不掉思考，可以改成最低的一档", ErrInvalid, m.Name)
	}
	if e, ok := errors.AsType[*llm.APIError](err); ok && (e.Status == http.StatusBadRequest || e.Status == http.StatusUnprocessableEntity) {
		return fmt.Errorf("%w: %s 不支持这个思考设置，服务商说：%s", ErrInvalid, m.Name, e.Message)
	}
	return nil
}

// DeleteModel 删除模型，并从任务分配中移除。
func (s *Service) DeleteModel(ctx context.Context, id string) error {
	return store.MustAffect(s.db.Write.ExecContext(ctx, `DELETE FROM models WHERE id = ?`, id))
}

const modelColumns = `m.id, m.provider_id, m.name, m.model, m.max_tokens, m.vision, m.thinking, m.extra, m.price_input, m.price_output, m.price_cached, m.price_written, m.price_listed`

func scanModel(row *sql.Rows) (Model, error) {
	var (
		m     Model
		extra string
	)
	if err := row.Scan(&m.ID, &m.ProviderID, &m.Name, &m.Model, &m.MaxTokens, &m.Vision, &m.Thinking, &extra, &m.PriceInput, &m.PriceOutput, &m.PriceCached, &m.PriceWritten, &m.PriceListed); err != nil {
		return m, err
	}
	return m, json.Unmarshal([]byte(extra), &m.Extra)
}

// Models 列出全部模型。
func (s *Service) Models(ctx context.Context) ([]Model, error) {
	list, err := store.Query(ctx, s.db.Read, scanModel, `SELECT `+modelColumns+` FROM models m ORDER BY m.created_at, m.id`)
	if err != nil {
		return nil, err
	}
	providers, err := s.Providers(ctx)
	if err != nil {
		return nil, err
	}
	groups, sources := map[string]string{}, map[string]Provider{}
	for _, p := range providers {
		groups[p.ID], sources[p.ID] = llm.PriceGroup(p.Kind, p.BaseURL), p
	}
	// 不为了显示用途而下载价目表。
	table := s.prices.Load()
	for i := range list {
		m := &list[i]
		var found listing
		if table != nil && groups[m.ProviderID] != "" {
			found = table.Models[priceKey(groups[m.ProviderID], m.Model)]
		}
		m.Use, m.Retired = settleUse(llm.UseOf(m.Model), found, sources[m.ProviderID].Kind), found.Retired
		m.Levels = s.levels(sources[m.ProviderID], m.Model)
		m.Thinking = within(m.Thinking, m.Levels)
	}
	return list, nil
}

func (s *Service) model(ctx context.Context, id string) (*Model, error) {
	list, err := store.Query(ctx, s.db.Read, scanModel, `SELECT `+modelColumns+` FROM models m WHERE m.id = ?`, id)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, store.ErrNotFound
	}
	return &list[0], nil
}

// Routes 返回每个任务依次使用的模型 ID。
func (s *Service) Routes(ctx context.Context) (map[string][]string, error) {
	out := map[string][]string{}
	_, err := store.Query(ctx, s.db.Read, func(rows *sql.Rows) (struct{}, error) {
		var task, id string
		err := rows.Scan(&task, &id)
		out[task] = append(out[task], id)
		return struct{}{}, err
	}, `SELECT task, model_id FROM model_routes ORDER BY task, position`)
	return out, err
}

// SetRoute 由管理员指定任务依次使用的模型，之后不再自动为这个任务选择。新加的模型明确不能胜任时不保存。
func (s *Service) SetRoute(ctx context.Context, task string, modelIDs []string) error {
	if err := s.checkRoute(ctx, task, modelIDs); err != nil {
		return err
	}
	if err := s.setRoute(ctx, task, modelIDs); err != nil {
		return err
	}
	if err := s.db.Tx(ctx, func(tx *sql.Tx) error { return decide(ctx, tx, task) }); err != nil {
		return err
	}
	s.wake()
	return nil
}

// probes 是对话之外能用一次很短的请求验证的任务。画图和唱歌按次收费，翻唱要做几分钟，都不验证。
func (s *Service) probes() map[string]func(context.Context, *Model) error {
	return map[string]func(context.Context, *Model) error{TaskEmbedding: s.probeEmbedding, TaskSpeech: s.probeSpeech, TaskHearing: s.probeHearing}
}

// able 是只看来源种类就知道能不能胜任的任务。
var able = map[string]struct {
	by func(kind string) bool
	no string
}{
	TaskSong:  {llm.Sings, "不会唱歌"},
	TaskCover: {llm.Covers, "不会翻唱"},
}

// checkAble 只看来源会不会，不试唱。
func (s *Service) checkAble(ctx context.Context, task string, modelIDs []string) error {
	list, err := s.Models(ctx)
	if err != nil {
		return err
	}
	for _, m := range list {
		if !slices.Contains(modelIDs, m.ID) {
			continue
		}
		p, err := s.provider(ctx, m.ProviderID)
		if err != nil {
			return err
		}
		if !able[task].by(p.Kind) {
			return fmt.Errorf("%w: %s %s", ErrInvalid, m.Name, able[task].no)
		}
	}
	return nil
}

// checkRoute 试用刚加进任务的模型。连不上服务商等暂时的问题不妨碍保存。
func (s *Service) checkRoute(ctx context.Context, task string, modelIDs []string) error {
	if _, known := able[task]; known {
		return s.checkAble(ctx, task, modelIDs)
	}
	probe := s.probes()[task]
	if probe == nil {
		return nil
	}
	routes, err := s.Routes(ctx)
	if err != nil {
		return err
	}
	for _, id := range modelIDs {
		if slices.Contains(routes[task], id) {
			continue
		}
		m, err := s.model(ctx, id)
		if errors.Is(err, store.ErrNotFound) {
			continue
		}
		if err != nil {
			return err
		}
		voice := m.Extra["voice"]
		if err := s.try(ctx, m, probe); err == nil && m.Extra["voice"] != voice {
			// 试出来的音色要存下来，否则真正说话时没有音色可用。
			if _, err := s.SaveModel(ctx, *m); err != nil {
				return err
			}
		} else if unfit(err) {
			label := Tasks[slices.IndexFunc(Tasks, func(t Task) bool { return t.ID == task })].Label
			return fmt.Errorf("%w: %s 不能用于%s：%w", ErrInvalid, m.Name, label, err)
		}
	}
	return nil
}

func (s *Service) setRoute(ctx context.Context, task string, modelIDs []string) error {
	if !slices.ContainsFunc(Tasks, func(t Task) bool { return t.ID == task }) {
		return fmt.Errorf("%w: 任务 %q 不存在", ErrInvalid, task)
	}
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `DELETE FROM model_routes WHERE task = ?`, task); err != nil {
			return err
		}
		for i, id := range modelIDs {
			if _, err := tx.ExecContext(ctx, `INSERT INTO model_routes (task, position, model_id) SELECT ?, ?, id FROM models WHERE id = ?`, task, i, id); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Service) routed(ctx context.Context, task string) ([]Model, error) {
	list, err := store.Query(ctx, s.db.Read, scanModel, `SELECT `+modelColumns+` FROM model_routes r JOIN models m ON m.id = r.model_id JOIN providers p ON p.id = m.provider_id
		WHERE r.task = ? AND p.enabled = 1 ORDER BY r.position`, task)
	if err != nil {
		return nil, err
	}
	if len(list) > 0 {
		return list, nil
	}
	for _, t := range Tasks {
		if t.ID == task && t.Fallback != "" {
			return s.routed(ctx, t.Fallback)
		}
	}
	return nil, ErrNotConfigured
}

// Ready 判断任务是否有可用模型。
func (s *Service) Ready(ctx context.Context, task string) bool {
	_, err := s.routed(ctx, task)
	return err == nil
}

// SupportsVision 判断任务的首选模型能否直接看图。
func (s *Service) SupportsVision(ctx context.Context, task string) bool {
	list, err := s.routed(ctx, task)
	return err == nil && list[0].Vision
}

// Call 标识一次调用的用途，用于统计。
type Call struct {
	Task   string
	SiteID string
	// Probe 是测试时实际检查的任务，空表示让模型写了一段文字。只在 Task 为 taskTest 时有值。
	Probe string
	// Observe 在每次请求模型后调用，包括失败与重试，可以为空。
	Observe func(Attempt)
	// Quick 表示有人在等，而且事情简单。模型没有设置思考强度时让它不想就答。
	Quick bool
}

// Attempt 是对某个模型的一次请求。
type Attempt struct {
	Model    string
	Usage    llm.Usage
	Cost     float64
	Duration time.Duration
	Err      error
}

// Generate 按任务分配调用模型。已经输出内容后失败不会换模型，避免用户看到两段回答。
func (s *Service) Generate(ctx context.Context, call Call, req llm.Request, emit func(llm.Delta)) (*llm.Response, error) {
	list, err := s.routed(ctx, call.Task)
	if err != nil {
		return nil, err
	}
	if emit == nil {
		emit = func(llm.Delta) {}
	}
	var errs []error
	for _, m := range list {
		for attempt := range 2 {
			started := false
			resp, err := s.generate(ctx, call, m, req, func(d llm.Delta) { started = started || d.Text != ""; emit(d) })
			if err == nil {
				return resp, nil
			}
			errs = append(errs, fmt.Errorf("%s: %w", m.Name, err))
			if ctx.Err() != nil || started {
				return nil, errors.Join(errs...)
			}
			if attempt > 0 || !llm.Retryable(err) {
				break
			}
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(time.Second):
			}
		}
	}
	return nil, errors.Join(errs...)
}

func (s *Service) generate(ctx context.Context, call Call, m Model, req llm.Request, emit func(llm.Delta)) (*llm.Response, error) {
	if _, always := s.alwaysThinks.Load(m.ID + " " + m.Model); !call.Quick || m.Thinking != "" || always {
		return s.request(ctx, call, m, req, emit)
	}
	quick := m
	quick.Thinking = llm.ThinkingOff
	resp, err := s.request(ctx, call, quick, req, emit)
	if e, ok := errors.AsType[*llm.APIError](err); !ok || (e.Status != http.StatusBadRequest && e.Status != http.StatusUnprocessableEntity) || llm.KeyTrouble(err) != "" {
		return resp, err
	}
	// 有的模型关不掉思考，记下来，以后不再先失败一次。
	resp, retried := s.request(ctx, call, m, req, emit)
	if retried == nil {
		s.alwaysThinks.Store(m.ID+" "+m.Model, true)
	}
	return resp, retried
}

func (s *Service) request(ctx context.Context, call Call, m Model, req llm.Request, emit func(llm.Delta)) (*llm.Response, error) {
	req.Model, req.Thinking, req.Extra = m.Model, s.fit(ctx, m), m.Extra
	if m.MaxTokens > 0 {
		req.MaxTokens = m.MaxTokens
	}
	return withKeys(ctx, s, m.ProviderID, func(client llm.Provider) (*llm.Response, error) {
		start, said := time.Now(), false
		resp, err := client.Generate(ctx, req, func(d llm.Delta) { said = said || d.Text != ""; emit(d) })
		usage := llm.Usage{}
		if resp != nil {
			usage = resp.Usage
		}
		s.record(call, m, usage, start, err)
		s.noteRefusal(m, err)
		if err != nil && said {
			err = settled{err}
		}
		return resp, err
	})
}

// Tested 是一次测试的结果。
type Tested struct {
	Reply string `json:"reply"`
	// Thinking 为 shown 表示看得到思考的内容，hidden 表示思考过但服务商没有给出内容，none 表示没有思考。不是对话时为空。
	Thinking string `json:"thinking,omitempty"`
}

// TestModel 按模型的用途发一次很短的请求，检查是否可用。
func (s *Service) TestModel(ctx context.Context, id string) (Tested, error) {
	found, err := s.Models(ctx)
	if err != nil {
		return Tested{}, err
	}
	found = slices.DeleteFunc(found, func(m Model) bool { return m.ID != id })
	if len(found) == 0 {
		return Tested{}, store.ErrNotFound
	}
	switch found[0].Use {
	case llm.UseSong:
		return Tested{Reply: "按首收费，没有试唱"}, nil
	case llm.UseCover:
		_, err := s.Catalog(ctx, found[0].ProviderID)
		return Tested{Reply: "服务在运行，没有试唱"}, err
	}
	routes, err := s.Routes(ctx)
	if err != nil {
		return Tested{}, err
	}
	// 已经分配了任务的按任务检查，否则按用途。
	talks, replies := false, []string{}
	for _, t := range Tasks {
		if !slices.Contains(routes[t.ID], id) {
			continue
		}
		probe := s.probes()[t.ID]
		if probe == nil {
			talks = talks || t.ID != TaskImage && t.ID != TaskSong
			continue
		}
		if err := probe(ctx, &found[0]); err != nil {
			return Tested{}, fmt.Errorf("%s：%w", t.Label, err)
		}
		replies = append(replies, t.Label+"没问题")
	}
	if len(replies) == 0 && !talks {
		switch m := found[0]; m.Use {
		case llm.UseSpeech:
			return Tested{Reply: "说得出话"}, s.probeSpeech(ctx, &m)
		case llm.UseHearing:
			return Tested{Reply: "听得到声音"}, s.probeHearing(ctx, &m)
		case llm.UseEmbedding:
			return Tested{Reply: "可以计算向量"}, s.probeEmbedding(ctx, &m)
		}
	}
	if len(replies) > 0 && !talks {
		return Tested{Reply: strings.Join(replies, "，")}, nil
	}
	// 聊天时总是带着工具，有的服务这时不给思考的内容，因此测试也带上一个。
	thinking := false
	req := llm.Request{
		Messages: []llm.Message{llm.UserText("今天要坐 7 站车，每站 3 分钟，中途换乘等 4 分钟，一共多久？直接用一句话回答，不要使用工具。")},
		Tools:    []llm.ToolSpec{{Name: "timetable", Description: "查询班车时刻", Parameters: json.RawMessage(`{"type":"object","properties":{"stop":{"type":"string"}}}`)}},
	}
	watch := func(d llm.Delta) { thinking = thinking || d.Thinking != "" }
	resp, err := s.generate(ctx, Call{Task: taskTest}, found[0], req, watch)
	if e, ok := errors.AsType[*llm.APIError](err); ok && (e.Status == http.StatusBadRequest || e.Status == http.StatusUnprocessableEntity) {
		// 不会用工具的模型仍然能看图或写摘要。
		req.Tools = nil
		resp, err = s.generate(ctx, Call{Task: taskTest}, found[0], req, watch)
	}
	if err != nil {
		return Tested{}, err
	}
	out := Tested{Reply: strings.TrimSpace(resp.Message.Text()), Thinking: "none"}
	switch {
	case thinking:
		out.Thinking = "shown"
	case resp.Thought:
		out.Thinking = "hidden"
	}
	return out, nil
}

// Embed 计算文本向量，返回所用模型的 ID。更换模型后旧向量不能混用。
func (s *Service) Embed(ctx context.Context, siteID string, inputs []string) ([][]float32, string, error) {
	list, err := s.routed(ctx, TaskEmbedding)
	if err != nil {
		return nil, "", err
	}
	m := list[0]
	vectors, err := withKeys(ctx, s, m.ProviderID, func(client llm.Provider) ([][]float32, error) {
		embedder, ok := client.(llm.Embedder)
		if !ok {
			return nil, fmt.Errorf("%w: %s 不支持文本向量", ErrInvalid, m.Name)
		}
		start := time.Now()
		vectors, err := embedder.Embed(ctx, m.Model, inputs)
		s.record(Call{Task: TaskEmbedding, SiteID: siteID}, m, llm.Usage{}, start, err)
		return vectors, err
	})
	if unfit(err) && unfit(s.probeEmbedding(ctx, &m)) {
		if dropped := s.dropMisfit(ctx, TaskEmbedding, m); dropped != nil {
			slog.Error("移除不能胜任的模型失败", "model", m.Name, "error", dropped)
		}
	}
	return vectors, m.ID, err
}

// dropMisfit 从任务里移除从没成功完成过它的模型，并允许重新自动选择。
// 成功过的模型留着：服务商临时下线时不能改掉管理员的选择。
func (s *Service) dropMisfit(ctx context.Context, task string, m Model) error {
	dropped := false
	err := s.db.Tx(ctx, func(tx *sql.Tx) error {
		result, err := tx.ExecContext(ctx, `DELETE FROM model_routes WHERE task = ?1 AND model_id = ?2
			AND NOT EXISTS (SELECT 1 FROM usage_log WHERE task = ?1 AND model_id = ?2 AND error = '')`, task, m.ID)
		if err != nil {
			return err
		}
		n, err := result.RowsAffected()
		if err != nil || n == 0 {
			return err
		}
		dropped = true
		_, err = tx.ExecContext(ctx, `UPDATE app_settings SET data = json_remove(data, '$.decided.' || ?) WHERE key = ?`, task, autoKey)
		return err
	})
	if err == nil && dropped {
		slog.Warn("模型不能完成这项任务，已经移除", "task", task, "model", m.Name)
		s.wake()
	}
	return err
}

// Paint 生成一张图片，前一个模型失败时换下一个。
func (s *Service) Paint(ctx context.Context, call Call, prompt string) (*llm.Picture, error) {
	return first(ctx, s, call, func(client llm.Provider, m Model) (*llm.Picture, llm.Usage, error) {
		painter, ok := client.(llm.Painter)
		if !ok {
			return nil, llm.Usage{}, fmt.Errorf("%w: %s 不支持生成图片", ErrInvalid, m.Name)
		}
		return painter.Paint(ctx, m.Model, prompt)
	})
}

// Timbre 是说话人的声线。各家的音色名称不通用，因此按模型分别指定，都没有时使用模型附加参数里的 voice。
type Timbre struct {
	// Voices 是为各个模型选定的音色，键为模型 ID。
	Voices map[string]string
	// Hints 是没有选定时建议的音色，键为来源种类。
	Hints map[string]string
	// Like 是这个人物听起来应有的样子，前两者都没有时按它在音色里找最像的。零值表示不找。
	Like llm.Likeness
	// Manner 描述用怎样的声音和语气，可以为空。
	Manner string
}

// Speak 朗读一段文字，前一个模型失败时换下一个，音色随模型更换。
func (s *Service) Speak(ctx context.Context, call Call, text string, as Timbre) (*llm.Sound, error) {
	return first(ctx, s, call, func(client llm.Provider, m Model) (*llm.Sound, llm.Usage, error) {
		return s.inVoice(ctx, client, m, as, func(client llm.Provider, as Timbre) (*llm.Sound, llm.Usage, error) {
			return s.speak(ctx, client, m, text, as)
		})
	})
}

// inVoice 用人设的音色发声。它可能已经下架或这个账号用不了，这时换成模型自己的。
func (s *Service) inVoice(ctx context.Context, client llm.Provider, m Model, as Timbre, run func(llm.Provider, Timbre) (*llm.Sound, llm.Usage, error)) (*llm.Sound, llm.Usage, error) {
	sound, usage, err := s.across(ctx, client, m, as, run)
	if err == nil || len(as.Voices) == 0 && len(as.Hints) == 0 && !as.Like.Known() {
		return sound, usage, err
	}
	e, ok := errors.AsType[*llm.APIError](err)
	if !missing(err) && (!ok || e.Status < 400 || e.Status >= 500 || llm.KeyTrouble(err) != "") {
		return sound, usage, err
	}
	if ok && e.Status == http.StatusNotFound {
		s.forgetMatches(ctx, m.ID, &as.Like)
	}
	slog.Warn("人设的音色用不了，改用模型的音色", "model", m.Name, "error", err)
	return s.across(ctx, client, m, Timbre{Manner: as.Manner}, run)
}

// Audition 用指定的模型试听一种声线。
func (s *Service) Audition(ctx context.Context, modelID, text string, as Timbre) (*llm.Sound, error) {
	m, err := s.model(ctx, modelID)
	if err != nil {
		return nil, err
	}
	return withKeys(ctx, s, m.ProviderID, func(client llm.Provider) (*llm.Sound, error) {
		start := time.Now()
		sound, usage, err := s.across(ctx, client, *m, as, func(client llm.Provider, as Timbre) (*llm.Sound, llm.Usage, error) {
			return s.speak(ctx, client, *m, text, as)
		})
		s.record(Call{Task: taskTest, Probe: TaskSpeech}, *m, usage, start, err)
		return sound, err
	})
}

func (s *Service) speak(ctx context.Context, client llm.Provider, m Model, text string, as Timbre) (*llm.Sound, llm.Usage, error) {
	speaker, ok := client.(llm.Speaker)
	if !ok {
		return nil, llm.Usage{}, fmt.Errorf("%w: %s 不支持语音合成", ErrInvalid, m.Name)
	}
	extra, err := s.timbre(ctx, client, m, as)
	if err != nil {
		return nil, llm.Usage{}, err
	}
	sound, usage, err := speaker.Speak(ctx, m.Model, text, as.Manner, extra)
	if !outbound.Dropped(err) {
		return sound, usage, err
	}
	// 一句话很便宜，连接断开时宁可多念一次。
	select {
	case <-ctx.Done():
		return nil, usage, err
	case <-time.After(time.Second):
	}
	return speaker.Speak(ctx, m.Model, text, as.Manner, extra)
}

// voiceOf 返回这次用的音色，没有时为空。
func (s *Service) voiceOf(ctx context.Context, m Model, as Timbre) (string, error) {
	provider, err := s.provider(ctx, m.ProviderID)
	if err != nil {
		return "", err
	}
	voice := cmp.Or(as.Voices[m.ID], as.Hints[provider.Kind])
	if voice == "" && as.Like.Known() {
		voice = s.matched(ctx, m, as.Like)
	}
	if voice == "" {
		voice, _ = m.Extra["voice"].(string)
	}
	return voice, nil
}

// timbre 返回带上所选音色的附加参数，音色是它在这个账号里的编号。
func (s *Service) timbre(ctx context.Context, client llm.Provider, m Model, as Timbre) (map[string]any, error) {
	voice, err := s.voiceOf(ctx, m, as)
	if err != nil {
		return nil, err
	}
	if voice, err = s.lodged(ctx, client, m, voice); err != nil {
		return nil, err
	}
	extra := maps.Clone(m.Extra)
	if voice != "" {
		if extra == nil {
			extra = map[string]any{}
		}
		extra["voice"] = voice
	}
	return extra, nil
}

// Sing 写曲并把歌词唱出来，嗓音由模型决定，前一个模型失败时换下一个。
func (s *Service) Sing(ctx context.Context, call Call, song llm.Song) (*llm.Sound, error) {
	return first(ctx, s, call, func(client llm.Provider, m Model) (*llm.Sound, llm.Usage, error) {
		singer, ok := client.(llm.Singer)
		if !ok {
			return nil, llm.Usage{}, fmt.Errorf("%w: %s 不会唱歌", ErrInvalid, m.Name)
		}
		return singer.Sing(ctx, m.Model, song)
	})
}

// Cover 把一首歌换成另一个声音唱，前一个模型失败时换下一个。一首要做几分钟，过程中用 report 报告进度。
func (s *Service) Cover(ctx context.Context, call Call, song llm.Original, report func(stage string, progress float64)) (*llm.Sound, error) {
	return first(ctx, s, call, func(client llm.Provider, m Model) (*llm.Sound, llm.Usage, error) {
		coverer, ok := client.(llm.Coverer)
		if !ok {
			return nil, llm.Usage{}, fmt.Errorf("%w: %s 不会翻唱", ErrInvalid, m.Name)
		}
		return coverer.Cover(ctx, m.Model, song, report)
	})
}

// Listen 把语音写成文字，前一个模型失败时换下一个。
func (s *Service) Listen(ctx context.Context, call Call, sound llm.Sound) (string, error) {
	return first(ctx, s, call, func(client llm.Provider, m Model) (string, llm.Usage, error) {
		listener, ok := client.(llm.Listener)
		if !ok {
			return "", llm.Usage{}, fmt.Errorf("%w: %s 不支持语音识别", ErrInvalid, m.Name)
		}
		return listener.Listen(ctx, m.Model, sound)
	})
}

// first 依次尝试任务的各个模型，返回第一个成功的结果。
func first[T any](ctx context.Context, s *Service, call Call, run func(llm.Provider, Model) (T, llm.Usage, error)) (none T, _ error) {
	list, err := s.routed(ctx, call.Task)
	if err != nil {
		return none, err
	}
	var errs []error
	for _, m := range list {
		out, err := withKeys(ctx, s, m.ProviderID, func(client llm.Provider) (T, error) {
			start := time.Now()
			out, usage, err := run(client, m)
			s.record(call, m, usage, start, err)
			return out, err
		})
		if err == nil {
			return out, nil
		}
		errs = append(errs, fmt.Errorf("%s: %w", m.Name, err))
		if ctx.Err() != nil {
			break
		}
	}
	return none, errors.Join(errs...)
}

// taskSearch 只用于统计联网检索和读取网页的次数，不能分配模型。
const taskSearch = "search"

// taskTest 是检查模型能不能用时的调用。
const taskTest = "test"

// probeVoice 表示测试的是复刻或设计音色，失败不说明模型不能说话。
const probeVoice = "voice"

// searcher 返回第一个能联网的来源。
func (s *Service) searcher(ctx context.Context) (id, name string) {
	providers, err := s.Providers(ctx)
	if err != nil {
		return "", ""
	}
	for _, p := range providers {
		if !p.Enabled || !p.HasKey {
			continue
		}
		client, err := s.client(ctx, p.ID)
		if err != nil {
			continue
		}
		if v, ok := client.(llm.Searcher); ok && v.Searchable() {
			return p.ID, p.Name
		}
	}
	return "", ""
}

// SearchSource 返回能联网的模型来源名称，没有时为空。
func (s *Service) SearchSource(ctx context.Context) string {
	_, name := s.searcher(ctx)
	return name
}

// Search 用模型来源自带的接口检索。
func (s *Service) Search(ctx context.Context, siteID, query string, count int) ([]llm.Found, error) {
	id, name := s.searcher(ctx)
	if id == "" {
		return nil, ErrNotConfigured
	}
	return withKeys(ctx, s, id, func(client llm.Provider) ([]llm.Found, error) {
		start := time.Now()
		found, err := client.(llm.Searcher).Search(ctx, query, count)
		s.record(Call{Task: taskSearch, SiteID: siteID}, Model{Name: name}, llm.Usage{}, start, err)
		return found, err
	})
}

// ReadPage 用模型来源自带的接口读取网页，返回标题和正文。
func (s *Service) ReadPage(ctx context.Context, siteID, address string) (title, text string, err error) {
	id, name := s.searcher(ctx)
	if id == "" {
		return "", "", ErrNotConfigured
	}
	text, err = withKeys(ctx, s, id, func(client llm.Provider) (string, error) {
		start := time.Now()
		var text string
		var err error
		title, text, err = client.(llm.Searcher).Read(ctx, address)
		s.record(Call{Task: taskSearch, SiteID: siteID}, Model{Name: name + " 读取网页"}, llm.Usage{}, start, err)
		return text, err
	})
	return title, text, err
}

// CountSince 返回站点自某时刻起成功完成某类任务的次数，用于每日上限。
func (s *Service) CountSince(ctx context.Context, siteID, task string, since time.Time) (n int, err error) {
	err = s.db.Read.QueryRowContext(ctx, `SELECT count(*) FROM usage_log WHERE site_id = ? AND task = ? AND error = '' AND created_at >= ?`, siteID, task, since.Unix()).Scan(&n)
	return n, err
}

// SongsSince 返回网站从 since 起唱了几首，现编的和点歌时翻唱的都算。
func (s *Service) SongsSince(ctx context.Context, siteID string, since time.Time) (int, error) {
	written, err := s.CountSince(ctx, siteID, TaskSong, since)
	if err != nil {
		return 0, err
	}
	covered, err := s.CountSince(ctx, siteID, TaskCover, since)
	return written + covered, err
}

// EmbeddingModel 返回当前向量模型的 ID，未配置时为空。
func (s *Service) EmbeddingModel(ctx context.Context) string {
	list, err := s.routed(ctx, TaskEmbedding)
	if err != nil {
		return ""
	}
	return list[0].ID
}

func (s *Service) record(call Call, m Model, u llm.Usage, start time.Time, callErr error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	message := ""
	if callErr != nil {
		message = callErr.Error()
	}
	cost := m.cost(u)
	if call.Observe != nil {
		call.Observe(Attempt{Model: m.Name, Usage: u, Cost: cost, Duration: time.Since(start), Err: callErr})
	}
	if _, err := s.db.Write.ExecContext(ctx, `INSERT INTO usage_log (created_at, site_id, task, model_id, model_name, input_tokens, output_tokens, cached_tokens, cost, duration_ms, error, probe) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		start.Unix(), call.SiteID, call.Task, m.ID, cmp.Or(m.Name, m.Model), u.Input, u.Output, u.Cached, cost, time.Since(start).Milliseconds(), message, call.Probe); err != nil {
		slog.Error("写入模型用量失败", "error", err)
	}
}

// UsageRow 是按日期、网站、任务和模型汇总的用量。
type UsageRow struct {
	Day string `json:"day"`
	// Site 是网站名称，与网站无关的调用为空。
	Site string `json:"site"`
	Task string `json:"task"`
	// Model 是模型现在的名称，已经删除的是当时的名称。
	Model string `json:"model"`
	Calls int    `json:"calls"`
	// Errors 不含 Stopped。
	Errors int `json:"errors"`
	// Stopped 是中途取消的次数，例如回答时又来了新消息。
	Stopped int     `json:"stopped"`
	Input   int     `json:"input"`
	Output  int     `json:"output"`
	Cached  int     `json:"cached"`
	Cost    float64 `json:"cost"`
	AvgMS   float64 `json:"avg_ms"`
}

// Failure 是一个模型在一天里因为同一个原因失败的调用。
type Failure struct {
	Day   string    `json:"day"`
	Model string    `json:"model"`
	Error string    `json:"error"`
	Count int       `json:"count"`
	At    time.Time `json:"at"`
	// Recovered 表示这之后又成功过。
	Recovered bool `json:"recovered"`
}

const (
	// usageFrom 用现在的名称合并改过名的模型，?1 是起始时间，?2 是当地时间比 UTC 早的秒数。
	usageFrom = `WITH u AS (SELECT l.*, date(l.created_at + ?2, 'unixepoch') AS day, coalesce(nullif(m.name, ''), m.model, l.model_name) AS model,
			l.error LIKE '%context canceled%' AS stopped
		FROM usage_log l LEFT JOIN models m ON m.id = l.model_id WHERE l.created_at >= ?1) `
	maxFailures = 200
)

// Usage 汇总最近若干天的用量和失败原因，offset 是当地时间与 UTC 的差，用来划分日期。
func (s *Service) Usage(ctx context.Context, days int, offset time.Duration) ([]UsageRow, []Failure, error) {
	shift := int64(offset / time.Second)
	today := (time.Now().Unix() + shift) / 86400
	since := (today-int64(days)+1)*86400 - shift
	rows, err := store.Query(ctx, s.db.Read, func(rows *sql.Rows) (r UsageRow, err error) {
		err = rows.Scan(&r.Day, &r.Site, &r.Task, &r.Model, &r.Calls, &r.Errors, &r.Stopped, &r.Input, &r.Output, &r.Cached, &r.Cost, &r.AvgMS)
		return r, err
	}, usageFrom+`SELECT day, coalesce(s.name, ''), task, u.model, count(*), sum(error <> '' AND NOT stopped), sum(stopped), sum(input_tokens), sum(output_tokens), sum(cached_tokens), sum(cost), avg(duration_ms)
		FROM u LEFT JOIN sites s ON s.id = u.site_id GROUP BY day, u.site_id, task, u.model ORDER BY day DESC, sum(cost) DESC`, since, shift)
	if err != nil {
		return nil, nil, err
	}
	failures, err := store.Query(ctx, s.db.Read, func(rows *sql.Rows) (f Failure, err error) {
		var at int64
		err = rows.Scan(&f.Day, &f.Model, &f.Error, &f.Count, &at, &f.Recovered)
		f.At = time.Unix(at, 0).UTC()
		return f, err
	}, usageFrom+`, ok AS (SELECT model, max(id) AS id FROM u WHERE error = '' GROUP BY model)
		SELECT day, u.model, error, count(*), max(created_at), coalesce(max(u.id) < max(ok.id), 0)
		FROM u LEFT JOIN ok ON ok.model = u.model WHERE error <> '' AND NOT stopped
		GROUP BY day, u.model, error ORDER BY day DESC, count(*) DESC LIMIT ?3`, since, shift, maxFailures)
	return rows, failures, err
}

// Spent 是网站在一段时间里用一个模型的合计。
type Spent struct {
	Model                string
	Calls, Input, Output int
	// Cost 是估算的费用，单位为元。免费或不知道价格时为 0。
	Cost float64
}

// Spent 按模型汇总网站自某时刻起的用量，费用高的在前。
func (s *Service) Spent(ctx context.Context, siteID string, since time.Time) ([]Spent, error) {
	return store.Query(ctx, s.db.Read, func(rows *sql.Rows) (v Spent, err error) {
		err = rows.Scan(&v.Model, &v.Calls, &v.Input, &v.Output, &v.Cost)
		return v, err
	}, `SELECT model_name, count(*), sum(input_tokens), sum(output_tokens), sum(cost) FROM usage_log
		WHERE site_id = ? AND created_at >= ? GROUP BY model_name ORDER BY sum(cost) DESC, count(*) DESC, model_name`, siteID, since.Unix())
}

// Summary 是最近一段时间按来源和任务汇总的情况。
type Summary struct {
	// Spend 是每个来源估算的费用，键为来源 ID，单位为元。
	Spend map[string]float64 `json:"spend"`
	// Speed 是每类任务成功时的平均耗时，键为任务 ID，单位为毫秒。
	Speed map[string]float64 `json:"speed"`
	// Faults 是各项任务里最近一次调用失败、之后还没有成功过的模型，键依次为任务 ID 和模型 ID。
	Faults map[string]map[string]Fault `json:"faults"`
}

// Fault 是一次失败的调用。
type Fault struct {
	At    time.Time `json:"at"`
	Error string    `json:"error"`
}

// Summary 汇总最近若干天。已删除的来源和模型不计入。
func (s *Service) Summary(ctx context.Context, days int) (*Summary, error) {
	since := time.Now().AddDate(0, 0, -days).Unix()
	collect := func(query string) (map[string]float64, error) {
		out := map[string]float64{}
		_, err := store.Query(ctx, s.db.Read, func(rows *sql.Rows) (struct{}, error) {
			var key string
			var v float64
			err := rows.Scan(&key, &v)
			out[key] = v
			return struct{}{}, err
		}, query, since)
		return out, err
	}
	spend, err := collect(`SELECT m.provider_id, sum(u.cost) FROM usage_log u JOIN models m ON m.id = u.model_id WHERE u.created_at >= ? GROUP BY m.provider_id`)
	if err != nil {
		return nil, err
	}
	speed, err := collect(`SELECT task, avg(duration_ms) FROM usage_log WHERE created_at >= ? AND error = '' GROUP BY task`)
	if err != nil {
		return nil, err
	}
	faults, err := s.faults(ctx, since)
	return &Summary{Spend: spend, Speed: speed, Faults: faults}, err
}

// apart 是各用各的接口的任务，其余任务和没有写明内容的测试都是让模型写文字，能完成一项就能完成别的。
var apart = []string{TaskImage, TaskSong, TaskCover, TaskSpeech, TaskHearing, TaskEmbedding, probeVoice}

// faults 按任务找出最近一次失败的模型。被新消息打断的调用不算。
func (s *Service) faults(ctx context.Context, since int64) (map[string]map[string]Fault, error) {
	type call struct {
		id, at             int64
		task, model, fault string
	}
	calls, err := store.Query(ctx, s.db.Read, func(rows *sql.Rows) (c call, err error) {
		err = rows.Scan(&c.id, &c.at, &c.task, &c.model, &c.fault)
		return c, err
	}, `SELECT id, created_at, coalesce(nullif(probe, ''), task), model_id, error FROM usage_log WHERE id IN
		(SELECT max(id) FROM usage_log WHERE created_at >= ? AND error NOT LIKE '%context canceled%' GROUP BY model_id, task, probe) ORDER BY id`, since)
	out := map[string]map[string]Fault{}
	for _, t := range Tasks {
		out[t.ID] = map[string]Fault{}
		for _, c := range calls {
			same := c.task == t.ID || !slices.Contains(apart, c.task) && !slices.Contains(apart, t.ID)
			switch {
			case !same:
			case c.fault == "":
				delete(out[t.ID], c.model)
			default:
				out[t.ID][c.model] = Fault{At: time.Unix(c.at, 0), Error: c.fault}
			}
		}
	}
	return out, err
}

// TokensSince 返回站点自某时刻起消耗的 token，用于每日上限。
func (s *Service) TokensSince(ctx context.Context, siteID string, since time.Time) (n int, err error) {
	err = s.db.Read.QueryRowContext(ctx, `SELECT coalesce(sum(input_tokens + output_tokens), 0) FROM usage_log WHERE site_id = ? AND created_at >= ?`, siteID, since.Unix()).Scan(&n)
	return n, err
}
