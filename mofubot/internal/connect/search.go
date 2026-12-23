package connect

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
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

const searchLimit = 6

// searchClient 访问管理员填写的检索服务，它可以在内网。
var searchClient = &http.Client{Timeout: 20 * time.Second}

var searchKinds = []SearchKind{
	{ID: "bing", Label: "必应（不需要密钥）", Help: "使用必应公开的 RSS 结果，不用注册。结果较少，也没有可用性保证，用量大时换成其他服务。", DefaultBaseURL: "https://www.bing.com", run: func(ctx context.Context, base, _, query string) ([]Result, error) {
		raw, err := fetch(ctx, http.MethodGet, base+"/search?format=rss&q="+url.QueryEscape(query), http.Header{"User-Agent": {userAgent}, "Accept": {"application/rss+xml, application/xml"}, "Accept-Language": {"zh-CN,zh;q=0.9,en;q=0.8"}}, nil)
		if err != nil {
			return nil, err
		}
		var out struct {
			Items []struct {
				Title string `xml:"title"`
				Link  string `xml:"link"`
				Text  string `xml:"description"`
			} `xml:"channel>item"`
		}
		if err := xml.Unmarshal(raw, &out); err != nil {
			return nil, fmt.Errorf("检索结果不是 RSS: %w", err)
		}
		list := make([]Result, 0, len(out.Items))
		for _, v := range out.Items {
			list = append(list, Result{v.Title, v.Link, v.Text})
		}
		return list, nil
	}},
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
	{ID: "tavily", Label: "Tavily", Help: "在 tavily.com 创建密钥。", DefaultBaseURL: "https://api.tavily.com", NeedsKey: true, run: func(ctx context.Context, base, key, query string) ([]Result, error) {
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

func newSearch(config Web) (SearchFunc, error) {
	for _, k := range searchKinds {
		if k.ID != config.Search {
			continue
		}
		base := strings.TrimRight(cmp.Or(config.BaseURL, k.DefaultBaseURL), "/")
		if u, err := url.Parse(base); err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
			return nil, fmt.Errorf("%w: %s 需要填写 HTTP(S) 地址", ErrInvalid, k.Label)
		}
		if k.NeedsKey && config.APIKey == "" {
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
	resp, err := searchClient.Do(req)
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
