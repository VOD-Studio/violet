// Package resumepdf 实现简历 PDF 导出的基础设施适配器：
// 无头渲染服务客户端、本地磁盘缓存存储与本站头像 data URI 内联器。
package resumepdf

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	domainresume "violet-api/internal/domain/resume"
)

const (
	// maxPDFResponseBytes 单个导出 PDF 响应硬上限（20MB），防止异常输出打爆内存。
	maxPDFResponseBytes = 20 << 20
	defaultTimeoutSecs  = 15
	defaultVersion      = "1.0.0"
)

// Client 调用独立内网 Go 渲染服务（api/cmd/resume-renderer）HTTP 接口的适配器。
type Client struct {
	baseURL         string
	authToken       string
	timeout         time.Duration
	rendererVersion string
	httpClient      *http.Client
}

// NewClient 构造简历 PDF 渲染器客户端。baseURL 为空时视为未配置。
func NewClient(baseURL, authToken string, timeoutSecs int, rendererVersion string) *Client {
	if timeoutSecs <= 0 {
		timeoutSecs = defaultTimeoutSecs
	}
	ver := strings.TrimSpace(rendererVersion)
	if ver == "" {
		ver = defaultVersion
	}
	timeout := time.Duration(timeoutSecs) * time.Second
	return &Client{
		baseURL:         strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		authToken:       strings.TrimSpace(authToken),
		timeout:         timeout,
		rendererVersion: ver,
		httpClient: &http.Client{
			Timeout: timeout + 3*time.Second,
		},
	}
}

func (c *Client) IsConfigured() bool {
	return c.baseURL != ""
}

func (c *Client) RendererVersion() string {
	return c.rendererVersion
}

type renderRequest struct {
	Payload   domainresume.PDFRenderPayload `json:"payload"`
	PaperSize string                        `json:"paper_size"`
	TimeoutMS int64                         `json:"timeout_ms"`
}

func (c *Client) Render(ctx context.Context, payload domainresume.PDFRenderPayload) (domainresume.PDFRenderResult, error) {
	if !c.IsConfigured() {
		return domainresume.PDFRenderResult{}, domainresume.ErrPDFRendererUnavailable
	}
	paperSize := payload.ThemeConfig.PaperSize
	if paperSize != "Letter" {
		paperSize = "A4"
	}
	reqBody, err := json.Marshal(renderRequest{
		Payload:   payload,
		PaperSize: paperSize,
		TimeoutMS: c.timeout.Milliseconds(),
	})
	if err != nil {
		return domainresume.PDFRenderResult{}, domainresume.ErrPDFRenderFailed.WithErr(err)
	}

	reqCtx, cancel := context.WithTimeout(ctx, c.timeout+2*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, c.baseURL+"/internal/render", bytes.NewReader(reqBody))
	if err != nil {
		return domainresume.PDFRenderResult{}, domainresume.ErrPDFRenderFailed.WithErr(err)
	}
	req.Header.Set("Content-Type", "application/json")
	if c.authToken != "" {
		req.Header.Set("Authorization", "Bearer "+c.authToken)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return domainresume.PDFRenderResult{}, domainresume.ErrPDFRendererUnavailable.WithErr(err)
	}
	defer resp.Body.Close()

	switch resp.StatusCode {
	case http.StatusOK:
		// 继续读取 PDF
	case http.StatusServiceUnavailable:
		return domainresume.PDFRenderResult{}, domainresume.ErrPDFRendererBusy
	case http.StatusUnprocessableEntity:
		return domainresume.PDFRenderResult{}, domainresume.ErrPDFTooManyPages
	default:
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return domainresume.PDFRenderResult{}, domainresume.ErrPDFRenderFailed.WithErr(
			fmt.Errorf("renderer status %d: %s", resp.StatusCode, strings.TrimSpace(string(msg))),
		)
	}

	data, err := io.ReadAll(io.LimitReader(resp.Body, maxPDFResponseBytes+1))
	if err != nil {
		return domainresume.PDFRenderResult{}, domainresume.ErrPDFRenderFailed.WithErr(err)
	}
	if len(data) > maxPDFResponseBytes {
		return domainresume.PDFRenderResult{}, domainresume.ErrPDFRenderFailed.WithMessage("导出的 PDF 体积超过 20MB 上限")
	}
	if len(data) < 5 || !bytes.Equal(data[:5], []byte("%PDF-")) {
		return domainresume.PDFRenderResult{}, domainresume.ErrPDFRenderFailed.WithMessage("渲染服务返回的不是有效的 PDF 文件")
	}

	pageCount, _ := strconv.Atoi(strings.TrimSpace(resp.Header.Get("X-Resume-Page-Count")))
	if pageCount <= 0 {
		pageCount = 1
	}
	if pageCount > domainresume.MaxPDFPages {
		return domainresume.PDFRenderResult{}, domainresume.ErrPDFTooManyPages
	}
	ver := strings.TrimSpace(resp.Header.Get("X-Renderer-Version"))
	if ver == "" {
		ver = c.rendererVersion
	}

	return domainresume.PDFRenderResult{
		Data:            data,
		PageCount:       pageCount,
		RendererVersion: ver,
	}, nil
}

type rendererHealthPayload struct {
	OK                bool   `json:"ok"`
	BrowserConnected  bool   `json:"browser_connected"`
	ChromiumVersion   string `json:"chromium_version"`
	ActiveJobs        int    `json:"active_jobs"`
	QueuedJobs        int    `json:"queued_jobs"`
	MaxConcurrent     int    `json:"max_concurrent"`
	MaxQueue          int    `json:"max_queue"`
	TotalRendered     int64  `json:"total_rendered"`
	TotalFailed       int64  `json:"total_failed"`
	BrowserRestarts   int64  `json:"browser_restarts"`
	RssMB             int    `json:"rss_mb"`
	MaxBrowserRssMB   int    `json:"max_browser_rss_mb"`
	MaxJobsPerBrowser int64  `json:"max_jobs_per_browser"`
	RendererVersion   string `json:"renderer_version"`
}

func (c *Client) Health(ctx context.Context) domainresume.RendererHealth {
	if !c.IsConfigured() {
		return domainresume.RendererHealth{
			Configured:      false,
			Healthy:         false,
			RendererVersion: c.rendererVersion,
			Message:         "未配置 RESUME_PDF_RENDERER_URL，当前仅提供浏览器打印",
		}
	}

	reqCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, c.baseURL+"/health", nil)
	if err != nil {
		return domainresume.RendererHealth{
			Configured:      true,
			Healthy:         false,
			RendererVersion: c.rendererVersion,
			Message:         "渲染服务地址无效",
		}
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return domainresume.RendererHealth{
			Configured:      true,
			Healthy:         false,
			RendererVersion: c.rendererVersion,
			Message:         "渲染服务不可达，请检查容器运行状态",
		}
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return domainresume.RendererHealth{
			Configured:      true,
			Healthy:         false,
			RendererVersion: c.rendererVersion,
			Message:         fmt.Sprintf("渲染服务返回异常状态码 %d", resp.StatusCode),
		}
	}

	var body rendererHealthPayload
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8192)).Decode(&body); err != nil {
		return domainresume.RendererHealth{
			Configured:      true,
			Healthy:         false,
			RendererVersion: c.rendererVersion,
			Message:         "渲染服务健康响应格式异常",
		}
	}

	return domainresume.RendererHealth{
		Configured:        true,
		Healthy:           body.OK,
		BrowserConnected:  body.BrowserConnected,
		ChromiumVersion:   body.ChromiumVersion,
		ActiveJobs:        body.ActiveJobs,
		QueuedJobs:        body.QueuedJobs,
		MaxConcurrent:     body.MaxConcurrent,
		MaxQueue:          body.MaxQueue,
		TotalRendered:     body.TotalRendered,
		TotalFailed:       body.TotalFailed,
		BrowserRestarts:   body.BrowserRestarts,
		RssMB:             body.RssMB,
		MaxBrowserRssMB:   body.MaxBrowserRssMB,
		MaxJobsPerBrowser: body.MaxJobsPerBrowser,
		RendererVersion:   body.RendererVersion,
	}
}

// Restart 请求内网渲染服务排空在途任务并平滑重启常驻 Chromium 实例。
func (c *Client) Restart(ctx context.Context) error {
	if !c.IsConfigured() {
		return domainresume.ErrPDFRendererUnavailable
	}
	reqCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, c.baseURL+"/internal/restart", nil)
	if err != nil {
		return domainresume.ErrPDFRenderFailed.WithErr(err)
	}
	if c.authToken != "" {
		req.Header.Set("Authorization", "Bearer "+c.authToken)
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return domainresume.ErrPDFRendererUnavailable.WithErr(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return domainresume.ErrPDFRenderFailed.WithMessage(fmt.Sprintf("重启渲染器返回状态码 %d", resp.StatusCode))
	}
	return nil
}
