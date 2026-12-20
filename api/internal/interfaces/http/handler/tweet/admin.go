package tweet

import (
	"encoding/json"
	"net/http"
	"strings"

	"violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
)

// Pinned 当前置顶推文（公开）：GET /tweets/pinned，没有置顶时 data 为 null。
func (h *Handler) Pinned(w http.ResponseWriter, r *http.Request) {
	dto, err := h.svc.Pinned(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// AdminList 后台推文列表：GET /admin/tweets?tab=&keyword=&page=&limit=
func (h *Handler) AdminList(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	page, err := h.svc.AdminList(r.Context(), query.Get("tab"), query.Get("keyword"), response.ParsePageQuery(r))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, page.Items, page.Page, page.Limit, page.Total)
}

// AdminCounts 后台推文分组数量：GET /admin/tweets/counts?keyword=
func (h *Handler) AdminCounts(w http.ResponseWriter, r *http.Request) {
	counts, err := h.svc.AdminCounts(r.Context(), strings.TrimSpace(r.URL.Query().Get("keyword")))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, counts)
}

// Pin 置顶：PUT /admin/tweets/{id}/pin
func (h *Handler) Pin(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.Pin(r.Context(), r.PathValue("id")); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "已置顶")
}

// Unpin 取消置顶：DELETE /admin/tweets/{id}/pin
func (h *Handler) Unpin(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.Unpin(r.Context(), r.PathValue("id")); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "已取消置顶")
}

type bulkTweetsRequest struct {
	IDs []string `json:"ids"`
}

// BulkResult 批量操作实际生效的条数。
type BulkResult struct {
	Affected int `json:"affected"`
}

func decodeBulk(r *http.Request) ([]string, error) {
	var req bulkTweetsRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		return nil, shared.BadRequest("请求体格式错误")
	}
	return req.IDs, nil
}

func (h *Handler) bulk(w http.ResponseWriter, r *http.Request, run func([]string) (int, error)) {
	ids, err := decodeBulk(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	n, err := run(ids)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, BulkResult{Affected: n})
}

// Hide 批量隐藏：POST /admin/tweets/hide
func (h *Handler) Hide(w http.ResponseWriter, r *http.Request) {
	h.bulk(w, r, func(ids []string) (int, error) { return h.svc.SetHidden(r.Context(), ids, true) })
}

// Restore 批量恢复显示：POST /admin/tweets/restore
func (h *Handler) Restore(w http.ResponseWriter, r *http.Request) {
	h.bulk(w, r, func(ids []string) (int, error) { return h.svc.SetHidden(r.Context(), ids, false) })
}

// BulkDelete 批量删除：POST /admin/tweets/delete
func (h *Handler) BulkDelete(w http.ResponseWriter, r *http.Request) {
	h.bulk(w, r, func(ids []string) (int, error) { return h.svc.BulkDelete(r.Context(), ids) })
}
