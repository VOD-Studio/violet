// Package browse 用远程浏览器渲染网页，通过 Chrome DevTools Protocol 通信。
//
// 浏览器不直接联网：每个请求都在发出前拦下，由 MofuBot 用自己的 HTTP 客户端代取，
// 因此能连接哪些地址只由那个客户端决定。没有拦到的连接会撞上一个不可用的代理。
package browse

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/coder/websocket"

	"github.com/VOD-Studio/mofubot/internal/outbound"
)

const (
	pageTimeout = 40 * time.Second
	loadTimeout = 15 * time.Second
	// settle 留给脚本在加载完成后填入内容。
	settle      = 800 * time.Millisecond
	maxResource = 8 << 20
	maxTotal    = 60 << 20
	maxMessage  = 64 << 20
	maxPages    = 2
	// maxHeight 是截图的最大高度，再长的部分不截。
	maxHeight = 4000
	// deadProxy 不会有程序监听，用来拦下绕过请求拦截的连接。
	deadProxy = "http://127.0.0.1:9"
)

// Browser 是一个远程浏览器。
type Browser struct {
	// Address 是调试地址，http:// 开头时自动查找 WebSocket 地址。
	Address string
	// Client 代替浏览器发出全部请求，不能跟随跳转。
	Client *http.Client
	slots  chan struct{}
}

// New 创建浏览器。client 决定哪些地址可以访问。
func New(address string, client *http.Client) *Browser {
	own := *client
	own.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &Browser{Address: address, Client: &own, slots: make(chan struct{}, maxPages)}
}

// Content 是要渲染的内容，URL 与 HTML 二选一。
type Content struct {
	URL, HTML string
	// Width 是页面宽度，默认为 1200。
	Width int
}

// Page 是渲染后的网页。
type Page struct {
	URL string `json:"url"`
	// HTML 是脚本运行之后的内容。
	HTML string `json:"html"`
}

// Read 打开网页，返回脚本运行之后的内容。
func (b *Browser) Read(ctx context.Context, target string) (*Page, error) {
	var out Page
	err := b.open(ctx, Content{URL: target}, func(ctx context.Context, t *tab) error {
		return t.eval(ctx, `({url: location.href, html: document.documentElement.outerHTML})`, &out)
	})
	return &out, err
}

// Shot 渲染内容并截图，返回 JPEG。
func (b *Browser) Shot(ctx context.Context, c Content) ([]byte, error) {
	var out struct {
		Data []byte `json:"data"`
	}
	err := b.open(ctx, c, func(ctx context.Context, t *tab) error {
		var size struct{ W, H float64 }
		if err := t.eval(ctx, `({W: innerWidth, H: Math.max(document.documentElement.getBoundingClientRect().height, document.body ? document.body.scrollHeight : 0)})`, &size); err != nil {
			return err
		}
		return t.call(ctx, "Page.captureScreenshot", map[string]any{
			"format": "jpeg", "quality": 85, "captureBeyondViewport": true,
			"clip": map[string]any{"x": 0, "y": 0, "width": size.W, "height": min(max(size.H, 1), maxHeight), "scale": 1},
		}, &out)
	})
	return out.Data, err
}

// Check 确认能连上浏览器。
func (b *Browser) Check(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	c, err := b.dial(ctx)
	if err != nil {
		return err
	}
	c.close()
	return nil
}

func (b *Browser) open(ctx context.Context, content Content, use func(context.Context, *tab) error) error {
	select {
	case b.slots <- struct{}{}:
		defer func() { <-b.slots }()
	case <-ctx.Done():
		return ctx.Err()
	}
	ctx, cancel := context.WithTimeout(ctx, pageTimeout)
	defer cancel()
	c, err := b.dial(ctx)
	if err != nil {
		return err
	}
	defer c.close()
	root := &tab{conn: c}
	var opened struct {
		Context string `json:"browserContextId"`
		Target  string `json:"targetId"`
		Session string `json:"sessionId"`
	}
	// 每次使用独立的无痕环境，断开后连同页面一起清除。
	if err := root.call(ctx, "Target.createBrowserContext", map[string]any{"disposeOnDetach": true, "proxyServer": deadProxy, "proxyBypassList": "<-loopback>"}, &opened); err != nil {
		return err
	}
	if err := root.call(ctx, "Browser.setDownloadBehavior", map[string]any{"behavior": "deny", "browserContextId": opened.Context}, nil); err != nil {
		return err
	}
	if err := root.call(ctx, "Target.createTarget", map[string]any{"url": "about:blank", "browserContextId": opened.Context}, &opened); err != nil {
		return err
	}
	if err := root.call(ctx, "Target.attachToTarget", map[string]any{"targetId": opened.Target, "flatten": true}, &opened); err != nil {
		return err
	}
	t := &tab{conn: c, session: opened.Session}
	loaded := make(chan struct{}, 1)
	budget := make(chan int, 1)
	budget <- maxTotal
	c.listen(func(method string, params json.RawMessage) {
		switch method {
		case "Page.loadEventFired":
			select {
			case loaded <- struct{}{}:
			default:
			}
		case "Page.javascriptDialogOpening":
			_ = t.call(ctx, "Page.handleJavaScriptDialog", map[string]any{"accept": false}, nil)
		case "Fetch.requestPaused":
			b.fetch(ctx, t, params, budget)
		}
	})
	width := content.Width
	if width == 0 {
		width = 1200
	}
	for _, step := range []struct {
		method string
		params map[string]any
	}{
		{"Page.enable", nil},
		{"Network.enable", nil},
		{"Network.setBypassServiceWorker", map[string]any{"bypass": true}},
		{"Fetch.enable", map[string]any{"patterns": []any{map[string]string{"urlPattern": "*"}}}},
		// WebRTC 不经过代理，可以用来探测内网。
		{"Page.addScriptToEvaluateOnNewDocument", map[string]any{"source": "for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport']) delete globalThis[k]"}},
		{"Emulation.setDeviceMetricsOverride", map[string]any{"width": width, "height": 800, "deviceScaleFactor": 1, "mobile": false}},
	} {
		if err := t.call(ctx, step.method, step.params, nil); err != nil {
			return err
		}
	}
	if content.URL != "" {
		var out struct {
			Error string `json:"errorText"`
		}
		if err := t.call(ctx, "Page.navigate", map[string]any{"url": content.URL}, &out); err != nil {
			return err
		}
		if out.Error != "" {
			return errors.New("打不开：" + out.Error)
		}
	} else {
		var tree struct {
			FrameTree struct {
				Frame struct {
					ID string `json:"id"`
				} `json:"frame"`
			} `json:"frameTree"`
		}
		if err := t.call(ctx, "Page.getFrameTree", nil, &tree); err != nil {
			return err
		}
		// 没有文档类型时页面至少和窗口一样高，截图会留白。重复声明会被忽略。
		html := "<!doctype html>" + content.HTML
		if err := t.call(ctx, "Page.setDocumentContent", map[string]any{"frameId": tree.FrameTree.Frame.ID, "html": html}, nil); err != nil {
			return err
		}
	}
	// 有的网页一直在加载，到时间就用已经有的内容。
	select {
	case <-loaded:
	case <-time.After(loadTimeout):
	case <-ctx.Done():
		return ctx.Err()
	}
	select {
	case <-time.After(settle):
	case <-ctx.Done():
		return ctx.Err()
	}
	return use(ctx, t)
}

// fetch 代替浏览器取回一个资源。
func (b *Browser) fetch(ctx context.Context, t *tab, params json.RawMessage, budget chan int) {
	var in struct {
		ID      string `json:"requestId"`
		Request struct {
			URL     string            `json:"url"`
			Method  string            `json:"method"`
			Headers map[string]string `json:"headers"`
			Data    string            `json:"postData"`
		} `json:"request"`
	}
	if json.Unmarshal(params, &in) != nil {
		return
	}
	fail := func() {
		_ = t.call(ctx, "Fetch.failRequest", map[string]any{"requestId": in.ID, "errorReason": "AccessDenied"}, nil)
	}
	target, err := url.Parse(in.Request.URL)
	if err != nil || (target.Scheme != "http" && target.Scheme != "https") || target.User != nil {
		fail()
		return
	}
	req, err := http.NewRequestWithContext(ctx, in.Request.Method, target.String(), strings.NewReader(in.Request.Data))
	if err != nil {
		fail()
		return
	}
	for k, v := range in.Request.Headers {
		// 压缩交给 Go 处理，否则要自己解压。
		if !strings.EqualFold(k, "Accept-Encoding") && !strings.EqualFold(k, "Host") && !strings.HasPrefix(k, ":") {
			req.Header.Set(k, v)
		}
	}
	resp, err := b.Client.Do(req)
	if err != nil {
		fail()
		return
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResource+1))
	left := <-budget
	budget <- left - len(body)
	if err != nil || len(body) > maxResource || len(body) > left {
		fail()
		return
	}
	headers := []map[string]string{}
	for k, values := range resp.Header {
		if k == "Content-Length" || k == "Content-Encoding" || k == "Transfer-Encoding" {
			continue
		}
		for _, v := range values {
			headers = append(headers, map[string]string{"name": k, "value": v})
		}
	}
	_ = t.call(ctx, "Fetch.fulfillRequest", map[string]any{"requestId": in.ID, "responseCode": resp.StatusCode, "responseHeaders": headers, "body": base64.StdEncoding.EncodeToString(body)}, nil)
}

// dial 连接浏览器。
func (b *Browser) dial(ctx context.Context) (*conn, error) {
	address, err := url.Parse(b.Address)
	if err != nil {
		return nil, err
	}
	if address.Scheme == "http" || address.Scheme == "https" {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, address.JoinPath("json/version").String(), nil)
		if err != nil {
			return nil, err
		}
		req.Host = "localhost" // 浏览器拒绝用主机名访问调试接口
		resp, err := outbound.Do(http.DefaultClient, req)
		if err != nil {
			return nil, fmt.Errorf("连不上浏览器：%w", err)
		}
		defer func() { _ = resp.Body.Close() }()
		var version struct {
			URL string `json:"webSocketDebuggerUrl"`
		}
		if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&version); err != nil || version.URL == "" {
			return nil, errors.New("这个地址不是浏览器的调试地址")
		}
		found, err := url.Parse(version.URL)
		if err != nil {
			return nil, err
		}
		found.Host = address.Host
		found.Scheme = map[string]string{"http": "ws", "https": "wss"}[address.Scheme]
		address = found
	}
	ws, resp, err := websocket.Dial(ctx, address.String(), &websocket.DialOptions{Host: "localhost"})
	if resp != nil && resp.Body != nil {
		_ = resp.Body.Close()
	}
	if err != nil {
		return nil, fmt.Errorf("连不上浏览器：%w", err)
	}
	ws.SetReadLimit(maxMessage)
	c := &conn{ws: ws, waiting: map[int]chan message{}, done: make(chan struct{})}
	go c.run()
	return c, nil
}

// eval 在页面里求值，expression 返回可以转为 JSON 的对象。
func (t *tab) eval(ctx context.Context, expression string, out any) error {
	var result struct {
		Result struct {
			Value json.RawMessage `json:"value"`
		} `json:"result"`
	}
	if err := t.call(ctx, "Runtime.evaluate", map[string]any{"expression": expression, "returnByValue": true}, &result); err != nil {
		return err
	}
	return json.NewDecoder(bytes.NewReader(result.Result.Value)).Decode(out)
}
