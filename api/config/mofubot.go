package config

import (
	"fmt"
	"net/url"
	"strings"
)

// MofuBotConfig 站内智能助手的连接配置。URL 为空时不启用。
type MofuBotConfig struct {
	// URL API 容器访问 MofuBot 的内部地址，如 http://mofubot:8787。
	URL string
	// SiteKey 本站在 MofuBot 登记的站点密钥，至少 32 字节。
	SiteKey string
	// AdminToken MofuBot 的后台凭据，留空时管理员需要自行登录它的后台。
	AdminToken string
	// PublicURL 浏览器访问 MofuBot 的地址，可以是同源路径。
	PublicURL string
	// Username 在聊天室和推文中发言的自动账号，不存在时自动创建。
	Username string
}

func (c MofuBotConfig) Enabled() bool { return c.URL != "" }

func (c MofuBotConfig) validate(signingKey string) error {
	if !c.Enabled() {
		return nil
	}
	if u, err := url.Parse(c.URL); err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") {
		return fmt.Errorf("MOFUBOT_URL 需要 HTTP(S) 地址")
	}
	if len(c.SiteKey) < 32 {
		return fmt.Errorf("MOFUBOT_SITE_KEY 至少需要 32 字节")
	}
	if c.PublicURL == "" || (!strings.HasPrefix(c.PublicURL, "/") && !strings.HasPrefix(c.PublicURL, "http")) {
		return fmt.Errorf("MOFUBOT_PUBLIC_URL 需要同源路径或 HTTP(S) 地址")
	}
	if len(signingKey) < 32 {
		return fmt.Errorf("启用 MofuBot 需要至少 32 字节的 RESOURCE_SIGNING_KEY")
	}
	return nil
}
