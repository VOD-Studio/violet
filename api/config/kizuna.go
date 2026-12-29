package config

import (
	"context"
	"fmt"
	"net"
	"net/url"
	"regexp"

	"github.com/spf13/viper"
)

// KizunaConfig enables the chat adapter on a separate private listener.
type KizunaConfig struct {
	Domain       string
	Listen       string
	LocalURL     string
	Secret       string
	BotFunctions KizunaBotFunctionsConfig
}

type KizunaBotFunctionsConfig struct {
	Builtins          []string
	Approval          []string
	Delegation        []string
	Automation        []string
	RoomNotifications bool
}

func setKizunaBotFunctionsDefaults(v *viper.Viper) {
	v.SetDefault("kizuna_bot_builtins", []string{"member.kick", "member.mute", "member.invite", "message.redact"})
	v.SetDefault("kizuna_bot_approval", []string{"member.mute", "member.invite", "message.redact"})
	v.SetDefault("kizuna_bot_delegation", []string{"member.mute", "member.invite", "message.redact"})
	v.SetDefault("kizuna_bot_automation", []string{"member.mute", "member.invite"})
	v.SetDefault("kizuna_bot_room_notifications", true)
}

func loadKizunaBotFunctions(v *viper.Viper) KizunaBotFunctionsConfig {
	return KizunaBotFunctionsConfig{
		Builtins:          kizunaBotFunctionNames(v, "kizuna_bot_builtins"),
		Approval:          kizunaBotFunctionNames(v, "kizuna_bot_approval"),
		Delegation:        kizunaBotFunctionNames(v, "kizuna_bot_delegation"),
		Automation:        kizunaBotFunctionNames(v, "kizuna_bot_automation"),
		RoomNotifications: v.GetBool("kizuna_bot_room_notifications"),
	}
}

func kizunaBotFunctionNames(v *viper.Viper, key string) []string {
	names := getStringSlice(v, key)
	// Viper treats a blank environment variable as unset. Use [] to opt out.
	if len(names) == 1 && names[0] == "[]" {
		return nil
	}
	return names
}

func (c KizunaBotFunctionsConfig) validate() error {
	for _, list := range []struct {
		env   string
		names []string
	}{
		{"KIZUNA_BOT_BUILTINS", c.Builtins},
		{"KIZUNA_BOT_APPROVAL", c.Approval},
		{"KIZUNA_BOT_DELEGATION", c.Delegation},
	} {
		for _, name := range list.names {
			switch name {
			case "member.kick", "member.mute", "member.invite", "message.redact":
			default:
				return fmt.Errorf("%s 不支持功能 %q", list.env, name)
			}
		}
	}
	for _, name := range c.Automation {
		switch name {
		case "member.mute", "member.invite":
		default:
			return fmt.Errorf("KIZUNA_BOT_AUTOMATION 不支持功能 %q", name)
		}
	}
	return nil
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
	return c.BotFunctions.validate()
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
