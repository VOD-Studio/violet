// Package gallery 提供图集工作稿的 HTTP adapter。
package gallery

import (
	"context"
	"encoding/json"
	"net/http"

	appgallery "violet-api/internal/application/gallery"
	domaingallery "violet-api/internal/domain/gallery"
	"violet-api/internal/domain/shared"
	ifmw "violet-api/internal/interfaces/http/middleware"
	"violet-api/internal/interfaces/http/response"
)

type galleryService interface {
	CreateDraft(ctx context.Context, userID string) (appgallery.GalleryDetailDTO, error)
	ListForEditor(ctx context.Context, query appgallery.ListQuery) ([]appgallery.GallerySummaryDTO, int64, error)
	GetForEditor(ctx context.Context, galleryID string) (appgallery.GalleryDetailDTO, error)
	Save(ctx context.Context, input appgallery.SaveInput) (appgallery.GalleryDetailDTO, error)
	Publish(ctx context.Context, input appgallery.PublishInput) (appgallery.GalleryDetailDTO, error)
	Unpublish(ctx context.Context, input appgallery.VersionInput) (appgallery.GalleryDetailDTO, error)
	Delete(ctx context.Context, input appgallery.VersionInput) error
	BrowsePublished(ctx context.Context, cursor string, limit int) ([]appgallery.PublicGalleryDTO, string, error)
	SearchPublished(ctx context.Context, keyword string, limit int) ([]appgallery.PublicGalleryDTO, error)
	PublishedSummary(ctx context.Context) (appgallery.PublicGallerySummaryDTO, error)
	GetPublished(ctx context.Context, slug string) (appgallery.PublicGalleryDTO, error)
}

type Handler struct {
	service galleryService
}

func NewHandler(service *appgallery.Service) *Handler { return &Handler{service: service} }

func (h *Handler) CreateDraft(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.CreateDraft(r.Context(), ifmw.GetUserIDFromContext(r))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

func (h *Handler) ListForEditor(w http.ResponseWriter, r *http.Request) {
	page, limit := response.ParsePaging(r)
	items, total, err := h.service.ListForEditor(r.Context(), appgallery.ListQuery{
		Author:     r.URL.Query().Get("author"),
		Status:     r.URL.Query().Get("status"),
		Visibility: r.URL.Query().Get("visibility"),
		Page:       page,
		Limit:      limit,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, items, page, limit, total)
}

func (h *Handler) GetForEditor(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.GetForEditor(r.Context(), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

type saveItemRequest struct {
	FileID          string `json:"file_id"`
	Caption         string `json:"caption"`
	AltTextOverride string `json:"alt_text_override"`
}

// saveRequest 使用指针区分“完整文档中的空值”与“字段缺失”。
type saveRequest struct {
	ExpectedVersion *int64             `json:"expected_version"`
	Title           *string            `json:"title"`
	Summary         *string            `json:"summary"`
	Location        string             `json:"location"`
	Items           *[]saveItemRequest `json:"items"`
}

func (h *Handler) Save(w http.ResponseWriter, r *http.Request) {
	var req saveRequest
	decoder := json.NewDecoder(r.Body)
	if err := decoder.Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if req.ExpectedVersion == nil || req.Title == nil || req.Summary == nil || req.Items == nil {
		response.RespondError(w, r, shared.BadRequest("保存请求必须包含 expected_version、title、summary 和 items"))
		return
	}
	if *req.ExpectedVersion < 1 {
		response.RespondError(w, r, shared.BadRequest("expected_version 必须大于 0"))
		return
	}
	if len(*req.Items) > domaingallery.MaxItems {
		response.RespondError(w, r, shared.BadRequest("图集最多包含 50 张图片"))
		return
	}
	items := make([]appgallery.SaveItemInput, 0, len(*req.Items))
	for _, item := range *req.Items {
		items = append(items, appgallery.SaveItemInput{
			FileID: item.FileID, Caption: item.Caption, AltTextOverride: item.AltTextOverride,
		})
	}
	dto, err := h.service.Save(r.Context(), appgallery.SaveInput{
		UserID: ifmw.GetUserIDFromContext(r), GalleryID: r.PathValue("id"),
		ExpectedVersion: *req.ExpectedVersion, Title: *req.Title, Summary: *req.Summary, Location: req.Location, Items: items,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

type versionRequest struct {
	ExpectedVersion *int64 `json:"expected_version"`
}

func (h *Handler) Publish(w http.ResponseWriter, r *http.Request) {
	expectedVersion, ok := decodeVersionRequest(w, r)
	if !ok {
		return
	}
	dto, err := h.service.Publish(r.Context(), appgallery.PublishInput{
		UserID:          ifmw.GetUserIDFromContext(r),
		GalleryID:       r.PathValue("id"),
		ExpectedVersion: expectedVersion,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) Unpublish(w http.ResponseWriter, r *http.Request) {
	expectedVersion, ok := decodeVersionRequest(w, r)
	if !ok {
		return
	}
	dto, err := h.service.Unpublish(r.Context(), appgallery.VersionInput{
		UserID:          ifmw.GetUserIDFromContext(r),
		GalleryID:       r.PathValue("id"),
		ExpectedVersion: expectedVersion,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	expectedVersion, ok := decodeVersionRequest(w, r)
	if !ok {
		return
	}
	if err := h.service.Delete(r.Context(), appgallery.VersionInput{
		UserID:          ifmw.GetUserIDFromContext(r),
		GalleryID:       r.PathValue("id"),
		ExpectedVersion: expectedVersion,
	}); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

func decodeVersionRequest(w http.ResponseWriter, r *http.Request) (int64, bool) {
	var req versionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return 0, false
	}
	if req.ExpectedVersion == nil || *req.ExpectedVersion < 1 {
		response.RespondError(w, r, shared.BadRequest("expected_version 必须大于 0"))
		return 0, false
	}
	return *req.ExpectedVersion, true
}

func (h *Handler) PublishedSummary(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.PublishedSummary(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) BrowsePublished(w http.ResponseWriter, r *http.Request) {
	cursor, limit := response.ParseCursor(r)
	if limit > 50 {
		limit = 50
	}
	items, nextCursor, err := h.service.BrowsePublished(r.Context(), cursor, limit)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCursor(w, items, limit, nextCursor != "", nextCursor)
}

// SearchPublished 公开搜索图集：GET /galleries/search?q=&limit=
func (h *Handler) SearchPublished(w http.ResponseWriter, r *http.Request) {
	_, limit := response.ParseCursor(r)
	items, err := h.service.SearchPublished(r.Context(), r.URL.Query().Get("q"), limit)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, items)
}

func (h *Handler) GetPublished(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.GetPublished(r.Context(), r.PathValue("slug"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}
