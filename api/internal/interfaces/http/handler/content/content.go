// Package content 提供 announcement + project 的 HTTP handler。
package content

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-playground/validator/v10"

	appann "violet-api/internal/application/announcement"
	appproj "violet-api/internal/application/project"
	domainann "violet-api/internal/domain/announcement"
	domainproj "violet-api/internal/domain/project"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
)

// Handler announcement + project HTTP 处理器
type Handler struct {
	annSvc   *appann.Service
	projSvc  *appproj.Service
	validate *validator.Validate
}

// NewHandler 创建 handler
func NewHandler(annSvc *appann.Service, projSvc *appproj.Service) *Handler {
	return &Handler{annSvc: annSvc, projSvc: projSvc, validate: validator.New()}
}

// ============================================================
// Announcement
// ============================================================

// ListAnnouncements 后台公告列表，支持 state（live/scheduled/ended/inactive）与 keyword。
func (h *Handler) ListAnnouncements(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	state := query.Get("state")
	if state != "" && !domainann.IsValidState(state) {
		response.RespondError(w, r, domainshared.BadRequest("state 只能是 live、scheduled、ended 或 inactive"))
		return
	}
	filter := domainann.ListFilter{State: state, Keyword: query.Get("keyword")}
	result, err := h.annSvc.ListPage(r.Context(), filter, response.ParsePageQuery(r))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, result.Items, result.Page, result.Limit, result.Total)
}

// CountAnnouncements 按关键字统计各排期状态的公告数（后台）。
func (h *Handler) CountAnnouncements(w http.ResponseWriter, r *http.Request) {
	counts, err := h.annSvc.CountByState(r.Context(), r.URL.Query().Get("keyword"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, counts)
}

func (h *Handler) ListActiveAnnouncements(w http.ResponseWriter, r *http.Request) {
	items, err := h.annSvc.ListActive(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, items)
}

func (h *Handler) GetAnnouncement(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 32)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.annSvc.Get(r.Context(), int32(id))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// GetActiveAnnouncement 公开端点：获取单个生效公告（article 详情页用）
func (h *Handler) GetActiveAnnouncement(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 32)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.annSvc.GetActive(r.Context(), int32(id))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

type announcementRequest struct {
	Title       string   `json:"title" validate:"required"`
	Content     string   `json:"content"`
	Type        string   `json:"type" validate:"required,oneof=info warning success error"`
	Display     string   `json:"display" validate:"omitempty,oneof=banner card article"`
	IsActive    *bool    `json:"is_active"`
	StartTime   string   `json:"start_time"`
	EndTime     string   `json:"end_time"`
	SortOrder   *int     `json:"sort_order"`
	Affects     []string `json:"affects"`
	ContentMD   string   `json:"content_md"`
	ContentHTML string   `json:"content_html"`
	CoverImage  string   `json:"cover_image"`
	Excerpt     string   `json:"excerpt"`
	LinkURL     *string  `json:"link_url"`
	LinkText    *string  `json:"link_text"`
}

func (h *Handler) CreateAnnouncement(w http.ResponseWriter, r *http.Request) {
	var req announcementRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	in := appann.CreateInput{
		Title: req.Title, Content: req.Content, Type: req.Type,
		Display: req.Display, SortOrder: derefInt(req.SortOrder),
		Affects: req.Affects, ContentMD: req.ContentMD, ContentHTML: req.ContentHTML,
		CoverImage: req.CoverImage, Excerpt: req.Excerpt,
	}
	if req.LinkURL != nil {
		in.LinkURL = *req.LinkURL
	}
	if req.LinkText != nil {
		in.LinkText = *req.LinkText
	}
	if req.StartTime != "" {
		if t, err := time.Parse(time.RFC3339, req.StartTime); err == nil {
			in.StartTime = &t
		}
	}
	if req.EndTime != "" {
		if t, err := time.Parse(time.RFC3339, req.EndTime); err == nil {
			in.EndTime = &t
		}
	}
	id, err := h.annSvc.Create(r.Context(), in)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, map[string]any{"id": id})
}

func (h *Handler) UpdateAnnouncement(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 32)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req announcementRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	in := appann.UpdateInput{
		ID: int32(id), Title: req.Title, Content: req.Content, Type: req.Type,
		Display: req.Display, IsActive: req.IsActive, SortOrder: req.SortOrder,
		Affects: req.Affects, ContentMD: req.ContentMD, ContentHTML: req.ContentHTML,
		CoverImage: req.CoverImage, Excerpt: req.Excerpt,
		LinkURL: req.LinkURL, LinkText: req.LinkText,
	}
	if req.StartTime != "" {
		if t, err := time.Parse(time.RFC3339, req.StartTime); err == nil {
			in.StartTime = &t
		}
	}
	if req.EndTime != "" {
		if t, err := time.Parse(time.RFC3339, req.EndTime); err == nil {
			in.EndTime = &t
		}
	}
	if err := h.annSvc.Update(r.Context(), in); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "公告已更新")
}

func (h *Handler) DeleteAnnouncement(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 32)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.annSvc.Delete(r.Context(), int32(id)); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "公告已删除")
}

// ============================================================
// Project
// ============================================================

func (h *Handler) ListProjects(w http.ResponseWriter, r *http.Request) {
	// 不分页的公开总览附带发布摘要；管理表格只读项目资料与数据库摘要。
	if r.URL.Query().Get("page") == "" && r.URL.Query().Get("limit") == "" {
		items, err := h.projSvc.ListOverview(r.Context())
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		response.RespondOK(w, items)
		return
	}
	query := r.URL.Query()
	include := map[string]bool{}
	for _, part := range strings.Split(query.Get("include"), ",") {
		include[strings.TrimSpace(part)] = true
	}
	result, err := h.projSvc.ListAdminPage(r.Context(), appproj.AdminPageQuery{
		Status:          query.Get("status"),
		IncludeReleases: include["release"],
		IncludeStars:    include["stars"],
	}, response.ParsePageQuery(r))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, result.Items, result.Page, result.Limit, result.Total)
}

// GetProject 获取项目详情（公开）
func (h *Handler) GetProject(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	dto, err := h.projSvc.Get(r.Context(), id)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) GetProjectBySlug(w http.ResponseWriter, r *http.Request) {
	dto, err := h.projSvc.GetBySlug(r.Context(), r.PathValue("slug"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

type projectRequest struct {
	Title       string             `json:"title" validate:"required"`
	Slug        *string            `json:"slug"`
	Description string             `json:"description"`
	URL         string             `json:"url"`
	GithubURL   string             `json:"github_url"`
	ImageURL    string             `json:"image_url"`
	DocsURL     *string            `json:"docs_url"`
	Status      *domainproj.Status `json:"status"`
	TechStack   []string           `json:"tech_stack"`
	SortOrder   int                `json:"sort_order"`
}

func (h *Handler) CreateProject(w http.ResponseWriter, r *http.Request) {
	var req projectRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	in := appproj.CreateInput{
		Title: req.Title, Description: req.Description, URL: req.URL,
		GithubURL: req.GithubURL, ImageURL: req.ImageURL,
		DocsURL: req.DocsURL, Status: req.Status,
		TechStack: req.TechStack, SortOrder: req.SortOrder,
	}
	if req.Slug != nil {
		in.Slug = *req.Slug
	}
	if err := h.projSvc.Create(r.Context(), in); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusCreated, "项目已创建")
}

func (h *Handler) UpdateProject(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req projectRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.projSvc.Update(r.Context(), id, appproj.UpdateInput{
		Title: req.Title, Slug: req.Slug, Description: req.Description, URL: req.URL,
		GithubURL: req.GithubURL, ImageURL: req.ImageURL,
		DocsURL: req.DocsURL, Status: req.Status,
		TechStack: req.TechStack, SortOrder: req.SortOrder,
	}); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "项目已更新")
}

func (h *Handler) DeleteProject(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.projSvc.Delete(r.Context(), id); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "项目已删除")
}

// derefInt 解引用 *int,nil 返回 0
func derefInt(p *int) int {
	if p == nil {
		return 0
	}
	return *p
}
