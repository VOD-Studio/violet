// Package note 提供笔记与轻量笔记本的 HTTP adapter。
package note

import (
	"context"
	"encoding/json"
	"net/http"

	appnote "violet-api/internal/application/note"
	domainnote "violet-api/internal/domain/note"
	"violet-api/internal/domain/shared"
	ifmw "violet-api/internal/interfaces/http/middleware"
	"violet-api/internal/interfaces/http/response"
)

type noteService interface {
	Create(ctx context.Context, in appnote.CreateInput) (appnote.NoteDTO, error)
	Update(ctx context.Context, in appnote.UpdateInput) (appnote.NoteDTO, error)
	Get(ctx context.Context, noteID string) (appnote.NoteDTO, error)
	List(ctx context.Context, query appnote.ListQuery) ([]appnote.NoteSummaryDTO, int64, error)
	CountByType(ctx context.Context, query appnote.ListQuery) (domainnote.TypeCounts, error)
	Publish(ctx context.Context, noteID string) (appnote.NoteDTO, error)
	Delete(ctx context.Context, noteID string) error
	BrowsePublished(ctx context.Context, query appnote.BrowseQuery) ([]appnote.PublicNoteDTO, string, error)
	GetPublished(ctx context.Context, noteID string) (appnote.PublicNoteDTO, error)
	GetSidebar(ctx context.Context) (appnote.SidebarDTO, error)
}

type notebookService interface {
	ListAdmin(ctx context.Context) ([]appnote.NotebookAdminDTO, error)
	Create(ctx context.Context, in appnote.CreateNotebookInput) (appnote.NotebookAdminDTO, error)
	Update(ctx context.Context, in appnote.UpdateNotebookInput) (appnote.NotebookAdminDTO, error)
	Delete(ctx context.Context, notebookID string) error
	ReorderNotebooks(ctx context.Context, orderedIDs []string) error
	ReorderNotes(ctx context.Context, notebookID string, orderedNoteIDs []string) error
	GetPublicBook(ctx context.Context, notebookID string) (appnote.PublicNotebookDetailDTO, error)
}

type postDraftService interface {
	Find(ctx context.Context, noteID string) (*appnote.PostDraftDTO, error)
	Convert(ctx context.Context, actorID, noteID string) (appnote.ConvertResultDTO, error)
}

type Handler struct {
	service   noteService
	drafts    postDraftService
	notebooks notebookService
}

func NewHandler(service *appnote.Service) *Handler { return &Handler{service: service} }

// WithPostDrafts 注入手记转文章草稿用例。
func (h *Handler) WithPostDrafts(drafts *appnote.PostDraftService) *Handler {
	h.drafts = drafts
	return h
}

// WithNotebooks 注入轻量笔记本管理与公开阅读用例。
func (h *Handler) WithNotebooks(notebooks *appnote.NotebookService) *Handler {
	h.notebooks = notebooks
	return h
}

// GetPostDraft 返回手记转出的文章；从未转出时 data 为 null。
func (h *Handler) GetPostDraft(w http.ResponseWriter, r *http.Request) {
	dto, err := h.drafts.Find(r.Context(), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// ConvertToPostDraft 把手记转为文章草稿；已转出过时返回 200 与那篇文章，新建时返回 201。
func (h *Handler) ConvertToPostDraft(w http.ResponseWriter, r *http.Request) {
	result, err := h.drafts.Convert(r.Context(), ifmw.GetUserIDFromContext(r), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if result.Created {
		response.RespondCreated(w, result)
		return
	}
	response.RespondOK(w, result)
}

// saveRequest 替换正文和标签；缺省的 journal 不改变已有时间线元数据。
type saveRequest struct {
	Title     *string             `json:"title"`
	ContentMD *string             `json:"content_md"`
	Tags      *[]string           `json:"tags"`
	Journal   *appnote.JournalDTO `json:"journal"`
}

func decodeSaveRequest(w http.ResponseWriter, r *http.Request) (saveRequest, bool) {
	var req saveRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return saveRequest{}, false
	}
	if req.ContentMD == nil {
		response.RespondError(w, r, shared.BadRequest("保存请求必须包含 content_md"))
		return saveRequest{}, false
	}
	return req, true
}

func (req saveRequest) title() string {
	if req.Title == nil {
		return ""
	}
	return *req.Title
}

func (req saveRequest) tags() []string {
	if req.Tags == nil {
		return nil
	}
	return *req.Tags
}

func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	req, ok := decodeSaveRequest(w, r)
	if !ok {
		return
	}
	dto, err := h.service.Create(r.Context(), appnote.CreateInput{
		UserID:    ifmw.GetUserIDFromContext(r),
		Title:     req.title(),
		ContentMD: *req.ContentMD,
		Tags:      req.tags(),
		Journal:   req.Journal,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

func (h *Handler) Update(w http.ResponseWriter, r *http.Request) {
	req, ok := decodeSaveRequest(w, r)
	if !ok {
		return
	}
	dto, err := h.service.Update(r.Context(), appnote.UpdateInput{
		NoteID:    r.PathValue("id"),
		Title:     req.title(),
		ContentMD: *req.ContentMD,
		Tags:      req.tags(),
		Journal:   req.Journal,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.Get(r.Context(), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	page, limit := response.ParsePaging(r)
	q := r.URL.Query()
	items, total, err := h.service.List(r.Context(), appnote.ListQuery{
		Status:     q.Get("status"),
		Type:       q.Get("type"),
		NotebookID: q.Get("notebook_id"),
		Keyword:    q.Get("keyword"),
		Page:       page,
		Limit:      limit,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, items, page, limit, total)
}

// Counts 管理列表各手写类型数量：GET /admin/notes/counts?status=
func (h *Handler) Counts(w http.ResponseWriter, r *http.Request) {
	counts, err := h.service.CountByType(r.Context(), appnote.ListQuery{Status: r.URL.Query().Get("status")})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, counts)
}

func (h *Handler) Publish(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.Publish(r.Context(), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	if err := h.service.Delete(r.Context(), r.PathValue("id")); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

func (h *Handler) BrowsePublished(w http.ResponseWriter, r *http.Request) {
	cursor, limit := response.ParseCursor(r)
	search := r.URL.Query()
	keyword := search.Get("q")
	if keyword == "" {
		keyword = search.Get("keyword")
	}
	items, next, err := h.service.BrowsePublished(r.Context(), appnote.BrowseQuery{
		Cursor:     cursor,
		Limit:      limit,
		TagSlug:    search.Get("tag"),
		Type:       domainnote.Type(search.Get("type")),
		ProjectID:  search.Get("project_id"),
		NotebookID: search.Get("notebook_id"),
		Keyword:    keyword,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCursor(w, items, limit, next != "", next)
}

func (h *Handler) GetPublished(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.GetPublished(r.Context(), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// Sidebar 返回公开笔记页左侧筛选侧栏聚合：GET /api/v1/notes/sidebar
func (h *Handler) Sidebar(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.GetSidebar(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// GetPublicBook 返回公开笔记本概览与按阅读顺序排列的笔记：GET /api/v1/notes/books/{id}
func (h *Handler) GetPublicBook(w http.ResponseWriter, r *http.Request) {
	dto, err := h.notebooks.GetPublicBook(r.Context(), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// ListNotebooks 返回后台笔记本列表：GET /api/v1/admin/notebooks
func (h *Handler) ListNotebooks(w http.ResponseWriter, r *http.Request) {
	items, err := h.notebooks.ListAdmin(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, items)
}

type notebookSaveRequest struct {
	Title       string `json:"title"`
	Description string `json:"description"`
}

// CreateNotebook 新建笔记本：POST /api/v1/admin/notebooks
func (h *Handler) CreateNotebook(w http.ResponseWriter, r *http.Request) {
	var req notebookSaveRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.notebooks.Create(r.Context(), appnote.CreateNotebookInput{
		UserID:      ifmw.GetUserIDFromContext(r),
		Title:       req.Title,
		Description: req.Description,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

// UpdateNotebook 编辑笔记本：PUT /api/v1/admin/notebooks/{id}
func (h *Handler) UpdateNotebook(w http.ResponseWriter, r *http.Request) {
	var req notebookSaveRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.notebooks.Update(r.Context(), appnote.UpdateNotebookInput{
		NotebookID:  r.PathValue("id"),
		Title:       req.Title,
		Description: req.Description,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// DeleteNotebook 删除笔记本：DELETE /api/v1/admin/notebooks/{id}
func (h *Handler) DeleteNotebook(w http.ResponseWriter, r *http.Request) {
	if err := h.notebooks.Delete(r.Context(), r.PathValue("id")); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

type reorderIDsRequest struct {
	IDs []string `json:"ids"`
}

// ReorderNotebooks 调整笔记本侧栏排序：PUT /api/v1/admin/notebooks/order
func (h *Handler) ReorderNotebooks(w http.ResponseWriter, r *http.Request) {
	var req reorderIDsRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.notebooks.ReorderNotebooks(r.Context(), req.IDs); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

// ReorderNotebookNotes 调整笔记本内笔记顺序：PUT /api/v1/admin/notebooks/{id}/notes/order
func (h *Handler) ReorderNotebookNotes(w http.ResponseWriter, r *http.Request) {
	var req reorderIDsRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.notebooks.ReorderNotes(r.Context(), r.PathValue("id"), req.IDs); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}
