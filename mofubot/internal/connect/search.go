package connect

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/outbound"
)

// Result 是一条检索结果。
type Result struct {
	Title string `json:"title"`
	URL   string `json:"url"`
	Text  string `json:"text"`
}

// SearchFunc 执行一次检索。
type SearchFunc func(ctx context.Context, query string) ([]Result, error)

// SearchKind 是一种检索服务。新增服务时在 searchKinds 中登记。
type SearchKind struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Help  string `json:"help"`
	// DefaultBaseURL 为空时必须自己填写地址。
	DefaultBaseURL string `json:"default_base_url"`
	NeedsKey       bool   `json:"needs_key"`

	run func(ctx context.Context, base, key, query string) ([]Result, error)
}

// Source 是能联网的模型来源，例如提供检索接口的服务商。
type Source interface {
	// SearchSource 返回来源名称，没有能联网的来源时为空。
	SearchSource(ctx context.Context) string
	Search(ctx context.Context, siteID, query string, count int) ([]llm.Found, error)
	ReadPage(ctx context.Context, siteID, address string) (title, text string, err error)
}

// searchAuto 依次尝试模型来源自带的检索和不需要密钥的服务。
const searchAuto = "auto"

const (
	searchLimit = 6
	// maxExcerpt 限制每条结果的摘录，避免几条长文占满上下文。
	maxExcerpt = 1200
)

var (
	exaURL    = "https://mcp.exa.ai"
	tavilyURL = "https://api.tavily.com"
)

// stepTimeout 限制自动模式里每个服务的时间，连不上时尽快换下一个。
const stepTimeout = 12 * time.Second

// searchClient 访问管理员填写的检索服务，它可以在内网。
var searchClient = &http.Client{Timeout: 20 * time.Second, Transport: outbound.Transport(nil)}

var searchKinds = []SearchKind{
	{ID: searchAuto, Label: "自动", Help: "模型来源自带检索时优先使用它，费用由那个来源收取；否则依次使用 Exa 和 Tavily 不需要密钥的检索，免费额度有限。"},
	{ID: "exa", Label: "Exa", Help: "在 exa.ai 创建密钥。", DefaultBaseURL: exaURL, NeedsKey: true, run: searchExa},
	{ID: "bocha", Label: "博查", Help: "在 open.bochaai.com 创建密钥。", DefaultBaseURL: "https://api.bochaai.com", NeedsKey: true, run: func(ctx context.Context, base, key, query string) ([]Result, error) {
		var out struct {
			Data struct {
				WebPages struct {
					Value []struct{ Name, URL, Snippet, Summary string }
				}
			}
		}
		err := request(ctx, http.MethodPost, base+"/v1/web-search", http.Header{"Authorization": {"Bearer " + key}}, map[string]any{"query": query, "summary": true, "count": searchLimit}, &out)
		list := make([]Result, 0, searchLimit)
		for _, v := range out.Data.WebPages.Value {
			list = append(list, Result{v.Name, v.URL, cmp.Or(v.Summary, v.Snippet)})
		}
		return list, err
	}},
	{ID: "tavily", Label: "Tavily", Help: "在 tavily.com 创建密钥。", DefaultBaseURL: tavilyURL, NeedsKey: true, run: func(ctx context.Context, base, key, query string) ([]Result, error) {
		var out plainResults
		err := request(ctx, http.MethodPost, base+"/search", http.Header{"Authorization": {"Bearer " + key}}, map[string]any{"query": query, "max_results": searchLimit}, &out)
		return out.list(), err
	}},
	{ID: "brave", Label: "Brave Search", Help: "在 brave.com/search/api 创建密钥。", DefaultBaseURL: "https://api.search.brave.com", NeedsKey: true, run: func(ctx context.Context, base, key, query string) ([]Result, error) {
		var out struct {
			Web struct {
				Results []struct{ Title, URL, Description string }
			}
		}
		err := request(ctx, http.MethodGet, base+"/res/v1/web/search?count=6&q="+url.QueryEscape(query), http.Header{"X-Subscription-Token": {key}}, nil, &out)
		list := make([]Result, 0, searchLimit)
		for _, v := range out.Web.Results {
			list = append(list, Result{v.Title, v.URL, v.Description})
		}
		return list, err
	}},
	{ID: "searxng", Label: "SearXNG", Help: "填写自己部署的地址，需要在它的设置里允许 json 格式。", run: func(ctx context.Context, base, _, query string) ([]Result, error) {
		var out plainResults
		err := request(ctx, http.MethodGet, base+"/search?format=json&q="+url.QueryEscape(query), nil, nil, &out)
		return out.list(), err
	}},
}

// searchExa 调用 Exa 公开的 MCP 工具。它不需要握手，返回的是一段文字，各条结果用分隔线隔开。
func searchExa(ctx context.Context, base, key, query string) ([]Result, error) {
	header := http.Header{"Accept": {"application/json, text/event-stream"}}
	if key != "" {
		header.Set("X-Api-Key", key)
	}
	raw, err := fetch(ctx, http.MethodPost, base+"/mcp", header, map[string]any{
		"jsonrpc": "2.0", "id": 1, "method": "tools/call",
		"params": map[string]any{"name": "web_search_exa", "arguments": map[string]any{"query": query, "numResults": searchLimit}},
	})
	if err != nil {
		return nil, err
	}
	if _, data, ok := bytes.Cut(raw, []byte("data: ")); ok && !bytes.HasPrefix(raw, []byte("{")) {
		raw, _, _ = bytes.Cut(data, []byte("\n"))
	}
	var out struct {
		Result struct {
			Content []struct {
				Text string `json:"text"`
			} `json:"content"`
			IsError bool `json:"isError"`
		} `json:"result"`
		Error *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("检索结果无法解析: %w", err)
	}
	if out.Error != nil {
		return nil, errors.New(out.Error.Message)
	}
	text := ""
	for _, c := range out.Result.Content {
		text += c.Text
	}
	if out.Result.IsError {
		return nil, errors.New(clip(text, 200))
	}
	var list []Result
	for _, item := range strings.Split("\n\n---\n\n"+text, "\n\n---\n\nTitle: ")[1:] {
		title, rest, _ := strings.Cut(item, "\n")
		address, rest, _ := strings.Cut(strings.TrimPrefix(rest, "URL: "), "\n")
		if _, excerpt, ok := strings.Cut(rest, "Highlights:\n"); ok {
			rest = excerpt
		}
		list = append(list, Result{title, address, clip(strings.TrimSpace(rest), maxExcerpt)})
	}
	return list, nil
}

// plainResults 是 Tavily 与 SearXNG 共同的响应格式。
type plainResults struct {
	Results []struct{ Title, URL, Content string }
}

func (p plainResults) list() (out []Result) {
	for _, v := range p.Results {
		out = append(out, Result{v.Title, v.URL, v.Content})
	}
	return out
}

// SearchKinds 列出支持的检索服务。
func SearchKinds() []SearchKind { return searchKinds }

// freeSearches 是不需要密钥的检索服务，依次尝试。
var freeSearches = []struct {
	name string
	run  SearchFunc
}{
	{"Exa", func(ctx context.Context, query string) ([]Result, error) { return searchExa(ctx, exaURL, "", query) }},
	{"Tavily", func(ctx context.Context, query string) ([]Result, error) {
		var out plainResults
		err := request(ctx, http.MethodPost, tavilyURL+"/search", http.Header{"X-Tavily-Access-Mode": {"keyless"}}, map[string]any{"query": query, "max_results": searchLimit}, &out)
		return out.list(), err
	}},
}

// online 是一次对话能用的联网设置。
type online struct {
	config  Web
	source  Source
	siteID  string
	browser renderer
}

// search 返回结果和提供结果的服务。
func (o online) search(ctx context.Context, query string) ([]Result, string, error) {
	if o.config.Search != searchAuto {
		run, err := newSearch(o.config)
		if err != nil {
			return nil, "", err
		}
		list, err := run(ctx, query)
		return list, o.config.Search, err
	}
	steps := freeSearches
	if o.source != nil {
		if name := o.source.SearchSource(ctx); name != "" {
			steps = append([]struct {
				name string
				run  SearchFunc
			}{{name, func(ctx context.Context, query string) ([]Result, error) {
				found, err := o.source.Search(ctx, o.siteID, query, searchLimit)
				out := make([]Result, 0, len(found))
				for _, f := range found {
					out = append(out, Result{f.Title, f.URL, f.Summary})
				}
				return out, err
			}}}, steps...)
		}
	}
	var errs []error
	for _, step := range steps {
		attempt, cancel := context.WithTimeout(ctx, stepTimeout)
		list, err := step.run(attempt, query)
		cancel()
		if err == nil {
			return list[:min(len(list), searchLimit)], step.name, nil
		}
		errs = append(errs, fmt.Errorf("%s: %w", step.name, err))
		if ctx.Err() != nil {
			break
		}
	}
	return nil, "", errors.Join(errs...)
}

func newSearch(config Web) (SearchFunc, error) {
	for _, k := range searchKinds {
		if k.ID != config.Search || k.run == nil {
			continue
		}
		base := strings.TrimRight(cmp.Or(config.BaseURL, k.DefaultBaseURL), "/")
		if u, err := url.Parse(base); err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
			return nil, fmt.Errorf("%w: %s 需要填写 HTTP(S) 地址", ErrInvalid, k.Label)
		}
		// 自己填写的地址可能是代为附上密钥的中转服务。
		if k.NeedsKey && config.APIKey == "" && base == k.DefaultBaseURL {
			return nil, fmt.Errorf("%w: %s 需要填写密钥", ErrInvalid, k.Label)
		}
		return func(ctx context.Context, query string) ([]Result, error) {
			list, err := k.run(ctx, base, config.APIKey, query)
			return list[:min(len(list), searchLimit)], err
		}, nil
	}
	return nil, fmt.Errorf("%w: 不支持的检索服务 %q", ErrInvalid, config.Search)
}

func request(ctx context.Context, method, address string, header http.Header, in, out any) error {
	if header == nil {
		header = http.Header{}
	}
	header.Set("Accept", "application/json")
	raw, err := fetch(ctx, method, address, header, in)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, out)
}

func fetch(ctx context.Context, method, address string, header http.Header, in any) ([]byte, error) {
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return nil, err
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, address, body)
	if err != nil {
		return nil, err
	}
	req.Header = header
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := outbound.Do(searchClient, req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, clip(string(raw), 200))
	}
	return raw, nil
}
