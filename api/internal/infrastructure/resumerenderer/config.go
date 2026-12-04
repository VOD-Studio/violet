// Package resumerenderer 实现基于 Go + chromedp 的内网无头 Chromium PDF 渲染服务核心。
//
// 本包由独立二进制 `cmd/resume-renderer` 消费，不进入主站 `cmd/server` 的依赖图，
// 保证主站二进制体积与运行边界与 Chromium 彻底隔离。
package resumerenderer

import (
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	// MaxResumePages 单份简历 PDF 允许的最大页数上限。
	MaxResumePages = 10
	// MaxRequestBodyBytes /internal/render 单次请求体大小硬上限（4MiB）。
	// 覆盖 512KiB 简历文档 JSON + 最大 2MiB 头像 base64 内联（约 2.67MiB）及信封开销。
	MaxRequestBodyBytes = 4 << 20
	// DefaultRendererVersion 默认渲染器版本（参与后端内容寻址缓存键计算）。
	DefaultRendererVersion = "1.0.0"
)

// Config 控制无头 Chromium 渲染服务的并发、超时、内存回收与安全边界。
type Config struct {
	// Port HTTP 监听端口。
	Port int
	// PrintBaseURL 前端打印路由所属内网站点根地址，如 http://web:3000。
	PrintBaseURL string
	// PrintPath 打印路由固定路径，默认为 /internal/resume-print。
	PrintPath string
	// AuthToken 可选 Bearer 鉴权令牌；非空时 /internal/render 强制校验。
	AuthToken string
	// ChromeBin 可选 Chromium 可执行文件路径；为空时由 chromedp 自动探测。
	ChromeBin string
	// NoSandbox 是否向 Chromium 传入 --no-sandbox（非特权容器内默认开启）。
	NoSandbox bool
	// MaxConcurrent 同时渲染的标签页并发上限。
	MaxConcurrent int
	// MaxQueue 并发槽位满时允许排队的最大请求数；超出直接返回 503。
	MaxQueue int
	// MaxJobsPerBrowser 单个常驻 Chromium 实例完成多少次渲染后触发平滑滚动重启。
	MaxJobsPerBrowser int64
	// MaxBrowserRssMB 渲染器与 Chromium 整棵进程树 RSS 超过该阈值（MB）后触发平滑重启。
	MaxBrowserRssMB int
	// DefaultRenderTimeout 单次渲染默认超时。
	DefaultRenderTimeout time.Duration
	// MaxRenderTimeout 单次渲染允许客户端指定的最大超时上限。
	MaxRenderTimeout time.Duration
	// RendererVersion 返回给调用方与健康检查的渲染器版本标识。
	RendererVersion string
}

// DefaultConfig 返回带生产安全默认值的配置。
func DefaultConfig() Config {
	return Config{
		Port:                 3100,
		PrintBaseURL:         "http://web:3000",
		PrintPath:            "/internal/resume-print",
		NoSandbox:            true,
		MaxConcurrent:        2,
		MaxQueue:             10,
		MaxJobsPerBrowser:    100,
		MaxBrowserRssMB:      800,
		DefaultRenderTimeout: 15 * time.Second,
		MaxRenderTimeout:     30 * time.Second,
		RendererVersion:      DefaultRendererVersion,
	}
}

// LoadConfigFromEnv 从环境变量加载配置并对缺失项填充默认值。
func LoadConfigFromEnv() (Config, error) {
	cfg := DefaultConfig()

	cfg.Port = envInt("PORT", cfg.Port)
	if v := strings.TrimSpace(os.Getenv("PRINT_BASE_URL")); v != "" {
		cfg.PrintBaseURL = v
	}
	if v := strings.TrimSpace(os.Getenv("PRINT_PATH")); v != "" {
		cfg.PrintPath = v
	}
	cfg.AuthToken = strings.TrimSpace(os.Getenv("RENDERER_AUTH_TOKEN"))
	cfg.ChromeBin = strings.TrimSpace(os.Getenv("CHROME_BIN"))
	cfg.NoSandbox = envBool("CHROME_NO_SANDBOX", cfg.NoSandbox)
	cfg.MaxConcurrent = envInt("MAX_CONCURRENT", cfg.MaxConcurrent)
	cfg.MaxQueue = envInt("MAX_QUEUE", cfg.MaxQueue)
	cfg.MaxJobsPerBrowser = int64(envInt("MAX_JOBS_PER_BROWSER", int(cfg.MaxJobsPerBrowser)))
	cfg.MaxBrowserRssMB = envInt("MAX_BROWSER_RSS_MB", cfg.MaxBrowserRssMB)
	if ms := envInt("RENDER_TIMEOUT_MS", int(cfg.DefaultRenderTimeout.Milliseconds())); ms > 0 {
		cfg.DefaultRenderTimeout = time.Duration(ms) * time.Millisecond
	}
	if ms := envInt("MAX_RENDER_TIMEOUT_MS", int(cfg.MaxRenderTimeout.Milliseconds())); ms > 0 {
		cfg.MaxRenderTimeout = time.Duration(ms) * time.Millisecond
	}
	if v := strings.TrimSpace(os.Getenv("RENDERER_VERSION")); v != "" {
		cfg.RendererVersion = v
	}

	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

// Validate 校验配置不变量并修正安全边界。
func (c *Config) Validate() error {
	if c.Port <= 0 || c.Port > 65535 {
		return fmt.Errorf("invalid PORT: %d", c.Port)
	}
	if c.PrintPath == "" {
		c.PrintPath = "/internal/resume-print"
	}
	if _, _, err := ResolveSafePrintURL(c.PrintBaseURL, c.PrintPath); err != nil {
		return fmt.Errorf("invalid PRINT_BASE_URL/PRINT_PATH: %w", err)
	}
	if c.MaxConcurrent <= 0 {
		return fmt.Errorf("MAX_CONCURRENT must be positive, got %d", c.MaxConcurrent)
	}
	if c.MaxQueue < 0 {
		return fmt.Errorf("MAX_QUEUE must be non-negative, got %d", c.MaxQueue)
	}
	if c.MaxJobsPerBrowser <= 0 {
		c.MaxJobsPerBrowser = 100
	}
	if c.MaxBrowserRssMB <= 0 {
		c.MaxBrowserRssMB = 800
	}
	if c.DefaultRenderTimeout <= 0 {
		c.DefaultRenderTimeout = 15 * time.Second
	}
	if c.MaxRenderTimeout < c.DefaultRenderTimeout {
		c.MaxRenderTimeout = c.DefaultRenderTimeout
	}
	if strings.TrimSpace(c.RendererVersion) == "" {
		c.RendererVersion = DefaultRendererVersion
	}
	return nil
}

// AllowedOrigin 返回 PrintBaseURL 规范化后的源（scheme://host）。
func (c Config) AllowedOrigin() (string, error) {
	u, err := url.Parse(strings.TrimSpace(c.PrintBaseURL))
	if err != nil {
		return "", err
	}
	return strings.ToLower(u.Scheme) + "://" + strings.ToLower(u.Host), nil
}

func envInt(key string, fallback int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	n, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	return n
}

func envBool(key string, fallback bool) bool {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	b, err := strconv.ParseBool(raw)
	if err != nil {
		return fallback
	}
	return b
}
