// Package resume 提供个人简历工作区、公开查看与后台治理的 HTTP adapter。
package resume

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"

	"violet-api/config"
	appresume "violet-api/internal/application/resume"
	domainresume "violet-api/internal/domain/resume"
	"violet-api/internal/domain/shared"
	ifmw "violet-api/internal/interfaces/http/middleware"
	"violet-api/internal/interfaces/http/response"
)

const (
	// 领域限制作用于规范化后的文档；传输层还包含导出信封、JSON 缩进及字符转义。
	maxDocumentRequestBytes = 8 * domainresume.MaxDocumentBytes
	maxCommandRequestBytes  = 16 << 10
)

func decodeResumeJSON(w http.ResponseWriter, r *http.Request, dst any, limit int64, invalidMessage string) bool {
	if r.ContentLength > limit {
		response.RespondPayloadTooLarge(w, r, "简历请求体积超过上限")
		return false
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
	err := dec.Decode(dst)
	if err == nil {
		// 也检查流式请求的结尾，不将截断的载荷或第二个 JSON 值当成完整请求。
		if _, err = dec.Token(); errors.Is(err, io.EOF) {
			return true
		}
	}
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		response.RespondPayloadTooLarge(w, r, "简历请求体积超过上限")
	} else {
		response.RespondError(w, r, shared.BadRequest(invalidMessage))
	}
	return false
}

type resumeService interface {
	ListMine(ctx context.Context, ownerID string) ([]appresume.SummaryDTO, error)
	GetMyQuota(ctx context.Context, ownerID string) (appresume.QuotaDTO, error)
	Create(ctx context.Context, input appresume.CreateInput) (appresume.DetailDTO, error)
	Clone(ctx context.Context, ownerID, resumeID, newTitle string) (appresume.DetailDTO, error)
	GetMine(ctx context.Context, ownerID, resumeID string) (appresume.DetailDTO, error)
	Save(ctx context.Context, input appresume.SaveInput) (appresume.DetailDTO, error)
	Delete(ctx context.Context, ownerID, resumeID string, expectedVersion int64) error
	Publish(ctx context.Context, input appresume.PublishInput) (appresume.DetailDTO, error)
	SetPrimary(ctx context.Context, input appresume.SetPrimaryInput) (appresume.DetailDTO, error)
	ListRevisions(ctx context.Context, ownerID, resumeID string) ([]appresume.RevisionDTO, error)
	RestoreRevision(ctx context.Context, ownerID, resumeID, revID string, expectedVersion int64) (appresume.DetailDTO, error)
	ExportJSON(ctx context.Context, ownerID, resumeID, target string) (appresume.ExportJSONDTO, error)
	ImportJSON(ctx context.Context, ownerID string, payload appresume.ExportJSONDTO) (appresume.DetailDTO, error)
	GetPublicByUsername(ctx context.Context, username string) (appresume.PublicResumeDTO, error)
	GetSiteDefaultPublic(ctx context.Context) (appresume.PublicResumeDTO, error)
	AdminGetSettings(ctx context.Context) (appresume.AdminSettingsDTO, error)
	AdminUpdateSettings(ctx context.Context, input appresume.UpdateAdminSettingsInput) (appresume.AdminSettingsDTO, error)
	AdminListPublic(ctx context.Context, search string, q shared.PageQuery) (shared.PageResult[appresume.AdminPublicResumeDTO], error)
	AdminGetMemberDetail(ctx context.Context, userID string) (appresume.AdminMemberDetailDTO, error)
	AdminUnpublish(ctx context.Context, resumeID, reason string) error
}

// Handler 处理简历相关的所有 HTTP 请求。
type Handler struct {
	service   resumeService
	exporter  resumeExportService
	shares    resumeShareService
	cookieCfg config.CookieConfig
}

func NewHandler(
	service *appresume.Service,
	exporter *appresume.ExportService,
	shares *appresume.ShareService,
	cookieCfg config.CookieConfig,
) *Handler {
	var exp resumeExportService
	if exporter != nil {
		exp = exporter
	}
	var sh resumeShareService
	if shares != nil {
		sh = shares
	}
	return &Handler{
		service:   service,
		exporter:  exp,
		shares:    sh,
		cookieCfg: cookieCfg,
	}
}

type createRequest struct {
	Title      string                    `json:"title"`
	Locale     string                    `json:"locale"`
	TemplateID string                    `json:"template_id"`
	Theme      *domainresume.ThemeConfig `json:"theme_config"`
	Document   *domainresume.Document    `json:"draft_doc"`
}

type cloneRequest struct {
	Title string `json:"title"`
}

type saveRequest struct {
	ExpectedVersion *int64                    `json:"expected_version"`
	Title           string                    `json:"title"`
	Locale          string                    `json:"locale"`
	TemplateID      string                    `json:"template_id"`
	ThemeConfig     domainresume.ThemeConfig  `json:"theme_config"`
	DraftDoc        *domainresume.Document    `json:"draft_doc"`
}

type versionRequest struct {
	ExpectedVersion *int64 `json:"expected_version"`
}

type publishRequest struct {
	ExpectedVersion *int64 `json:"expected_version"`
	Note            string `json:"note"`
}

type setPrimaryRequest struct {
	ExpectedVersion   *int64                    `json:"expected_version"`
	Enabled           *bool                     `json:"enabled"`
	PublicPrivacyMask *domainresume.PrivacyMask `json:"public_privacy_mask"`
	PublicAllowPDF    *bool                     `json:"public_allow_pdf"`
}

type adminUpdateSettingsRequest struct {
	DefaultUsername *string `json:"default_username"`
	MaxPerUser      *int    `json:"max_per_user"`
}

type adminUnpublishRequest struct {
	Reason string `json:"reason"`
}

func (h *Handler) ListMine(w http.ResponseWriter, r *http.Request) {
	items, err := h.service.ListMine(r.Context(), ifmw.GetUserIDFromContext(r))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, items)
}

func (h *Handler) GetQuota(w http.ResponseWriter, r *http.Request) {
	quota, err := h.service.GetMyQuota(r.Context(), ifmw.GetUserIDFromContext(r))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, quota)
}

func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	var req createRequest
	if r.Body != nil && r.ContentLength != 0 {
		if !decodeResumeJSON(w, r, &req, maxDocumentRequestBytes, "请求体 JSON 格式无效") {
			return
		}
	}
	dto, err := h.service.Create(r.Context(), appresume.CreateInput{
		OwnerID:    ifmw.GetUserIDFromContext(r),
		Title:      req.Title,
		Locale:     req.Locale,
		TemplateID: req.TemplateID,
		Theme:      req.Theme,
		Document:   req.Document,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

func (h *Handler) Clone(w http.ResponseWriter, r *http.Request) {
	var req cloneRequest
	if r.Body != nil && r.ContentLength != 0 {
		if !decodeResumeJSON(w, r, &req, maxCommandRequestBytes, "请求体 JSON 格式无效") {
			return
		}
	}
	dto, err := h.service.Clone(r.Context(), ifmw.GetUserIDFromContext(r), r.PathValue("id"), req.Title)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

func (h *Handler) GetMine(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.GetMine(r.Context(), ifmw.GetUserIDFromContext(r), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) Save(w http.ResponseWriter, r *http.Request) {
	var req saveRequest
	if !decodeResumeJSON(w, r, &req, maxDocumentRequestBytes, "请求体 JSON 格式无效") {
		return
	}
	if req.ExpectedVersion == nil || req.DraftDoc == nil {
		response.RespondError(w, r, shared.BadRequest("保存请求必须包含 expected_version 和 draft_doc"))
		return
	}
	dto, err := h.service.Save(r.Context(), appresume.SaveInput{
		OwnerID:         ifmw.GetUserIDFromContext(r),
		ResumeID:        r.PathValue("id"),
		ExpectedVersion: *req.ExpectedVersion,
		Title:           req.Title,
		Locale:          req.Locale,
		TemplateID:      req.TemplateID,
		ThemeConfig:     req.ThemeConfig,
		DraftDoc:        *req.DraftDoc,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	var expectedVersion int64
	if raw := r.URL.Query().Get("expected_version"); raw != "" {
		v, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || v < 1 {
			response.RespondError(w, r, shared.BadRequest("expected_version 参数无效"))
			return
		}
		expectedVersion = v
	} else if r.Body != nil && r.ContentLength != 0 {
		var req versionRequest
		if !decodeResumeJSON(w, r, &req, maxCommandRequestBytes, "删除请求必须提供 expected_version") {
			return
		}
		if req.ExpectedVersion == nil {
			response.RespondError(w, r, shared.BadRequest("删除请求必须提供 expected_version"))
			return
		}
		expectedVersion = *req.ExpectedVersion
	} else {
		response.RespondError(w, r, shared.BadRequest("删除请求必须提供 expected_version"))
		return
	}

	if err := h.service.Delete(r.Context(), ifmw.GetUserIDFromContext(r), r.PathValue("id"), expectedVersion); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

func (h *Handler) Publish(w http.ResponseWriter, r *http.Request) {
	var req publishRequest
	if !decodeResumeJSON(w, r, &req, maxCommandRequestBytes, "请求体 JSON 格式无效") {
		return
	}
	if req.ExpectedVersion == nil {
		response.RespondError(w, r, shared.BadRequest("发布请求必须包含 expected_version"))
		return
	}
	dto, err := h.service.Publish(r.Context(), appresume.PublishInput{
		OwnerID:         ifmw.GetUserIDFromContext(r),
		ResumeID:        r.PathValue("id"),
		ExpectedVersion: *req.ExpectedVersion,
		Note:            req.Note,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) SetPrimary(w http.ResponseWriter, r *http.Request) {
	var req setPrimaryRequest
	if !decodeResumeJSON(w, r, &req, maxCommandRequestBytes, "请求体 JSON 格式无效") {
		return
	}
	if req.ExpectedVersion == nil || req.Enabled == nil {
		response.RespondError(w, r, shared.BadRequest("请求必须包含 expected_version 和 enabled"))
		return
	}
	dto, err := h.service.SetPrimary(r.Context(), appresume.SetPrimaryInput{
		OwnerID:           ifmw.GetUserIDFromContext(r),
		ResumeID:          r.PathValue("id"),
		ExpectedVersion:   *req.ExpectedVersion,
		Enabled:           *req.Enabled,
		PublicPrivacyMask: req.PublicPrivacyMask,
		PublicAllowPDF:    req.PublicAllowPDF,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) ListRevisions(w http.ResponseWriter, r *http.Request) {
	items, err := h.service.ListRevisions(r.Context(), ifmw.GetUserIDFromContext(r), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, items)
}

func (h *Handler) RestoreRevision(w http.ResponseWriter, r *http.Request) {
	var req versionRequest
	if !decodeResumeJSON(w, r, &req, maxCommandRequestBytes, "恢复历史版本必须提供 expected_version") {
		return
	}
	if req.ExpectedVersion == nil {
		response.RespondError(w, r, shared.BadRequest("恢复历史版本必须提供 expected_version"))
		return
	}
	dto, err := h.service.RestoreRevision(r.Context(), ifmw.GetUserIDFromContext(r), r.PathValue("id"), r.PathValue("revId"), *req.ExpectedVersion)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) ExportJSON(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.ExportJSON(r.Context(), ifmw.GetUserIDFromContext(r), r.PathValue("id"), r.URL.Query().Get("target"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) ImportJSON(w http.ResponseWriter, r *http.Request) {
	var payload appresume.ExportJSONDTO
	if !decodeResumeJSON(w, r, &payload, maxDocumentRequestBytes, "导入文件 JSON 格式无效") {
		return
	}
	dto, err := h.service.ImportJSON(r.Context(), ifmw.GetUserIDFromContext(r), payload)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

func (h *Handler) GetSitePublic(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.GetSiteDefaultPublic(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) GetUserPublic(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.GetPublicByUsername(r.Context(), r.PathValue("username"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) AdminGetSettings(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.AdminGetSettings(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) AdminUpdateSettings(w http.ResponseWriter, r *http.Request) {
	var req adminUpdateSettingsRequest
	if !decodeResumeJSON(w, r, &req, maxCommandRequestBytes, "请求体 JSON 格式无效") {
		return
	}
	dto, err := h.service.AdminUpdateSettings(r.Context(), appresume.UpdateAdminSettingsInput{
		DefaultUsername: req.DefaultUsername,
		MaxPerUser:      req.MaxPerUser,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) AdminListPublic(w http.ResponseWriter, r *http.Request) {
	page, limit := response.ParsePaging(r)
	result, err := h.service.AdminListPublic(r.Context(), r.URL.Query().Get("q"), shared.PageQuery{Page: page, Limit: limit})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, result.Items, result.Page, result.Limit, result.Total)
}

// AdminGetMemberDetail 返回指定成员的简历与私密短链治理详情（只暴露标题、状态与统计，不含正文）。
func (h *Handler) AdminGetMemberDetail(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.AdminGetMemberDetail(r.Context(), r.PathValue("userId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) AdminUnpublish(w http.ResponseWriter, r *http.Request) {
	var req adminUnpublishRequest
	if r.Body != nil && r.ContentLength != 0 {
		if !decodeResumeJSON(w, r, &req, maxCommandRequestBytes, "请求体 JSON 格式无效") {
			return
		}
	}
	if err := h.service.AdminUnpublish(r.Context(), r.PathValue("id"), req.Reason); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}
