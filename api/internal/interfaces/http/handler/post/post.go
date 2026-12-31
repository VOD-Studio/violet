// Package post 提供 post 模块的 HTTP handler。
package post

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-playground/validator/v10"

	apppost "violet-api/internal/application/post"
	domainpost "violet-api/internal/domain/post"
	domainshared "violet-api/internal/domain/shared"
	interfacesmw "violet-api/internal/interfaces/http/middleware"
	"violet-api/internal/interfaces/http/response"
)

// Handler 文章 HTTP 处理器
type Handler struct {
	svc      *apppost.Service
	order    *apppost.OrderService
	views    *apppost.ViewQuery
	importer *apppost.MarkdownImporter
	validate *validator.Validate
}

// NewHandler 创建文章 handler
func NewHandler(svc *apppost.Service, order *apppost.OrderService, views *apppost.ViewQuery, importer *apppost.MarkdownImporter) *Handler {
	return &Handler{svc: svc, order: order, views: views, importer: importer, validate: validator.New()}
}

// GetBySlug 按 slug 获取文章（前台公开）
func (h *Handler) GetBySlug(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("slug")
	dto, err := h.svc.GetPublishedBySlug(r.Context(), slug)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// GetByID 按 ID 获取文章（后台管理）
func (h *Handler) GetByID(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	dto, err := h.svc.GetByID(r.Context(), id)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) ListViews(w http.ResponseWriter, r *http.Request) {
	page, limit := response.ParsePagingWithMax(r, 100)
	result, err := h.views.List(r.Context(), r.PathValue("id"), domainshared.PageQuery{Page: page, Limit: limit})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, result.Items, result.Page, result.Limit, result.Total)
}

// ListPublished 列出已发布文章（前台公开）
func (h *Handler) ListPublished(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	filter := domainpost.BrowseFilter{Tag: query.Get("tag"), Source: query.Get("source"), Sort: query.Get("sort")}
	page, limit := response.ParsePagingWithMax(r, 50)
	result, err := h.svc.ListPublished(r.Context(), filter, domainshared.PageQuery{Page: page, Limit: limit})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, result.Items, result.Page, result.Limit, result.Total)
}

func (h *Handler) FilterTags(w http.ResponseWriter, r *http.Request) {
	tags, err := h.svc.ListPublishedTags(r.Context(), r.URL.Query().Get("source"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, tags)
}

// ArchiveYears 归档年份索引（前台公开）。
// 返回所有含已发布文章的年份（倒序），供归档页渲染年份导航并按年懒加载。
func (h *Handler) ArchiveYears(w http.ResponseWriter, r *http.Request) {
	filter := domainpost.BrowseFilter{Tag: r.URL.Query().Get("tag"), Source: r.URL.Query().Get("source")}
	years, err := h.svc.ListArchiveYears(r.Context(), filter)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, map[string]any{"years": years})
}

// ArchiveByYear 指定年份归档（前台公开）。
// 返回该年全部已发布文章的精简项（倒序），前端再按月分组展示。
func (h *Handler) ArchiveByYear(w http.ResponseWriter, r *http.Request) {
	yearStr := r.PathValue("year")
	year, err := strconv.Atoi(yearStr)
	if err != nil {
		response.RespondError(w, r, domainshared.BadRequest("无效的年份"))
		return
	}
	filter := domainpost.BrowseFilter{Tag: r.URL.Query().Get("tag"), Source: r.URL.Query().Get("source")}
	dto, err := h.svc.GetArchiveByYear(r.Context(), year, filter)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// SearchPublished 前台公开搜索已发布文章（title/excerpt/content_md 三列）。
// q 为空时直接返回空集，不查询 DB。
func (h *Handler) SearchPublished(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	page, limit := response.ParsePagingWithMax(r, 50)
	pageQuery := domainshared.PageQuery{Page: page, Limit: limit}
	if q == "" {
		response.RespondPaged(w, []apppost.SearchPostItem{}, page, limit, 0)
		return
	}
	res, err := h.svc.SearchPublished(r.Context(), q, pageQuery)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, res.Posts, page, limit, res.TotalCount)
}

// CountByStatus 按文章状态返回后台文章数量统计。
func (h *Handler) CountByStatus(w http.ResponseWriter, r *http.Request) {
	counts, err := h.svc.CountByStatus(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, counts)
}

// ListAll 列出所有文章（后台）
// 支持 keyword（标题+slug+正文搜索）、tags（逗号分隔的标签 slug，AND 关系）、
// source（original/repost）、series_id（UUID 或 "none"）及 sort/order 查询参数。
func (h *Handler) ListAll(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	filter := domainpost.ListFilter{
		Status:  query.Get("status"),
		Keyword: query.Get("keyword"),
		Source:  query.Get("source"),
		Sort:    query.Get("sort"),
		Order:   query.Get("order"),
	}
	if tags := query.Get("tags"); tags != "" {
		filter.Tags = strings.Split(tags, ",")
	}
	if seriesParam := strings.TrimSpace(query.Get("series_id")); seriesParam != "" {
		if seriesParam == "none" {
			filter.WithoutSeries = true
		} else {
			sid, err := domainshared.ParseID(seriesParam)
			if err != nil {
				response.RespondError(w, r, domainshared.BadRequest("无效的系列 ID"))
				return
			}
			filter.SeriesID = &sid
		}
	}
	var err error
	if query.Has("scheduled_from") {
		filter.ScheduledFrom, err = parseInstant(query.Get("scheduled_from"))
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	if query.Has("scheduled_before") {
		filter.ScheduledBefore, err = parseInstant(query.Get("scheduled_before"))
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	result, err := h.svc.ListAll(r.Context(), filter, response.ParsePageQuery(r))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, result.Items, result.Page, result.Limit, result.Total)
}

// optionalString 区分 JSON 字段「未传」与「显式传 null/空串」。
type optionalString struct {
	Set   bool
	Value *string
}

func (o *optionalString) UnmarshalJSON(data []byte) error {
	o.Set = true
	if strings.TrimSpace(string(data)) == "null" {
		o.Value = nil
		return nil
	}
	var raw string
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		o.Value = nil
		return nil
	}
	o.Value = &trimmed
	return nil
}

type createPostRequest struct {
	Title            string         `json:"title" validate:"required"`
	Slug             string         `json:"slug" validate:"required"`
	ContentMD        string         `json:"content_md"`
	ContentHTML      string         `json:"content_html"`
	Excerpt          string         `json:"excerpt"`
	CoverImage       string         `json:"cover_image"`
	SEOTitle         string         `json:"seo_title"`
	SEODescription   string         `json:"seo_description"`
	CanonicalURL     optionalString `json:"canonical_url"`
	Tags             []string       `json:"tags"`
	IsFeatured       bool           `json:"is_featured"`
	ShowSignature    bool           `json:"show_signature"`
	AllowComments    *bool          `json:"allow_comments"`
	AllowAnnotations *bool          `json:"allow_annotations"`
}

// Create 创建文章（后台）
func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	userID := interfacesmw.GetUserIDFromContext(r)
	var req createPostRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.svc.Create(r.Context(), apppost.CreateInput{
		AuthorID: userID, Title: req.Title, Slug: req.Slug,
		ContentMD: req.ContentMD, ContentHTML: req.ContentHTML,
		Excerpt: req.Excerpt, CoverImage: req.CoverImage,
		SEOTitle: req.SEOTitle, SEODescription: req.SEODescription,
		CanonicalURL: req.CanonicalURL.Value,
		Tags:         req.Tags, IsFeatured: req.IsFeatured,
		ShowSignature:    req.ShowSignature,
		AllowComments:    req.AllowComments,
		AllowAnnotations: req.AllowAnnotations,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

// Update 更新文章
func (h *Handler) Update(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	userID := interfacesmw.GetUserIDFromContext(r)
	var req createPostRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.Update(r.Context(), apppost.UpdateInput{
		ID: id, Title: req.Title, Slug: req.Slug,
		ContentMD: req.ContentMD, ContentHTML: req.ContentHTML,
		Excerpt: req.Excerpt, CoverImage: req.CoverImage,
		SEOTitle: req.SEOTitle, SEODescription: req.SEODescription,
		CanonicalURL:         req.CanonicalURL.Value,
		PreserveCanonicalURL: !req.CanonicalURL.Set,
		Tags:                 req.Tags, IsFeatured: req.IsFeatured,
		ShowSignature:    req.ShowSignature,
		AllowComments:    req.AllowComments,
		AllowAnnotations: req.AllowAnnotations,
	}, userID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "文章已更新")
}

// IncrementView 增加浏览计数（前台公开）
func (h *Handler) IncrementView(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	ipAddress := r.Header.Get("X-Real-IP")
	if ipAddress == "" {
		ipAddress = r.Header.Get("X-Forwarded-For")
		if ipAddress != "" {
			ipAddress = strings.TrimSpace(strings.Split(ipAddress, ",")[0])
		} else {
			ipAddress = r.RemoteAddr
		}
	}
	userAgent := r.Header.Get("User-Agent")
	if err := h.svc.IncrementView(r.Context(), id, ipAddress, userAgent); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

// UpdateStatus 接受带时区的计划时间；不把无时区的墙钟时间解释为服务器本地时间。
func (h *Handler) UpdateStatus(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req struct {
		Status      string          `json:"status" validate:"required,oneof=draft scheduled published archived"`
		ScheduledAt json.RawMessage `json:"scheduled_at"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	var at *time.Time
	var err error
	if req.ScheduledAt != nil {
		var value string
		if err := json.Unmarshal(req.ScheduledAt, &value); err != nil {
			response.RespondError(w, r, domainshared.BadRequest("计划发布时间须为 RFC3339 字符串"))
			return
		}
		at, err = parseInstant(value)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	dto, err := h.svc.UpdateStatus(r.Context(), id, req.Status, at)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// time.Parse 也接受逗号小数、单数字小时以及越界时差（如 +24:60），不是严格的 RFC3339。
var rfc3339Clock = regexp.MustCompile(`T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$`)

func parseInstant(raw string) (*time.Time, error) {
	at, err := time.Parse(time.RFC3339, raw)
	if err != nil || !rfc3339Clock.MatchString(raw) {
		return nil, domainshared.BadRequest("时间须为包含时区的 RFC3339 格式")
	}
	utc := at.UTC()
	return &utc, nil
}

// SetFeatured 设置文章精选标记（后台）
func (h *Handler) SetFeatured(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req struct {
		IsFeatured bool `json:"is_featured"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.svc.SetFeatured(r.Context(), id, req.IsFeatured)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) Reorder(w http.ResponseWriter, r *http.Request) {
	var req apppost.ReorderInput
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.order.Reorder(r.Context(), req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "文章顺序已保存")
}

// Publish 发布文章
func (h *Handler) Publish(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.svc.Publish(r.Context(), id); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "文章已发布")
}

// Delete 删除文章 (移至回收站)
func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.svc.Delete(r.Context(), id); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "文章已移至回收站")
}

// Restore 恢复已删除的文章
func (h *Handler) Restore(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.svc.Restore(r.Context(), id); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "文章已恢复")
}

// HardDelete 彻底删除文章
func (h *Handler) HardDelete(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.svc.HardDelete(r.Context(), id); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "文章已彻底删除")
}

// batchActionRequest 批量操作请求体
type batchActionRequest struct {
	IDs    []string `json:"ids" validate:"required,min=1"`
	Action string   `json:"action" validate:"required"`
}

// BatchAction 对多篇文章执行同一操作（delete/hard_delete/publish/archive/
// restore/feature/unfeature）。鉴权与分发在 service 层逐条执行，返回受影响数。
func (h *Handler) BatchAction(w http.ResponseWriter, r *http.Request) {
	var req batchActionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	affected, err := h.svc.BatchAction(r.Context(), apppost.BatchActionInput{IDs: req.IDs, Action: req.Action})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, map[string]int{"affected": affected})
}

// ImportURL 导入远程链接文档：解析网页正文为 HTML，供编辑器插入
func (h *Handler) ImportURL(w http.ResponseWriter, r *http.Request) {
	var req struct {
		URL              string `json:"url" validate:"required,url"`
		AIRestoreFormula bool   `json:"ai_restore_formula"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	res, err := h.svc.ImportURL(r.Context(), req.URL, apppost.ImportURLOpts{AIRestoreFormula: req.AIRestoreFormula})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, res)
}

// Slugify 根据标题生成 slug(中文转拼音),供前端标题输入后预填 slug 输入框。
func (h *Handler) Slugify(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Title string `json:"title" validate:"required"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	res, err := h.svc.Slugify(r.Context(), req.Title)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, res)
}

// ListVersions 获取文章的历史版本列表
func (h *Handler) ListVersions(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	versions, err := h.svc.ListVersions(r.Context(), id)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, versions)
}

// GetVersion 获取指定的历史版本详情
func (h *Handler) GetVersion(w http.ResponseWriter, r *http.Request) {
	versionID := r.PathValue("versionId")
	v, err := h.svc.GetVersion(r.Context(), versionID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, v)
}

// RestoreVersion 将文章回滚到指定版本
func (h *Handler) RestoreVersion(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	versionID := r.PathValue("versionId")
	userID := interfacesmw.GetUserIDFromContext(r)

	if err := h.svc.RestoreVersion(r.Context(), id, versionID, userID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "已回滚到指定版本")
}
