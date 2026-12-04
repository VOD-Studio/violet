package resume

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strconv"

	appresume "violet-api/internal/application/resume"
	domainresume "violet-api/internal/domain/resume"
	ifmw "violet-api/internal/interfaces/http/middleware"
	"violet-api/internal/interfaces/http/response"
	"violet-api/internal/middleware"
)

type resumeExportService interface {
	ExportMinePDF(ctx context.Context, ownerID, resumeID, target string) (appresume.PDFDownloadResult, error)
	ExportUserPublicPDF(ctx context.Context, username, clientIdentity string, authenticated bool) (appresume.PDFDownloadResult, error)
	ExportSiteDefaultPDF(ctx context.Context, clientIdentity string, authenticated bool) (appresume.PDFDownloadResult, error)
	ExportSharedPDF(ctx context.Context, link *domainresume.ShareLink, r *domainresume.Resume, clientIdentity string, authenticated bool) (appresume.PDFDownloadResult, error)
	GetRendererHealth(ctx context.Context) domainresume.RendererHealth
	RestartRenderer(ctx context.Context) error
}

// ExportMinePDF 导出本人工作稿或发布版 PDF（需登录与 resume:self 权限）。
func (h *Handler) ExportMinePDF(w http.ResponseWriter, r *http.Request) {
	if h.exporter == nil {
		response.RespondError(w, r, domainresume.ErrPDFRendererUnavailable)
		return
	}
	res, err := h.exporter.ExportMinePDF(
		r.Context(),
		ifmw.GetUserIDFromContext(r),
		r.PathValue("id"),
		r.URL.Query().Get("target"),
	)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	writePDFResponse(w, res)
}

// GetUserPublicPDF 导出指定用户公开主简历的脱敏 PDF。
func (h *Handler) GetUserPublicPDF(w http.ResponseWriter, r *http.Request) {
	if h.exporter == nil {
		response.RespondError(w, r, domainresume.ErrPDFRendererUnavailable)
		return
	}
	userID := ifmw.GetUserIDFromContext(r)
	identity := middleware.IPIdentity(r)
	authenticated := false
	if userID != "" {
		identity = userID
		authenticated = true
	}
	res, err := h.exporter.ExportUserPublicPDF(r.Context(), r.PathValue("username"), identity, authenticated)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	writePDFResponse(w, res)
}

// GetSitePublicPDF 导出站点 /resume 快捷入口绑定的默认公开主简历 PDF。
func (h *Handler) GetSitePublicPDF(w http.ResponseWriter, r *http.Request) {
	if h.exporter == nil {
		response.RespondError(w, r, domainresume.ErrPDFRendererUnavailable)
		return
	}
	userID := ifmw.GetUserIDFromContext(r)
	identity := middleware.IPIdentity(r)
	authenticated := false
	if userID != "" {
		identity = userID
		authenticated = true
	}
	res, err := h.exporter.ExportSiteDefaultPDF(r.Context(), identity, authenticated)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	writePDFResponse(w, res)
}

// AdminGetRendererHealth 获取独立 PDF 渲染服务的实时健康状态（需 resume:view）。
func (h *Handler) AdminGetRendererHealth(w http.ResponseWriter, r *http.Request) {
	if h.exporter == nil {
		response.RespondOK(w, domainresume.RendererHealth{
			Configured: false,
			Healthy:    false,
			Message:    "服务端 PDF 导出模块未装配",
		})
		return
	}
	response.RespondOK(w, h.exporter.GetRendererHealth(r.Context()))
}

// AdminRestartRenderer 请求独立 PDF 渲染服务排空在途任务并平滑重启常驻 Chromium（需 resume:manage）。
func (h *Handler) AdminRestartRenderer(w http.ResponseWriter, r *http.Request) {
	if h.exporter == nil {
		response.RespondError(w, r, domainresume.ErrPDFRendererUnavailable)
		return
	}
	if err := h.exporter.RestartRenderer(r.Context()); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

func writePDFResponse(w http.ResponseWriter, res appresume.PDFDownloadResult) {
	encoded := url.PathEscape(res.Filename)
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="resume.pdf"; filename*=UTF-8''%s`, encoded))
	w.Header().Set("Content-Length", strconv.Itoa(len(res.Data)))
	w.Header().Set("X-Resume-Page-Count", strconv.Itoa(res.PageCount))
	if res.CacheHit {
		w.Header().Set("X-Resume-PDF-Cache", "HIT")
	} else {
		w.Header().Set("X-Resume-PDF-Cache", "MISS")
	}
	if res.IsDraft {
		w.Header().Set("Cache-Control", "private, no-store")
	} else {
		w.Header().Set("Cache-Control", "private, max-age=300")
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(res.Data)
}
