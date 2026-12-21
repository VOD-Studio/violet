package linkpreview

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (fn roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return fn(req)
}

func okHTMLResponse(req *http.Request) *http.Response {
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": []string{"text/html; charset=utf-8"}},
		Body:       io.NopCloser(strings.NewReader("<html><head><title>ok</title></head></html>")),
		Request:    req,
	}
}

func TestProxyAwareSafeTransport_RoutesPublicHostViaProxyAndDirectOnNoProxy(t *testing.T) {
	proxyAddr, err := url.Parse("http://proxy.internal:20172")
	if err != nil {
		t.Fatalf("parse proxy: %v", err)
	}
	var directCalls, proxyCalls int
	rt := newProxyAwareTransport(
		roundTripFunc(func(req *http.Request) (*http.Response, error) {
			directCalls++
			return okHTMLResponse(req), nil
		}),
		roundTripFunc(func(req *http.Request) (*http.Response, error) {
			proxyCalls++
			return okHTMLResponse(req), nil
		}),
		func(req *http.Request) (*url.URL, error) {
			if req.URL.Hostname() == "github.com" {
				return proxyAddr, nil
			}
			return nil, nil
		},
		func(_ context.Context, _ string) error {
			return nil
		},
	)

	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, "https://github.com/VOD-Studio/kizuna/releases", nil)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	res, err := rt.RoundTrip(req)
	if err != nil {
		t.Fatalf("proxied RoundTrip failed: %v", err)
	}
	_ = res.Body.Close()
	if proxyCalls != 1 || directCalls != 0 {
		t.Fatalf("want proxyCalls=1 directCalls=0, got proxy=%d direct=%d", proxyCalls, directCalls)
	}

	reqDirect, err := http.NewRequestWithContext(context.Background(), http.MethodGet, "https://example.com/post", nil)
	if err != nil {
		t.Fatalf("new direct request: %v", err)
	}
	resDirect, err := rt.RoundTrip(reqDirect)
	if err != nil {
		t.Fatalf("direct RoundTrip failed: %v", err)
	}
	_ = resDirect.Body.Close()
	if proxyCalls != 1 || directCalls != 1 {
		t.Fatalf("want proxyCalls=1 directCalls=1, got proxy=%d direct=%d", proxyCalls, directCalls)
	}
}

func TestProxyAwareSafeTransport_BlocksPrivateAndInternalTargetsEvenWithProxy(t *testing.T) {
	proxyAddr, _ := url.Parse("http://proxy.internal:20172")
	var proxyCalls int
	rt := newProxyAwareTransport(
		roundTripFunc(func(_ *http.Request) (*http.Response, error) {
			return nil, errors.New("direct should not be called")
		}),
		roundTripFunc(func(_ *http.Request) (*http.Response, error) {
			proxyCalls++
			return nil, errors.New("proxy should not be called for blocked target")
		}),
		func(_ *http.Request) (*url.URL, error) {
			return proxyAddr, nil
		},
		func(_ context.Context, host string) error {
			if host == "rebind.example.com" {
				return errors.New("host resolved to private IP")
			}
			return nil
		},
	)

	blocked := []string{
		"http://127.0.0.1:8080/secret",
		"http://169.254.169.254/latest/meta-data",
		"http://[::1]/admin",
		"http://localhost/metrics",
		"http://postgres:5432/",
		"http://host.containers.internal:20172/",
		"http://service.local/",
		"https://rebind.example.com/",
	}
	for _, raw := range blocked {
		req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, raw, nil)
		if err != nil {
			t.Fatalf("new request %s: %v", raw, err)
		}
		if _, err := rt.RoundTrip(req); err == nil {
			t.Errorf("%s 应在走代理前被 SSRF 拦截", raw)
		}
	}
	if proxyCalls != 0 {
		t.Fatalf("blocked requests must never reach proxy, got proxyCalls=%d", proxyCalls)
	}
}

func TestProxyAwareSafeTransport_FallsBackToDirectWhenProxyUnavailable(t *testing.T) {
	proxyAddr, _ := url.Parse("http://proxy.internal:20172")
	var proxyCalls, directCalls int
	rt := newProxyAwareTransport(
		roundTripFunc(func(req *http.Request) (*http.Response, error) {
			directCalls++
			return okHTMLResponse(req), nil
		}),
		roundTripFunc(func(_ *http.Request) (*http.Response, error) {
			proxyCalls++
			return nil, errors.New("proxyconnect tcp: connection refused")
		}),
		func(_ *http.Request) (*url.URL, error) {
			return proxyAddr, nil
		},
		func(_ context.Context, _ string) error {
			return nil
		},
	)

	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, "https://lxq.info/chat?groupId=5", nil)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	res, err := rt.RoundTrip(req)
	if err != nil {
		t.Fatalf("expected direct fallback to succeed, got err=%v", err)
	}
	_ = res.Body.Close()
	if proxyCalls != 1 || directCalls != 1 {
		t.Fatalf("want proxyCalls=1 directCalls=1, got proxy=%d direct=%d", proxyCalls, directCalls)
	}
}
