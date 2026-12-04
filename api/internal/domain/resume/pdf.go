package resume

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"strings"
	"time"

	"violet-api/internal/domain/shared"
)

// PDFExportStatus 简历 PDF 缓存记录状态受控枚举。
type PDFExportStatus string

const (
	PDFStatusPending   PDFExportStatus = "pending"
	PDFStatusRendering PDFExportStatus = "rendering"
	PDFStatusReady     PDFExportStatus = "ready"
	PDFStatusFailed    PDFExportStatus = "failed"
)

const (
	// MaxPDFPages 单份简历导出 PDF 允许的最大页数上限。
	MaxPDFPages = 10
	// DefaultDraftPDFCacheTTL 本人工作稿导出缓存有效期（短时缓存防高频重复渲染）。
	DefaultDraftPDFCacheTTL = 24 * time.Hour
	// DefaultPublishedPDFCacheTTL 发布版 PDF 缓存默认有效期。
	DefaultPublishedPDFCacheTTL = 30 * 24 * time.Hour
)

// PDF 导出相关领域错误。
var (
	ErrPDFNotAllowed           = shared.Forbidden("该公开简历未开启 PDF 下载权限")
	ErrPDFRendererUnavailable  = shared.NewError("PDF_RENDERER_UNAVAILABLE", "服务端 PDF 渲染服务未配置或暂不可用，可使用浏览器打印")
	ErrPDFRendererBusy         = shared.NewError("PDF_RENDERER_BUSY", "PDF 渲染服务繁忙，请稍后重试")
	ErrPDFRateLimited          = shared.NewError("RATE_LIMITED", "PDF 导出过于频繁，请稍后再试")
	ErrPDFTooManyPages         = shared.Validation("简历页数超过 10 页上限，请精简内容后再导出")
	ErrPDFRenderFailed         = shared.NewError("PDF_RENDER_FAILED", "PDF 渲染失败，请稍后重试")
)

// PDFExport 简历 PDF 渲染缓存实体。
type PDFExport struct {
	// ID 缓存记录唯一标识。
	ID shared.ID
	// ResumeID 所属简历 ID。
	ResumeID shared.ID
	// CacheKey 内容寻址哈希键（文档+模板+主题+水印+渲染器版本）。
	CacheKey string
	// Status 当前导出状态。
	Status PDFExportStatus
	// StorageKey 持久化存储相对路径。
	StorageKey string
	// FileSize PDF 文件字节大小。
	FileSize int64
	// PageCount 生成的 PDF 页数。
	PageCount int
	// ErrorMessage 失败时的诊断说明。
	ErrorMessage string
	// ExpiresAt 缓存过期时间，超期后由后台任务清理。
	ExpiresAt time.Time
	// CreatedAt 创建时间。
	CreatedAt time.Time
	// UpdatedAt 更新时间。
	UpdatedAt time.Time
}

// PDFRenderPayload 传给独立无头渲染器的完整打印载荷（已脱敏、头像已内联为 data URI）。
type PDFRenderPayload struct {
	// Document 已完成服务端脱敏且头像已内联的简历文档。
	Document Document `json:"document"`
	// TemplateID 七套内置模板标识之一。
	TemplateID string `json:"template_id"`
	// ThemeConfig 排版主题与页边距配置。
	ThemeConfig ThemeConfig `json:"theme_config"`
	// Locale 语言代码（zh-CN / en-US）。
	Locale string `json:"locale"`
	// Watermark 可选页脚水印。
	Watermark string `json:"watermark,omitempty"`
}

// PDFRenderResult 无头渲染器返回的单次 PDF 渲染产物。
type PDFRenderResult struct {
	// Data PDF 原始二进制内容。
	Data []byte
	// PageCount PDF 实际页数。
	PageCount int
	// RendererVersion 实际执行本次渲染的渲染器版本号。
	RendererVersion string
}

// RendererHealth 独立 PDF 渲染服务的实时健康快照，供后台治理页展示。
type RendererHealth struct {
	// Configured 后端是否已配置 RESUME_PDF_RENDERER_URL。
	Configured bool `json:"configured"`
	// Healthy 渲染器是否可达且返回健康状态。
	Healthy bool `json:"healthy"`
	// BrowserConnected Chromium 常驻进程当前是否处于连接态。
	BrowserConnected bool `json:"browser_connected"`
	// ChromiumVersion 常驻 Chromium 产品版本（如 Chrome/158.0...）。
	ChromiumVersion string `json:"chromium_version,omitempty"`
	// ActiveJobs 当前正在渲染的并发任务数。
	ActiveJobs int `json:"active_jobs"`
	// QueuedJobs 当前排队等待的任务数。
	QueuedJobs int `json:"queued_jobs"`
	// MaxConcurrent 渲染器配置的最大并发渲染槽位。
	MaxConcurrent int `json:"max_concurrent"`
	// MaxQueue 渲染器配置的最大排队上限。
	MaxQueue int `json:"max_queue"`
	// TotalRendered 进程启动以来累计完成的渲染次数。
	TotalRendered int64 `json:"total_rendered"`
	// TotalFailed 进程启动以来累计失败的渲染次数。
	TotalFailed int64 `json:"total_failed"`
	// BrowserRestarts 进程启动以来累计平滑重启 Chromium 的次数。
	BrowserRestarts int64 `json:"browser_restarts"`
	// RssMB 渲染器与 Chromium 整棵进程树当前物理常驻内存（PSS，MB）。
	RssMB int `json:"rss_mb"`
	// MaxBrowserRssMB 触发平滑重启的内存阈值（MB）。
	MaxBrowserRssMB int `json:"max_browser_rss_mb"`
	// MaxJobsPerBrowser 触发平滑重启的单实例累计任务数阈值。
	MaxJobsPerBrowser int64 `json:"max_jobs_per_browser"`
	// CacheFileCount 当前有效未过期的 PDF 缓存文件数。
	CacheFileCount int64 `json:"cache_file_count"`
	// CacheTotalBytes 当前有效未过期的 PDF 缓存总字节数。
	CacheTotalBytes int64 `json:"cache_total_bytes"`
	// RendererVersion 渲染器上报的版本号。
	RendererVersion string `json:"renderer_version"`
	// Message 不可用或未配置时的说明文案。
	Message string `json:"message,omitempty"`
}

// PDFCacheKey 计算确定性内容寻址缓存键。
//
// 任何影响最终视觉呈现的因素（已脱敏文档、模板、主题、语言、水印、渲染器版本）都会进入哈希，
// 保证脱敏前后或版本升级后绝不会命中错误缓存。
func PDFCacheKey(payload PDFRenderPayload, rendererVersion string) string {
	envelope := struct {
		RendererVersion string           `json:"renderer_version"`
		Payload         PDFRenderPayload `json:"payload"`
	}{
		RendererVersion: strings.TrimSpace(rendererVersion),
		Payload:         payload,
	}
	b, _ := json.Marshal(envelope)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// PDFExportRepository 持久化简历 PDF 导出缓存元数据的仓储端口。
type PDFExportRepository interface {
	// FindReadyByCacheKey 查询未过期且已就绪的缓存记录。
	FindReadyByCacheKey(ctx context.Context, cacheKey string, now time.Time) (*PDFExport, error)
	// Upsert 保存或更新按 cache_key 唯一的缓存记录。
	Upsert(ctx context.Context, record *PDFExport) error
	// ListExpired 列出早于 now 的过期缓存记录（限流批量清理）。
	ListExpired(ctx context.Context, now time.Time, limit int) ([]*PDFExport, error)
	// DeleteByIDs 批量删除指定缓存记录。
	DeleteByIDs(ctx context.Context, ids []shared.ID) error
	// ListByResume 列出某简历关联的全部缓存记录（删除简历时用于清理文件）。
	ListByResume(ctx context.Context, resumeID shared.ID) ([]*PDFExport, error)
	// Stats 统计当前未过期就绪缓存的文件数与总字节占用，供后台渲染服务面板展示。
	Stats(ctx context.Context, now time.Time) (count int64, totalBytes int64, err error)
}

// PDFRenderer 调用无头渲染服务生成 PDF 的基础设施端口。
type PDFRenderer interface {
	// IsConfigured 返回服务端是否已配置渲染服务地址。
	IsConfigured() bool
	// RendererVersion 返回缓存键使用的渲染器版本标识。
	RendererVersion() string
	// Render 请求渲染器把脱敏载荷渲染为 PDF 二进制。
	Render(ctx context.Context, payload PDFRenderPayload) (PDFRenderResult, error)
	// Health 探测渲染器实时健康状态。
	Health(ctx context.Context) RendererHealth
	// Restart 请求渲染器排空在途任务并平滑重启常驻 Chromium 实例。
	Restart(ctx context.Context) error
}

// PDFStorage 负责持久化与读取生成后的 PDF 文件。
type PDFStorage interface {
	// Save 将 PDF 二进制写入指定相对键路径。
	Save(ctx context.Context, storageKey string, data []byte) error
	// Read 读取指定相对键路径的 PDF 二进制；文件缺失返回错误。
	Read(ctx context.Context, storageKey string) ([]byte, error)
	// Delete 删除指定相对键路径的 PDF 文件（不存在视为成功）。
	Delete(ctx context.Context, storageKey string) error
}

// AvatarInliner 将合法本站相对头像路径转换为内联 base64 data URI，彻底阻断渲染器外联。
type AvatarInliner interface {
	// Inline 校验并读取本站媒体头像；非法路径或不可读时返回空串（不阻塞渲染）。
	Inline(ctx context.Context, avatarURL string) string
}
