// Package diary 提供莫芙日记的 HTTP adapter。
package diary

import (
	"context"
	"net/http"
	"strconv"
	"strings"

	appdiary "violet-api/internal/application/diary"
	"violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
)

type diaryService interface {
	ListPublic(ctx context.Context, q appdiary.ListQuery) ([]appdiary.DiaryDTO, string, error)
	GetPublic(ctx context.Context, id string) (appdiary.DiaryDTO, error)
	Delete(ctx context.Context, id string) error
}

// Handler 莫芙日记公开与管理 HTTP 处理器。
type Handler struct {
	service diaryService
}

func NewHandler(service *appdiary.Service) *Handler { return &Handler{service: service} }

// ListPublic 公开日记流：GET /api/v1/diaries
func (h *Handler) ListPublic(w http.ResponseWriter, r *http.Request) {
	cursor, limit := response.ParseCursor(r)
	q := r.URL.Query()
	year, err := parseOptionalInt(q.Get("year"), "年份格式无效")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	month, err := parseOptionalInt(q.Get("month"), "月份格式无效")
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items, next, err := h.service.ListPublic(r.Context(), appdiary.ListQuery{
		Cursor: cursor,
		Limit:  limit,
		Year:   year,
		Month:  month,
		Mood:   q.Get("mood"),
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCursor(w, items, limit, next != "", next)
}

// GetPublic 单篇公开日记详情：GET /api/v1/diaries/{id}
func (h *Handler) GetPublic(w http.ResponseWriter, r *http.Request) {
	dto, err := h.service.GetPublic(r.Context(), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// AdminDelete 管理员删除日记：DELETE /api/v1/admin/diaries/{id}
func (h *Handler) AdminDelete(w http.ResponseWriter, r *http.Request) {
	if err := h.service.Delete(r.Context(), r.PathValue("id")); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

func parseOptionalInt(raw, errMsg string) (int, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 0, nil
	}
	v, err := strconv.Atoi(raw)
	if err != nil {
		return 0, shared.BadRequest(errMsg)
	}
	return v, nil
}
