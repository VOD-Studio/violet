// Package connect 让 MofuBot 使用网站以外的能力：联网检索、读取网页、外部 MCP 服务和外部智能体。
//
// 这些来源的内容都不可信，与站内的文章、评论一样对待。工具标记为 External 之后，本轮后续的写操作需要用户同意。
package connect

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/browse"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/store"
)

// ErrInvalid 表示设置不合法。
var ErrInvalid = errors.New("连接设置无效")

// keep 是读取设置时密钥的占位，原样提交表示不修改。
const keep = "••••••"

const settingKey = "connect"

// Settings 是全部外部连接的设置。
type Settings struct {
	Web     Web      `json:"web"`
	Servers []Server `json:"servers"`
	Agents  []Agent  `json:"agents"`
}

// Web 是联网能力的设置。
type Web struct {
	assistant.Audience
	// Read 允许打开网页。
	Read bool `json:"read"`
	// Search 是检索服务的种类，空表示不启用。
	Search  string `json:"search"`
	BaseURL string `json:"base_url"`
	APIKey  string `json:"api_key"`
	// Browser 是远程浏览器的调试地址，用来截图和读取需要运行脚本的网页，可以为空。
	Browser string `json:"browser"`
}

// Server 是一个 MCP 服务。URL 与 Command 二选一。
type Server struct {
	// ID 作为工具名称的前缀。
	ID      string `json:"id"`
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
	assistant.Audience
	URL     string            `json:"url"`
	Headers map[string]string `json:"headers"`
	// Command 是要启动的程序与参数，它与 MofuBot 使用同一个系统用户运行。
	Command []string          `json:"command"`
	Env     map[string]string `json:"env"`
}

// Status 是一个 MCP 服务的连接情况。
type Status struct {
	ID        string   `json:"id"`
	Connected bool     `json:"connected"`
	Error     string   `json:"error"`
	Tools     []string `json:"tools"`
}

// Service 管理外部连接，并作为扩展提供工具。
type Service struct {
	// Version 会告知对方，用于排查问题。
	Version string
	// Source 是能联网的模型来源，可以为空。
	Source Source
	// Workspace 是外部智能体默认工作的文件夹。
	Workspace string

	db  *store.DB
	box *secret.Box
	web *fetcher
	// icons 限制同时去取的网站图标。
	icons chan struct{}

	saving   sync.Mutex
	mu       sync.Mutex
	settings Settings
	servers  map[string]*client
	// browser 在没有填写地址时为 nil。
	browser renderer
	// sessions 是可以接着用的外部智能体会话，按对话与智能体区分。
	sessions map[string]*session
}

var _ assistant.Extension = (*Service)(nil)

// New 创建服务，Open 之后才会连接。
func New(db *store.DB, box *secret.Box) *Service {
	return &Service{db: db, box: box, web: newFetcher(), icons: make(chan struct{}, 4), settings: defaults(), servers: map[string]*client{}, sessions: map[string]*session{}}
}

// defaults 默认就能联网，不需要填写密钥。
func defaults() Settings {
	return Settings{Web: Web{Audience: assistant.Audience{Access: assistant.AccessAll, Sites: []string{}}, Read: true, Search: searchAuto}, Servers: []Server{}, Agents: []Agent{}}
}

// Open 读取设置并开始连接。
func (s *Service) Open(ctx context.Context) error {
	if err := s.abandonRuns(ctx); err != nil {
		return err
	}
	// 设置里的请求头、环境变量和密钥都可能是机密，因此整体加密保存。
	var sealed string
	if err := s.db.Setting(ctx, settingKey, &sealed); err != nil || sealed == "" {
		return err
	}
	raw, err := s.box.Open(sealed)
	if err != nil {
		return err
	}
	v := defaults()
	if err := json.Unmarshal([]byte(raw), &v); err != nil {
		return err
	}
	if v.Web.Search == "exa" && v.Web.APIKey == "" && v.Web.BaseURL == "" {
		v.Web.Search = searchAuto // 旧版本把不需要密钥的检索记作 exa
	}
	s.apply(v)
	return nil
}

// Tested 是一次试用检索的结果。
type Tested struct {
	// Service 是提供结果的检索服务。
	Service string `json:"service"`
	Results int    `json:"results"`
}

// TestSearch 用当前设置检索一次，失败时返回各个服务的原因。
func (s *Service) TestSearch(ctx context.Context) (*Tested, error) {
	s.mu.Lock()
	config := s.settings.Web
	s.mu.Unlock()
	if config.Search == "" {
		return nil, fmt.Errorf("%w: 没有启用联网检索", ErrInvalid)
	}
	list, name, err := online{config: config, source: s.Source}.search(ctx, "今天的新闻")
	if err != nil {
		return nil, err
	}
	for _, k := range searchKinds {
		if k.ID == name {
			name = k.Label
		}
	}
	return &Tested{Service: name, Results: len(list)}, nil
}

// Render 把 HTML 渲染成 JPEG 图片，没有配置浏览器时返回错误。
func (s *Service) Render(ctx context.Context, html string, width int) ([]byte, error) {
	s.mu.Lock()
	b := s.browser
	s.mu.Unlock()
	if b == nil {
		return nil, errors.New("后台还没有配置浏览器")
	}
	return b.Shot(ctx, browse.Content{HTML: html, Width: width})
}

// Close 断开全部连接。
func (s *Service) Close() {
	s.apply(defaults())
	s.mu.Lock()
	sessions := maps.Clone(s.sessions)
	s.mu.Unlock()
	for key, c := range sessions {
		s.drop(key, c)
	}
}

// apply 启用新设置，只重新连接有变化的服务。
func (s *Service) apply(v Settings) {
	s.mu.Lock()
	next := map[string]*client{}
	for _, server := range v.Servers {
		if !server.Enabled {
			continue
		}
		if old := s.servers[server.ID]; old != nil && same(old.server, server) {
			next[server.ID] = old
			delete(s.servers, server.ID)
			continue
		}
		next[server.ID] = connect(server, s.Version)
	}
	stopped := make([]*client, 0, len(s.servers))
	for _, old := range s.servers {
		stopped = append(stopped, old)
	}
	if v.Web.Browser == "" {
		s.browser = nil
	} else if v.Web.Browser != s.settings.Web.Browser {
		s.browser = browse.New(v.Web.Browser, s.web.client)
	}
	s.settings, s.servers = v, next
	s.mu.Unlock()
	for _, c := range stopped {
		c.close()
	}
}

func same(a, b Server) bool {
	a.Name, b.Name, a.Audience, b.Audience = "", "", assistant.Audience{}, assistant.Audience{}
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}

// Settings 返回隐藏了密钥的设置。
func (s *Service) Settings() Settings {
	s.mu.Lock()
	defer s.mu.Unlock()
	v := s.settings
	if v.Web.APIKey != "" {
		v.Web.APIKey = keep
	}
	v.Servers = append([]Server{}, v.Servers...)
	for i := range v.Servers {
		v.Servers[i].Headers, v.Servers[i].Env = hide(v.Servers[i].Headers), hide(v.Servers[i].Env)
	}
	v.Agents = append([]Agent{}, v.Agents...)
	for i := range v.Agents {
		v.Agents[i].Headers, v.Agents[i].Env = hide(v.Agents[i].Headers), hide(v.Agents[i].Env)
	}
	return v
}

func hide(m map[string]string) map[string]string {
	out := map[string]string{}
	for k := range m {
		out[k] = keep
	}
	return out
}

func restore(m, old map[string]string) map[string]string {
	out := map[string]string{}
	for k, v := range m {
		if v == keep {
			v = old[k]
		}
		out[k] = v
	}
	return out
}

var serverID = regexp.MustCompile(`^[a-z][a-z0-9_]{0,19}$`)

// Save 校验并保存设置，随后重新连接。
func (s *Service) Save(ctx context.Context, v Settings) (Settings, error) {
	s.saving.Lock()
	defer s.saving.Unlock()
	s.mu.Lock()
	old := s.settings
	s.mu.Unlock()
	if v.Web.APIKey == keep {
		v.Web.APIKey = old.Web.APIKey
	}
	v.Web.Normalize()
	if !v.Web.Valid() {
		return v, fmt.Errorf("%w: 使用范围不正确", ErrInvalid)
	}
	if v.Web.Search == searchAuto {
		v.Web.BaseURL, v.Web.APIKey = "", ""
	} else if v.Web.Search != "" {
		if _, err := newSearch(v.Web); err != nil {
			return v, err
		}
	}
	v.Web.Browser = strings.TrimSpace(v.Web.Browser)
	if address := v.Web.Browser; address != "" && address != old.Web.Browser {
		if u, err := url.Parse(address); err != nil || u.Host == "" || !slices.Contains([]string{"http", "https", "ws", "wss"}, u.Scheme) {
			return v, fmt.Errorf("%w: 浏览器地址需要以 http:// 或 ws:// 开头", ErrInvalid)
		}
		if err := browse.New(address, s.web.client).Check(ctx); err != nil {
			return v, fmt.Errorf("%w: %w", ErrInvalid, err)
		}
	}
	seen := map[string]bool{}
	for i := range v.Servers {
		n := &v.Servers[i]
		if !serverID.MatchString(n.ID) || seen[n.ID] {
			return v, fmt.Errorf("%w: 标识 %q 需以小写字母开头，只含小写字母、数字和下划线，最多 20 位，且不能重复", ErrInvalid, n.ID)
		}
		seen[n.ID] = true
		n.Normalize()
		if !n.Valid() || n.Name == "" {
			return v, fmt.Errorf("%w: %s 缺少名称或使用范围不正确", ErrInvalid, n.ID)
		}
		if (n.URL == "") == (len(n.Command) == 0) || (n.URL != "" && !strings.HasPrefix(n.URL, "https://") && !strings.HasPrefix(n.URL, "http://")) {
			return v, fmt.Errorf("%w: %s 需要填写 HTTP(S) 地址或启动命令中的一个", ErrInvalid, n.Name)
		}
		for _, o := range old.Servers {
			if o.ID == n.ID {
				n.Headers, n.Env = restore(n.Headers, o.Headers), restore(n.Env, o.Env)
			}
		}
	}
	agents, names := map[string]bool{}, map[string]bool{}
	for i := range v.Agents {
		a := &v.Agents[i]
		if err := s.checkAgent(a); err != nil {
			return v, err
		}
		if !serverID.MatchString(a.ID) || agents[a.ID] || names[a.Name] {
			return v, fmt.Errorf("%w: 外部智能体 %s 的名称或标识重复", ErrInvalid, a.Name)
		}
		agents[a.ID], names[a.Name] = true, true
		for _, o := range old.Agents {
			if o.ID == a.ID {
				a.Headers, a.Env = restore(a.Headers, o.Headers), restore(a.Env, o.Env)
			}
		}
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return v, err
	}
	if err := s.db.SetSetting(ctx, settingKey, s.box.Seal(string(raw))); err != nil {
		return v, err
	}
	s.apply(v)
	return s.Settings(), nil
}

// Status 返回各 MCP 服务的连接情况。
func (s *Service) Status() []Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := []Status{}
	for _, v := range s.settings.Servers {
		if c := s.servers[v.ID]; c != nil {
			out = append(out, c.status())
		}
	}
	return out
}

// Context 实现 assistant.Extension。
func (s *Service) Context(context.Context, assistant.Scope) string { return "" }

// After 实现 assistant.Extension。
func (s *Service) After(context.Context, assistant.Scope, string) {}

// Tools 实现 assistant.Extension。
func (s *Service) Tools(_ context.Context, scope assistant.Scope) []assistant.Tool {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []assistant.Tool
	if s.settings.Web.Allows(scope) {
		out = s.web.tools(online{s.settings.Web, s.Source, scope.SiteID, s.browser}, scope)
	}
	for _, v := range s.settings.Servers {
		if c := s.servers[v.ID]; c != nil && v.Allows(scope) {
			out = append(out, c.list(v.Name)...)
		}
	}
	return append(out, s.agentTools(scope)...)
}

const callTimeout = 2 * time.Minute

func failure(format string, args ...any) error {
	return &assistant.ToolError{Status: "error", Message: fmt.Sprintf(format, args...)}
}
