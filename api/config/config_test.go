package config

import (
	"strings"
	"testing"
	"time"

	"github.com/spf13/viper"
)

// getStringSlice 必须兼容 env 的逗号分隔写法:
// viper AutomaticEnv 对 CORS_ALLOWED_ORIGINS=https://a.com,https://b.com
// 只会包装为单元素,不切分——这里契约是「单元素且含逗号 → 切分并去空白」。
func TestGetStringSlice(t *testing.T) {
	t.Run("yaml 原生列表原样返回", func(t *testing.T) {
		v := viper.New()
		v.Set("key", []string{"https://a.com", "https://b.com"})
		got := getStringSlice(v, "key")
		if len(got) != 2 || got[0] != "https://a.com" || got[1] != "https://b.com" {
			t.Fatalf("got %v", got)
		}
	})

	t.Run("env 逗号分隔切分并去空白", func(t *testing.T) {
		v := viper.New()
		v.Set("key", "https://a.com, https://b.com ,https://c.com")
		got := getStringSlice(v, "key")
		if len(got) != 3 || got[0] != "https://a.com" || got[1] != "https://b.com" || got[2] != "https://c.com" {
			t.Fatalf("got %v", got)
		}
	})

	t.Run("单值不含逗号不切分", func(t *testing.T) {
		v := viper.New()
		v.Set("key", "https://a.com/path?x=1")
		got := getStringSlice(v, "key")
		if len(got) != 1 || got[0] != "https://a.com/path?x=1" {
			t.Fatalf("got %v", got)
		}
	})
}

// maskValue 契约:敏感键(password/secret/cookies/token/api_key)脱敏;
// cookie.csrf_name 等非敏感键不得被「cookie」子串误伤(历史回归);
// 空值统一标注 (empty)。
func TestMaskValue(t *testing.T) {
	cases := []struct {
		key   string
		value any
		want  string
	}{
		{"database.password", "super@123", "***"},
		{"github_client_secret", "abc", "***"},
		{"bilibili_cookies", "SESSDATA=x", "***"},
		{"resend_api_key", "re_123", "***"},
		{"resource_signing_key", "cursor-signing-secret", "***"},
		{"bot_token_key", "violet-bot-token-key-0123456789", "***"},
		{"api_token_key", "violet-api-token-key-0123456789", "***"},
		{"music_credential_key", "private-music-cookie-key", "***"},
		{"cookie.csrf_name", "violet_csrf", "violet_csrf"},
		{"cookie.session_name", "violet_session", "violet_session"},
		{"cookie.secure", false, "false"},
		{"database.host", "localhost", "localhost"},
		{"redis.password", "", "(empty)"},
	}
	for _, c := range cases {
		if got := maskValue(c.key, c.value); got != c.want {
			t.Errorf("maskValue(%q, %v) = %q, want %q", c.key, c.value, got, c.want)
		}
	}
}

func TestValidateRequiresStrongResourceSigningKeyInProduction(t *testing.T) {
	cfg := validTestConfig()
	cfg.Environment = "production"
	cfg.Cookie.Secure = true
	cfg.CORSAllowedOrigins = []string{"https://example.com"}
	cfg.ResourceSigningKey = "short"
	if err := cfg.Validate(); err == nil {
		t.Fatal("生产环境短签名密钥应校验失败")
	}
	cfg.ResourceSigningKey = "0123456789abcdef0123456789abcdef"
	cfg.BotTokenKey = ""
	if err := cfg.Validate(); err == nil {
		t.Fatal("生产环境缺 bot 凭据密钥应校验失败")
	}
	cfg.BotTokenKey = "0123456789abcdef0123456789abcdef"
	if err := cfg.Validate(); err != nil {
		t.Fatalf("两把密钥都够长且 API_TOKEN_KEY 留空应通过校验: %v", err)
	}
	cfg.APITokenKey = "too-short"
	if err := cfg.Validate(); err == nil {
		t.Fatal("生产环境短 API_TOKEN_KEY 应校验失败")
	}
	cfg.APITokenKey = "   short-with-padding-spaces        "
	if err := cfg.Validate(); err == nil {
		t.Fatal("生产环境去除首尾空白后不足 32 字节的 API_TOKEN_KEY 应校验失败")
	}
	cfg.APITokenKey = "                                "
	if err := cfg.Validate(); err != nil {
		t.Fatalf("纯空白 API_TOKEN_KEY 视为未配置应通过校验: %v", err)
	}
	cfg.APITokenKey = "fedcba9876543210fedcba9876543210"
	if err := cfg.Validate(); err != nil {
		t.Fatalf("API_TOKEN_KEY 够长应通过校验: %v", err)
	}
}

func TestValidateRejectsNegativeBotMediaLimit(t *testing.T) {
	cfg := validTestConfig()
	cfg.BotMediaMaxBytes = -1
	if err := cfg.Validate(); err == nil {
		t.Fatal("负数 Bot 图片上限应校验失败")
	}
}

func TestValidateRejectsResumePDFCacheInsideUploadDir(t *testing.T) {
	cfg := validTestConfig()
	cfg.UploadDir = "uploads"
	cfg.ResumePDF.CacheDir = "uploads/resumes-pdf"
	if err := cfg.Validate(); err == nil {
		t.Fatal("PDF 缓存目录落在公开 upload_dir 下应校验失败")
	}

	cfg.ResumePDF.CacheDir = "cache/resumes-pdf"
	if err := cfg.Validate(); err != nil {
		t.Fatalf("独立私有 PDF 缓存目录应通过校验: %v", err)
	}
}

func validTestConfig() Config {
	return Config{
		Database: DatabaseConfig{
			Host: "localhost", Port: 5432, Name: "blog", User: "blog",
			Password: "password", SSLMode: "disable", MaxOpenConns: 5,
			MaxIdleConns: 1, ConnMaxLifetime: time.Minute,
		},
		Redis: RedisConfig{Host: "localhost", Port: 6379},
		// 开发环境不强制：缺它只是 bot token 不可回看，不阻断启动
		BotTokenKey: "0123456789abcdef0123456789abcdef",
		Cookie:      CookieConfig{SessionName: "session", CSRFName: "csrf", SameSite: "lax"},
		Session:     SessionConfig{IdleTTL: time.Hour},
		BackupDir:   "backups",
		CodeRunner: CodeRunnerConfig{
			MaxCPUCores: 2, MaxMemoryMB: 1024, MaxTimeoutSecs: 30,
			MaxConcurrent: 4, DockerSocketPath: "/var/run/docker.sock",
		},
	}
}

func TestRunnerDefaultSourcesDistinguishExplicitEqualValues(t *testing.T) {
	v := viper.New()
	v.SetDefault("code_runner.max_concurrent", 4)
	v.SetDefault("code_runner.allow_network", false)
	v.Set("code_runner.enabled", false)
	t.Setenv("CODE_RUNNER_ENABLED", "false")
	t.Setenv("CODE_RUNNER_MAX_CONCURRENT", "4")
	t.Setenv("CODE_RUNNER_ALLOW_NETWORK", "")
	sources := codeRunnerDefaultSources(v)
	if sources["max_concurrent"] != "deployment" || sources["allow_network"] != "application" {
		t.Fatalf("显式部署值与相同的应用默认值必须有不同来源: %v", sources)
	}
	if sources["enabled"] != "application" {
		t.Fatalf("后台启停默认不来自旧无效部署开关: %v", sources)
	}
}

func TestMaskValueHidesMofuBotSiteKey(t *testing.T) {
	const key = "site-key-0123456789"
	if masked := maskValue("mofubot_site_key", key); strings.Contains(masked, key) {
		t.Fatalf("站点密钥不能出现在启动日志中: %s", masked)
	}
}
