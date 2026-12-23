package mofubot

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"

	"violet-api/config"
	app "violet-api/internal/application/mofubot"
	"violet-api/internal/middleware"
)

const (
	apiPrefix = "/api/v1"
	// maxResponse 单次读取的响应上限，防止大结果占满内存。
	maxResponse = 8 << 20
)

// Dispatcher 在进程内把请求交给本站的完整路由，与浏览器发来的请求走同一套中间件。
type Dispatcher struct {
	cookie  config.CookieConfig
	handler atomic.Pointer[http.Handler]
}

func NewDispatcher(cookie config.CookieConfig) *Dispatcher { return &Dispatcher{cookie: cookie} }

var _ app.Dispatcher = (*Dispatcher)(nil)

// Bind 设置路由。路由依赖各模块的 handler，因此在全部装配完成后绑定。
func (d *Dispatcher) Bind(handler http.Handler) { d.handler.Store(&handler) }

func (d *Dispatcher) Do(ctx context.Context, in app.Request) (*app.Response, error) {
	handler := d.handler.Load()
	if handler == nil {
		return nil, errors.New("路由尚未就绪")
	}
	target := apiPrefix + in.Path
	if len(in.Query) > 0 {
		target += "?" + url.Values(in.Query).Encode()
	}
	req, err := http.NewRequestWithContext(detached{ctx}, in.Method, "http://internal"+target, bytes.NewReader(in.Body))
	if err != nil {
		return nil, err
	}
	req.RequestURI = target
	req.RemoteAddr = net.JoinHostPort("127.0.0.1", "0")
	if in.ClientIP != "" {
		req.RemoteAddr = net.JoinHostPort(strings.Trim(in.ClientIP, "[]"), "0")
	}
	req.Header.Set("User-Agent", in.UserAgent)
	req.Header.Set("Accept", "application/json")
	if len(in.Body) > 0 {
		req.Header.Set("Content-Type", "application/json")
	}
	if in.SessionID != "" {
		req.AddCookie(&http.Cookie{Name: d.cookie.SessionName, Value: in.SessionID})
	}
	// 双重提交校验只要求 Cookie 与请求头一致。这里的调用方已经通过身份校验，不存在跨站伪造。
	csrf := make([]byte, 16)
	_, _ = rand.Read(csrf)
	req.AddCookie(&http.Cookie{Name: d.cookie.CSRFName, Value: hex.EncodeToString(csrf)})
	req.Header.Set(middleware.CSRFHeaderName, hex.EncodeToString(csrf))

	recorder := &recorder{header: http.Header{}, status: http.StatusOK}
	(*handler).ServeHTTP(recorder, req)
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if recorder.overflow {
		return nil, errors.New("响应过大")
	}
	if location := recorder.header.Get("Location"); recorder.status >= 300 && recorder.status < 400 {
		return nil, errors.New("接口返回了跳转：" + location)
	}
	return &app.Response{Status: recorder.status, Body: recorder.body.Bytes()}, nil
}

// detached 只保留取消与超时。用户确认时外层本身是一次 HTTP 请求，沿用它的值会让 chi 复用外层的
// 路由匹配结果，也会把外层的登录信息带进新请求。
type detached struct{ context.Context }

func (detached) Value(any) any { return nil }

type recorder struct {
	header   http.Header
	body     bytes.Buffer
	status   int
	wrote    bool
	overflow bool
}

func (r *recorder) Header() http.Header { return r.header }

func (r *recorder) WriteHeader(status int) {
	if !r.wrote {
		r.status, r.wrote = status, true
	}
}

func (r *recorder) Write(p []byte) (int, error) {
	r.wrote = true
	if r.body.Len()+len(p) > maxResponse {
		r.overflow = true
		return 0, errors.New("响应过大")
	}
	return r.body.Write(p)
}
