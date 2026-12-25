package outbound

import (
	"context"
	"crypto/tls"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

func post(t *testing.T, c *http.Client, address string) error {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, address, strings.NewReader("你好"))
	if err != nil {
		t.Fatal(err)
	}
	resp, err := Do(c, req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	_, err = io.ReadAll(resp.Body)
	return err
}

// flaky 是加密服务，前 drop 个连接在握手时就断开。
func flaky(t *testing.T, drop int32) (c *http.Client, address string, dials, hits *atomic.Int32) {
	t.Helper()
	wait := retryWait
	retryWait = time.Millisecond
	t.Cleanup(func() { retryWait = wait })
	dials, hits = new(atomic.Int32), new(atomic.Int32)
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if body, err := io.ReadAll(r.Body); err != nil || string(body) != "你好" {
			t.Errorf("重发的内容不对：%q %v", body, err)
		}
	}))
	server.EnableHTTP2 = true
	server.Listener = dropListener{server.Listener, drop, dials}
	server.StartTLS()
	t.Cleanup(server.Close)
	return &http.Client{Transport: Transport(func(t *http.Transport) {
		t.TLSClientConfig = &tls.Config{InsecureSkipVerify: true} // #nosec G402 -- 测试服务器
	})}, server.URL, dials, hits
}

type dropListener struct {
	net.Listener
	drop  int32
	dials *atomic.Int32
}

func (l dropListener) Accept() (net.Conn, error) {
	for {
		c, err := l.Listener.Accept()
		if err != nil || l.dials.Add(1) > l.drop {
			return c, err
		}
		_, _ = c.Read(make([]byte, 4096))
		_ = c.Close()
	}
}

func TestReconnectsWhenHandshakeDropped(t *testing.T) {
	c, address, dials, hits := flaky(t, 2)
	if err := post(t, c, address); err != nil || dials.Load() != 3 || hits.Load() != 1 {
		t.Errorf("握手时断开应重新连接，只送达一次：%v，连接 %d 次，送达 %d 次", err, dials.Load(), hits.Load())
	}
}

func TestGivesUpWithPlainWords(t *testing.T) {
	c, address, dials, _ := flaky(t, 100)
	err := post(t, c, address)
	if !errors.Is(err, errUnsent) || !Dropped(err) || strings.Contains(err.Error(), "http") || dials.Load() != maxTries {
		t.Errorf("应说明没有连上且不带网址：%v，连接 %d 次", err, dials.Load())
	}
}

// dropping 是不加密的服务，第 drop 次请求收到后不回应就断开连接。
func dropping(t *testing.T, drop int32) (address string, hits *atomic.Int32) {
	t.Helper()
	hits = new(atomic.Int32)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if hits.Add(1) == drop {
			conn, _, err := http.NewResponseController(w).Hijack()
			if err != nil {
				t.Error(err)
				return
			}
			_ = conn.Close()
		}
	}))
	t.Cleanup(server.Close)
	return server.URL, hits
}

func TestDeliveredRequestIsNotRepeated(t *testing.T) {
	for _, drop := range []int32{1, 2} {
		address, hits := dropping(t, drop)
		c := &http.Client{Transport: Transport(nil)}
		var err error
		for range drop {
			err = post(t, c, address)
		}
		if !errors.Is(err, errDropped) || hits.Load() != drop {
			t.Errorf("连上之后断开时对方可能已经收到，无论连接是不是复用的都不应重发：%v，请求 %d 次", err, hits.Load())
		}
	}
}

func TestPlain(t *testing.T) {
	wrap := func(err error) error { return &url.Error{Op: "Post", URL: "https://a.example/key", Err: err} }
	for _, v := range []struct{ in, want error }{
		{wrap(io.ErrUnexpectedEOF), errDropped},
		{wrap(context.DeadlineExceeded), errSlow},
		{wrap(unsentError{context.DeadlineExceeded}), errUnreachable},
		{wrap(unsentError{&net.OpError{Op: "dial", Err: syscall.ECONNREFUSED}}), errRefused},
		{wrap(unsentError{&net.OpError{Op: "proxyconnect", Err: &net.OpError{Op: "dial", Err: syscall.ECONNREFUSED}}}), errProxy},
		{wrap(unsentError{&net.OpError{Op: "proxyconnect", Err: &net.DNSError{Err: "no such host"}}}), errProxy},
		{wrap(unsentError{&net.DNSError{Err: "no such host"}}), errNoHost},
		{wrap(unsentError{&tls.CertificateVerificationError{Err: errors.New("x")}}), errCertificate},
	} {
		got := Plain(v.in)
		if got.Error() != v.want.Error() || Plain(got).Error() != got.Error() {
			t.Errorf("%v 应写成 %v，实际 %v", v.in, v.want, got)
		}
	}
	if got := Plain(wrap(context.Canceled)); got.Error() != "context canceled" {
		t.Errorf("主动取消应保留原样，统计按它区分：%v", got)
	}
	if got := Plain(wrap(errors.New("别的问题"))); got.Error() != "别的问题" {
		t.Errorf("其他错误只去掉网址：%v", got)
	}
}

func TestProxyIsNamed(t *testing.T) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	_ = l.Close()
	proxy := &url.URL{Scheme: "http", Host: l.Addr().String()}
	c := &http.Client{Transport: Transport(func(t *http.Transport) { t.Proxy = http.ProxyURL(proxy) })}
	if err := post(t, c, "https://a.example"); !errors.Is(err, errProxy) {
		t.Errorf("代理没有运行时应说明是代理的问题：%v", err)
	}
}
