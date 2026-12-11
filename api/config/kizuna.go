package config

import (
	"context"
	"fmt"
	"net"
	"net/url"
	"regexp"
)

// KizunaConfig enables the chat adapter on a separate private listener.
type KizunaConfig struct {
	Domain   string
	Listen   string
	LocalURL string
	Secret   string
}

func (c KizunaConfig) Enabled() bool {
	return c.Domain != "" || c.Listen != "" || c.LocalURL != "" || c.Secret != ""
}

var federationDomain = regexp.MustCompile(`^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$`)

func (c KizunaConfig) validate() error {
	if !c.Enabled() {
		return nil
	}
	if !federationDomain.MatchString(c.Domain) || len(c.Secret) < 32 {
		return fmt.Errorf("KIZUNA_DOMAIN 需要小写域名，KIZUNA_ADAPTER_SECRET 至少需要 32 字节")
	}
	host, port, err := net.SplitHostPort(c.Listen)
	if err != nil || host == "" || port == "" {
		return fmt.Errorf("KIZUNA_ADAPTER_LISTEN 需要私有监听地址及端口")
	}
	u, err := url.Parse(c.LocalURL)
	if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return fmt.Errorf("KIZUNA_LOCAL_URL 需要边车 Local API 的 HTTP(S) 源地址")
	}
	return nil
}

// ListenerAddress resolves service aliases once and binds a literal private address.
func (c KizunaConfig) ListenerAddress(ctx context.Context) (string, error) {
	host, port, err := net.SplitHostPort(c.Listen)
	if err != nil {
		return "", err
	}
	addresses, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		return "", err
	}
	for _, addr := range addresses {
		if addr.IP.IsLoopback() || addr.IP.IsPrivate() {
			return net.JoinHostPort(addr.String(), port), nil
		}
	}
	return "", fmt.Errorf("KIZUNA_ADAPTER_LISTEN 未解析到回环或私有 IP")
}
