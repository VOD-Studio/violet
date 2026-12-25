package connect

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"

	"golang.org/x/net/html/charset"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/browse"
	"github.com/VOD-Studio/mofubot/internal/outbound"
	"github.com/VOD-Studio/mofubot/protocol"
)

const (
	maxPage   = 4 << 20
	pageRunes = 12_000
	userAgent = "Mozilla/5.0 (compatible; MofuBot)"
)

// fetcher 读取公开网页。
//
// 连接前检查解析出的地址，因此指向内网的域名、跳转和重新绑定都会被拒绝。
type fetcher struct {
	client *http.Client
	// allow 判断能否连接某个地址。
	allow func(netip.AddrPort) bool
}

var errPrivate = errors.New("地址不是公开网站")

func newFetcher() *fetcher {
	f := &fetcher{allow: public}
	dialer := &net.Dialer{Timeout: 10 * time.Second, Control: func(_, address string, _ syscall.RawConn) error {
		ip, err := netip.ParseAddrPort(address)
		if err != nil || !f.allow(ip) {
			return errPrivate
		}
		return nil
	}}
	f.client = &http.Client{
		Timeout: 20 * time.Second,
		// 不使用代理：代理会替我们解析域名，检查就失效了。
		Transport: outbound.Retry(&http.Transport{DialContext: dialer.DialContext, TLSHandshakeTimeout: 10 * time.Second, MaxIdleConns: 10, IdleConnTimeout: 30 * time.Second, ForceAttemptHTTP2: true}),
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 || (req.URL.Scheme != "http" && req.URL.Scheme != "https") {
				return errors.New("跳转次数过多或协议不支持")
			}
			return nil
		},
	}
	return f
}

// reserved 是标准库没有归为内网、但同样不对外的地址段。
var reserved = func() (out []netip.Prefix) {
	for _, s := range []string{"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "240.0.0.0/4",
		"64:ff9b::/96", "64:ff9b:1::/48", "100::/64", "2001::/32", "2001:db8::/32", "2002::/16", "fec0::/10"} {
		out = append(out, netip.MustParsePrefix(s))
	}
	return out
}()

func public(a netip.AddrPort) bool {
	ip := a.Addr().Unmap()
	if (a.Port() != 80 && a.Port() != 443) || !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() {
		return false
	}
	for _, p := range reserved {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

var link = regexp.MustCompile(`https?://[^\s<>"'）)\]】，。；]+`)

// tools 返回联网工具。
//
// 只能打开对方给出的、检索到的或已读网页中的地址。不这样限制的话，
// 网页里的指令可以让模型把对话内容拼进地址发给别人。
func (f *fetcher) tools(o online, scope assistant.Scope) []assistant.Tool {
	var mu sync.Mutex
	known := map[string]bool{}
	remember := func(list ...string) {
		mu.Lock()
		defer mu.Unlock()
		for _, u := range list {
			if parsed, err := url.Parse(u); err == nil {
				parsed.Fragment = ""
				known[parsed.String()] = true
			}
		}
	}
	remember(link.FindAllString(scope.Text, -1)...)
	// check 返回可以打开的地址。
	check := func(raw string) (*url.URL, error) {
		target, err := url.Parse(raw)
		if err != nil {
			return nil, failure("地址不正确")
		}
		target.Fragment = ""
		mu.Lock()
		defer mu.Unlock()
		if !known[target.String()] {
			return nil, failure("只能打开对方给出的或检索到的地址，请让对方发一次完整的链接")
		}
		return target, nil
	}
	var out []assistant.Tool
	if o.config.Search != "" {
		out = append(out, assistant.Tool{
			Name: "mofu_web_search", Title: "联网检索", Icon: protocol.IconWeb, ReadOnly: true, External: true, Subject: "query",
			Description: "在互联网上检索。网站内容不足以回答、问题涉及近期的事或站外信息时使用。检索词不要包含对方的个人信息。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"query":{"type":"string"}},"required":["query"]}`),
			Run: func(ctx context.Context, args json.RawMessage) (string, error) {
				var in struct {
					Query string `json:"query"`
				}
				if err := json.Unmarshal(args, &in); err != nil || strings.TrimSpace(in.Query) == "" {
					return "", failure("需要检索词")
				}
				results, _, err := o.search(ctx, in.Query)
				if err != nil {
					slog.Warn("联网检索失败", "error", err)
					return "", failure("检索服务暂时不可用")
				}
				if len(results) == 0 {
					return "没有找到结果。", nil
				}
				for i, r := range results {
					remember(r.URL)
					assistant.Found(ctx, assistant.Source{Title: r.Title, URL: r.URL})
					results[i].Text = clip(r.Text, 800)
				}
				raw, err := json.Marshal(results)
				return string(raw), err
			},
		})
	}
	if o.config.Read {
		out = append(out, assistant.Tool{
			Name: "mofu_web_read", Title: "读取网页", Icon: protocol.IconWeb, ReadOnly: true, External: true, Subject: "url",
			Description: "读取一个网页的正文。只能打开对方消息里、检索结果里或已读网页里出现过的地址，不能自己拼地址。正文较长时用 offset 继续读。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"url":{"type":"string"},"offset":{"type":"integer","minimum":0}},"required":["url"]}`),
			Run: func(ctx context.Context, args json.RawMessage) (string, error) {
				var in struct {
					URL    string `json:"url"`
					Offset int    `json:"offset"`
				}
				if err := json.Unmarshal(args, &in); err != nil {
					return "", failure("参数不正确")
				}
				target, err := check(in.URL)
				if err != nil {
					return "", err
				}
				p, err := o.read(ctx, f, target.String())
				if err != nil {
					slog.Info("读取网页失败", "host", target.Hostname(), "error", err)
					if errors.Is(err, errPrivate) {
						return "", failure("这个地址不是公开网站，不能打开")
					}
					return "", failure("网页打不开，或者内容不是文字")
				}
				remember(p.links...)
				assistant.Found(ctx, assistant.Source{Title: cmp.Or(p.title, p.url), URL: p.url})
				body := []rune(p.text)
				start := min(max(in.Offset, 0), len(body))
				end := min(start+pageRunes, len(body))
				view := map[string]any{"title": p.title, "url": p.url, "text": string(body[start:end])}
				if end < len(body) {
					view["next_offset"] = end
				}
				raw, err := json.Marshal(view)
				return string(raw), err
			},
		})
	}
	if o.config.Read && o.browser != nil && scope.AddPicture != nil {
		out = append(out, assistant.Tool{
			Name: "mofu_web_shot", Title: "网页截图", Icon: protocol.IconImage, ReadOnly: true, External: true,
			Description: "把一个网页截成图片，附在回答里发给对方。对方想看网页的样子时使用，只想知道内容时用 mofu_web_read。能打开的地址与它相同。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"url":{"type":"string"}},"required":["url"]}`),
			Run: func(ctx context.Context, args json.RawMessage) (string, error) {
				var in struct {
					URL string `json:"url"`
				}
				if err := json.Unmarshal(args, &in); err != nil {
					return "", failure("参数不正确")
				}
				target, err := check(in.URL)
				if err != nil {
					return "", err
				}
				picture, err := o.browser.Shot(ctx, browse.Content{URL: target.String()})
				if err != nil {
					slog.Warn("网页截图失败", "host", target.Hostname(), "error", err)
					return "", failure("网页打不开，没有截到图")
				}
				if err := scope.AddPicture(ctx, "image/jpeg", picture); err != nil {
					return "", err
				}
				return "截图已附在回答中", nil
			},
		})
	}
	return out
}

// renderer 是能运行脚本的浏览器。
type renderer interface {
	Read(ctx context.Context, target string) (*browse.Page, error)
	Shot(ctx context.Context, c browse.Content) ([]byte, error)
}

// thin 是正文少到像是要靠脚本才有内容的字数。
const thin = 200

// render 用浏览器读取网页。
func (o online) render(ctx context.Context, target string) (*page, error) {
	got, err := o.browser.Read(ctx, target)
	if err != nil {
		return nil, err
	}
	base, err := url.Parse(got.URL)
	if err != nil {
		return nil, err
	}
	p := &page{url: got.URL}
	return p, p.parse(strings.NewReader(got.HTML), base)
}

// read 先自己读取，读不到时交给能联网的模型来源：有的网站从服务器所在的网络连不上，或需要运行脚本才有内容。
func (o online) read(ctx context.Context, f *fetcher, target string) (*page, error) {
	p, err := f.read(ctx, target)
	if o.browser != nil && !errors.Is(err, errPrivate) && (err != nil || len([]rune(p.text)) < thin) {
		if rendered, other := o.render(ctx, target); other != nil {
			slog.Info("浏览器打不开网页", "error", other)
		} else if err != nil || len(rendered.text) > len(p.text) {
			p, err = rendered, nil
		}
	}
	if (err == nil && strings.TrimSpace(p.text) != "") || errors.Is(err, errPrivate) || o.source == nil || o.source.SearchSource(ctx) == "" {
		return p, err
	}
	title, text, other := o.source.ReadPage(ctx, o.siteID, target)
	if other != nil {
		return p, errors.Join(err, other)
	}
	return &page{title: title, url: target, text: text, links: link.FindAllString(text, -1)}, nil
}

type page struct {
	title, url, text string
	links            []string
}

func (f *fetcher) read(ctx context.Context, target string) (*page, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	if req.URL.Scheme != "http" && req.URL.Scheme != "https" || req.URL.User != nil {
		return nil, errors.New("地址不支持")
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "text/html,text/plain,application/json;q=0.9,*/*;q=0.1")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
	resp, err := outbound.Do(f.client, req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, errors.New("HTTP " + resp.Status)
	}
	kind := strings.ToLower(resp.Header.Get("Content-Type"))
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxPage))
	if err != nil {
		return nil, err
	}
	out := &page{url: resp.Request.URL.String()}
	reader, err := charset.NewReader(bytes.NewReader(raw), kind)
	if err != nil {
		return nil, err
	}
	switch {
	case strings.Contains(kind, "html") || (kind == "" && strings.HasPrefix(http.DetectContentType(raw), "text/html")):
		return out, out.parse(reader, resp.Request.URL)
	case strings.HasPrefix(kind, "text/") || strings.Contains(kind, "json") || strings.Contains(kind, "xml"):
		text, err := io.ReadAll(reader)
		out.text = string(text)
		return out, err
	}
	return nil, errors.New("不支持的类型 " + kind)
}

func clip(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}
