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
	// staleWithin 是从复用的连接发出请求到发现它早已断开的最长时间，超过这个时间对方可能已经在处理。
	staleWithin = 3 * time.Second
	// connectWithin 是反复尝试建立连接的总时间，超过后不再重试。
	connectWithin = 30 * time.Second
	maxTries      = 3
)

// retryWait 是第一次重试前的等待时间，之后加倍。
var retryWait = 300 * time.Millisecond

// Transport 返回一份会自动重连的标准传输层，tune 用来修改设置，可以为 nil。
func Transport(tune func(*http.Transport)) http.RoundTripper {
	t := http.DefaultTransport.(*http.Transport).Clone()
	if tune != nil {
		tune(t)
	}
	return Retry(t)
}

// Retry 让 base 在请求没有送达对方时重发。请求可能已经送达时不重发，避免重复收费或重复写入。
func Retry(base http.RoundTripper) http.RoundTripper { return &transport{base} }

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
		var connected, reused atomic.Bool
		var sent atomic.Int64
		trace := &httptrace.ClientTrace{GotConn: func(info httptrace.GotConnInfo) {
			reused.Store(info.Reused)
			sent.Store(time.Now().UnixNano())
			connected.Store(true)
		}}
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
		unsent := !connected.Load() && (Dropped(err) || timeout(err))
		stale := connected.Load() && reused.Load() && Dropped(err) && time.Since(time.Unix(0, sent.Load())) < staleWithin
		if !connected.Load() {
			err = unsentError{err}
		}
		if !unsent && !stale || try == maxTries || time.Since(begin) > connectWithin || req.Body != nil && req.Body != http.NoBody && req.GetBody == nil {
			return nil, err
		}
		if stale {
			// 其他空闲连接多半也断了。
			t.CloseIdleConnections()
			continue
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
	errUnsent      = errors.New("连接对方服务器时被断开，试了几次都没有连上，多半是网络不稳定")
	errUnreachable = errors.New("一直连不上对方服务器，多半是网络不通")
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
	_, dns := errors.AsType[*net.DNSError](err)
	_, certificate := errors.AsType[*tls.CertificateVerificationError](err)
	var text error
	switch {
	case errors.Is(err, context.Canceled):
		return err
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
