// Package outbound 向外部服务发请求：连接在请求发出之前断开时自动重连，并把网络错误说成管理员看得懂的话。
package outbound

import (
	"context"
	"crypto/tls"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"sync/atomic"
	"syscall"
	"time"
)

const (
	// idleFor 是空闲连接的保留时间。服务商通常在一分钟左右关掉空闲连接，先于它关掉，就不会用已经失效的连接发请求。
	idleFor = 20 * time.Second
	// connectWithin 是反复尝试建立连接的总时间，超过后不再重试。
	connectWithin = 30 * time.Second
	maxTries      = 3
)

// retryWait 是第一次重试前的等待时间，之后加倍。
var retryWait = 300 * time.Millisecond

// Transport 返回一份会自动重连的标准传输层，tune 用来修改设置，可以为 nil。
func Transport(tune func(*http.Transport)) http.RoundTripper {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.IdleConnTimeout = idleFor
	if tune != nil {
		tune(t)
	}
	return Retry(t)
}

// Retry 让 base 在没有连上对方时重新连接。连上之后才断开的，对方可能已经收到请求，不重发，避免重复收费或重复写入。
func Retry(base http.RoundTripper) http.RoundTripper { return &transport{base} }

// Client 是没有特别要求时用的客户端，自动重连，不限总时间，由调用方的 ctx 控制。
var Client = &http.Client{Transport: Transport(nil)}

// Do 发出请求，出错时返回 Plain 的说明，读取响应中途断开也一样。
func Do(c *http.Client, req *http.Request) (*http.Response, error) {
	resp, err := c.Do(req)
	if err != nil {
		return nil, Plain(err)
	}
	resp.Body = body{resp.Body}
	return resp, nil
}

type body struct{ io.ReadCloser }

func (b body) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	if err != nil && err != io.EOF {
		err = Plain(err)
	}
	return n, err
}

type transport struct{ base http.RoundTripper }

func (t *transport) CloseIdleConnections() {
	if c, ok := t.base.(interface{ CloseIdleConnections() }); ok {
		c.CloseIdleConnections()
	}
}

func (t *transport) RoundTrip(req *http.Request) (*http.Response, error) {
	begin := time.Now()
	for try := 1; ; try++ {
		var connected atomic.Bool
		trace := &httptrace.ClientTrace{GotConn: func(httptrace.GotConnInfo) { connected.Store(true) }}
		now := req.Clone(httptrace.WithClientTrace(req.Context(), trace))
		if try > 1 && req.GetBody != nil {
			body, err := req.GetBody()
			if err != nil {
				return nil, err
			}
			now.Body = body
		}
		resp, err := t.base.RoundTrip(now)
		if err == nil || req.Context().Err() != nil {
			return resp, err
		}
		if connected.Load() {
			return nil, err
		}
		again := Dropped(err) || timeout(err)
		err = unsentError{err}
		if !again || try == maxTries || time.Since(begin) > connectWithin || req.Body != nil && req.Body != http.NoBody && req.GetBody == nil {
			return nil, err
		}
		select {
		case <-req.Context().Done():
			return nil, err
		case <-time.After(retryWait << (try - 1)):
		}
	}
}

// unsentError 表示连接没有建立，请求没有发出去。
type unsentError struct{ error }

func (e unsentError) Unwrap() error { return e.error }

// Dropped 判断请求是不是因为连接断开而失败。对方可能已经处理过这次请求。
func Dropped(err error) bool {
	return errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, syscall.ECONNRESET) || errors.Is(err, syscall.EPIPE)
}

func timeout(err error) bool {
	e, ok := errors.AsType[net.Error](err)
	return ok && e.Timeout()
}

var (
	errUnsent      = errors.New("连接对方服务器时被断开，试了几次都没有连上，多半是网络或代理不稳定")
	errUnreachable = errors.New("一直连不上对方服务器，多半是网络不通")
	errProxy       = errors.New("连不上服务器设置的代理，请检查代理是不是在运行")
	errDropped     = errors.New("对方服务器没有答完就断开了连接")
	errSlow        = errors.New("对方服务器太久没有回应")
	errNoHost      = errors.New("找不到对方服务器，请检查地址和网络")
	errRefused     = errors.New("对方服务器拒绝了连接，请检查地址，或看看服务是不是没有启动")
	errCertificate = errors.New("对方服务器的证书有问题，不能安全连接")
)

// plainError 用 text 代替原来的说明，保留原来的错误供判断。
type plainError struct{ text, cause error }

func (e plainError) Error() string   { return e.text.Error() }
func (e plainError) Unwrap() []error { return []error{e.text, e.cause} }

// Plain 把网络错误换成看得懂的说明，并去掉请求地址，地址里可能带有密钥。主动取消和其他错误只去掉地址。
func Plain(err error) error {
	if err == nil {
		return nil
	}
	if _, ok := errors.AsType[plainError](err); ok {
		return err
	}
	if e, ok := errors.AsType[*url.Error](err); ok {
		err = e.Err
	}
	_, unsent := errors.AsType[unsentError](err)
	proxy, _ := errors.AsType[*net.OpError](err)
	_, dns := errors.AsType[*net.DNSError](err)
	_, certificate := errors.AsType[*tls.CertificateVerificationError](err)
	var text error
	switch {
	case errors.Is(err, context.Canceled):
		return err
	case proxy != nil && proxy.Op == "proxyconnect" && !Dropped(err):
		text = errProxy
	case dns:
		text = errNoHost
	case certificate:
		text = errCertificate
	case errors.Is(err, syscall.ECONNREFUSED):
		text = errRefused
	case unsent && Dropped(err):
		text = errUnsent
	case unsent && timeout(err), errors.Is(err, syscall.EHOSTUNREACH), errors.Is(err, syscall.ENETUNREACH):
		text = errUnreachable
	case Dropped(err):
		text = errDropped
	case timeout(err):
		text = errSlow
	default:
		return err
	}
	return plainError{text, err}
}
