package linkpreview

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strings"

	"violet-api/internal/infrastructure/ssrf"
)

type proxyAwareSafeTransport struct {
	direct  http.RoundTripper
	proxied http.RoundTripper
	proxy   func(*http.Request) (*url.URL, error)
	check   func(ctx context.Context, host string) error
}

// newSafeTransport 构造兼顾环境代理与 SSRF 防护的传输层：
//   - 未命中代理（或命中 NO_PROXY）时走 ssrf.NewSafeTransport() 直连；
//   - 命中 HTTP(S)_PROXY 时先拦截私网 IP、内网主机名与 DNS 私网解析，再经部署代理出站。
func newSafeTransport() http.RoundTripper {
	proxied := http.DefaultTransport.(*http.Transport).Clone()
	proxied.Proxy = http.ProxyFromEnvironment
	return newProxyAwareTransport(
		ssrf.NewSafeTransport(),
		proxied,
		http.ProxyFromEnvironment,
		func(ctx context.Context, host string) error {
			return ssrf.CheckHost(ctx, host, nil)
		},
	)
}

func newProxyAwareTransport(
	direct http.RoundTripper,
	proxied http.RoundTripper,
	proxy func(*http.Request) (*url.URL, error),
	check func(ctx context.Context, host string) error,
) http.RoundTripper {
	return &proxyAwareSafeTransport{
		direct:  direct,
		proxied: proxied,
		proxy:   proxy,
		check:   check,
	}
}

func (t *proxyAwareSafeTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if _, err := validateTarget(req.URL.String()); err != nil {
		return nil, err
	}
	if t.proxy != nil {
		proxyURL, err := t.proxy(req)
		if err != nil {
			return nil, err
		}
		if proxyURL != nil {
			if err := checkProxyTargetHost(req.Context(), req.URL.Hostname(), t.check); err != nil {
				return nil, err
			}
			res, err := t.proxied.RoundTrip(req)
			if err == nil {
				return res, nil
			}
			// 代理不可达（如宿主机代理短暂重启/宕机）且请求尚未取消时，回退至 SSRF 安全直连，
			// 避免国内或可直达站点被全局代理故障一并打挂。
			if req.Context().Err() != nil || (req.Body != nil && req.GetBody == nil) {
				return nil, err
			}
			directRes, directErr := t.direct.RoundTrip(req)
			if directErr == nil {
				return directRes, nil
			}
			return nil, err
		}
	}
	return t.direct.RoundTrip(req)
}

func checkProxyTargetHost(
	ctx context.Context,
	host string,
	check func(ctx context.Context, host string) error,
) error {
	normalized := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(host), "."))
	if normalized == "" {
		return errors.New("empty host")
	}
	if ip := net.ParseIP(normalized); ip != nil {
		if ssrf.IsPrivateIP(ip) {
			return errors.New("private IP is not allowed")
		}
		return nil
	}
	if !strings.Contains(normalized, ".") ||
		normalized == "localhost" ||
		strings.HasSuffix(normalized, ".localhost") ||
		strings.HasSuffix(normalized, ".local") ||
		strings.HasSuffix(normalized, ".internal") ||
		strings.HasSuffix(normalized, ".lan") ||
		strings.HasSuffix(normalized, ".home.arpa") {
		return errors.New("internal host is not allowed")
	}
	if check != nil {
		return check(ctx, normalized)
	}
	return nil
}
