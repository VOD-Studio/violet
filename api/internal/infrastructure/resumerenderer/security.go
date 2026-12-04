package resumerenderer

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"

	"github.com/chromedp/chromedp"
)

// 渲染服务语义错误，供 HTTP 层映射到明确的状态码。
var (
	ErrQueueFull     = errors.New("renderer queue is full")
	ErrShuttingDown  = errors.New("renderer is shutting down")
	ErrTooManyPages  = errors.New("rendered resume exceeds max page limit")
	ErrInvalidInput  = errors.New("invalid render input")
	ErrPageCrashed   = errors.New("renderer target crashed")
	ErrRenderTimeout = errors.New("render timed out")
)

// PaperSpec 描述纸张物理尺寸（英寸）与打印前预布局视口（CSS 像素，96 DPI）。
type PaperSpec struct {
	// Name 规范化后的纸张名称（A4 / Letter）。
	Name string
	// Paper chromedp.PrintToPDF 使用的英寸宽高。
	Paper chromedp.PaperSize
	// ViewportWidth 打印预布局视口宽度（px）。
	ViewportWidth int64
	// ViewportHeight 打印预布局视口高度（px）。
	ViewportHeight int64
}

// NormalizePaperSize 将纸张参数规范化为受控纸张规格；空值默认 A4。
func NormalizePaperSize(raw string) (PaperSpec, error) {
	switch strings.TrimSpace(raw) {
	case "", "A4", "a4":
		return PaperSpec{
			Name:           "A4",
			Paper:          chromedp.PaperA4,
			ViewportWidth:  794,
			ViewportHeight: 1123,
		}, nil
	case "Letter", "letter":
		return PaperSpec{
			Name:           "Letter",
			Paper:          chromedp.PaperLetter,
			ViewportWidth:  816,
			ViewportHeight: 1056,
		}, nil
	default:
		return PaperSpec{}, fmt.Errorf("%w: unsupported paper_size %q", ErrInvalidInput, raw)
	}
}

// ResolveSafePrintURL 校验并拼接内网打印路由，杜绝协议走私、跨源跳转或路径穿越。
// 返回规范化后的完整打印 URL 与允许的源（scheme://host）。
func ResolveSafePrintURL(printBaseURL, rawPath string) (string, string, error) {
	base, err := url.Parse(strings.TrimSpace(printBaseURL))
	if err != nil {
		return "", "", fmt.Errorf("parse print base url: %w", err)
	}
	scheme := strings.ToLower(base.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", "", fmt.Errorf("print base url must use http or https, got %q", base.Scheme)
	}
	if base.Host == "" || base.User != nil {
		return "", "", fmt.Errorf("print base url must have a host without userinfo")
	}

	targetPath := strings.TrimSpace(rawPath)
	if targetPath == "" {
		targetPath = "/internal/resume-print"
	}
	if strings.Contains(targetPath, "\\") || strings.Contains(targetPath, "..") {
		return "", "", fmt.Errorf("print path must not contain traversal segments: %q", targetPath)
	}
	ref, err := url.Parse(targetPath)
	if err != nil {
		return "", "", fmt.Errorf("parse print path: %w", err)
	}
	if ref.IsAbs() || ref.Host != "" || ref.User != nil {
		return "", "", fmt.Errorf("print path must be relative: %q", targetPath)
	}

	cleaned := path.Clean("/" + strings.TrimLeft(ref.Path, "/"))
	if cleaned != "/internal/resume-print" && !strings.HasPrefix(cleaned, "/internal/resume-print/") {
		return "", "", fmt.Errorf("print path must stay under /internal/resume-print, got %q", cleaned)
	}

	allowedOrigin := scheme + "://" + strings.ToLower(base.Host)
	resolved := &url.URL{
		Scheme:   scheme,
		Host:     base.Host,
		Path:     cleaned,
		RawQuery: ref.RawQuery,
	}
	return resolved.String(), allowedOrigin, nil
}

// IsAllowedRenderRequest 判断页面渲染期发出的子请求是否允许放行。
//
// 安全不变量：仅放行同源前端站点（allowedOrigin）、内联 data:/blob: 资源与 about:blank；
// 任何外网域名、云元数据 IP、file://、ws://、ftp:// 或其他内网地址一律阻断。
func IsAllowedRenderRequest(rawURL, allowedOrigin string) bool {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return false
	}
	lower := strings.ToLower(trimmed)
	if lower == "about:blank" || strings.HasPrefix(lower, "data:") || strings.HasPrefix(lower, "blob:") {
		return true
	}

	parsed, err := url.Parse(trimmed)
	if err != nil {
		return false
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return false
	}
	if parsed.Host == "" || parsed.User != nil {
		return false
	}
	origin := scheme + "://" + strings.ToLower(parsed.Host)
	return origin == strings.ToLower(strings.TrimSpace(allowedOrigin))
}

// BuildPayloadInitScript 构造在文档脚本执行前注入的安全初始化脚本。
//
// 对 `</`、U+2028、U+2029 进行转义，确保任意简历文本内容都无法破坏 JS 语法边界。
func BuildPayloadInitScript(payloadJSON json.RawMessage) (string, error) {
	trimmed := bytes.TrimSpace(payloadJSON)
	if len(trimmed) == 0 || trimmed[0] != '{' || !json.Valid(trimmed) {
		return "", fmt.Errorf("%w: payload must be a valid JSON object", ErrInvalidInput)
	}
	var compacted bytes.Buffer
	if err := json.Compact(&compacted, trimmed); err != nil {
		return "", fmt.Errorf("%w: compact payload json: %v", ErrInvalidInput, err)
	}
	safe := compacted.String()
	safe = strings.ReplaceAll(safe, "</", `<\/`)
	safe = strings.ReplaceAll(safe, "\u2028", `\u2028`)
	safe = strings.ReplaceAll(safe, "\u2029", `\u2029`)

	return fmt.Sprintf(
		"window.__VIOLET_RESUME_PRINT_PAYLOAD__ = %s;\nwindow.__VIOLET_RESUME_PRINT_READY__ = false;\nwindow.__VIOLET_RESUME_PAGE_COUNT__ = 0;\n",
		safe,
	), nil
}

var (
	pdfPageLeafRe  = regexp.MustCompile(`/Type\s*/Page\b`)
	pdfPagesTreeRe = regexp.MustCompile(`/Type\s*/Pages\b[^>]*?/Count\s+(\d+)`)
	pdfCountThenRe = regexp.MustCompile(`/Count\s+(\d+)[^>]*?/Type\s*/Pages\b`)
)

// CountPDFPages 从 Chromium 生成的 PDF 二进制中解析真实页数，用于后端二次核验页数上限。
//
// 优先统计 `/Type /Page`（排除 `/Type /Pages`）叶子对象数；若 PDF 对象流压缩导致叶子不可见，
// 回退读取 `/Type /Pages` 中的最大 `/Count N`。解析不到时返回 0。
func CountPDFPages(pdf []byte) int {
	if len(pdf) < 5 || !bytes.Equal(pdf[:5], []byte("%PDF-")) {
		return 0
	}
	// `/Type /Page\b` 在 Go regexp 中不会匹配 `/Type /Pages`（s 是单词字符）。
	if leafMatches := pdfPageLeafRe.FindAllIndex(pdf, -1); len(leafMatches) > 0 {
		return len(leafMatches)
	}

	maxCount := 0
	for _, re := range []*regexp.Regexp{pdfPagesTreeRe, pdfCountThenRe} {
		for _, m := range re.FindAllSubmatch(pdf, -1) {
			if len(m) < 2 {
				continue
			}
			if n, err := strconv.Atoi(string(m[1])); err == nil && n > maxCount {
				maxCount = n
			}
		}
	}
	return maxCount
}
