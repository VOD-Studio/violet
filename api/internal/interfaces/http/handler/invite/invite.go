// Package invite 提供注册邀请链接的 HTTP 适配：后台生成、列表、撤销，注册页预检。
package invite

import (
	"encoding/json"
	"net/http"

	appinvite "violet-api/internal/application/invite"
	"violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
)

// Handler 邀请链接 handler。
type Handler struct{ svc *appinvite.Service }

func NewHandler(svc *appinvite.Service) *Handler { return &Handler{svc: svc} }

type createRequest struct {
	Role          string `json:"role"`
	MaxUses       *int   `json:"max_uses"`
	ExpiresInDays int    `json:"expires_in_days"`
	Note          string `json:"note"`
}

// Create POST /admin/invites
func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	var req createRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, shared.BadRequest("请求体格式错误"))
		return
	}
	dto, err := h.svc.Create(r.Context(), appinvite.CreateInput{
		Role: req.Role, MaxUses: req.MaxUses, ExpiresInDays: req.ExpiresInDays, Note: req.Note,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

// List GET /admin/invites
func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	page, err := h.svc.List(r.Context(), response.ParsePageQuery(r))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, page.Items, page.Page, page.Limit, page.Total)
}

// Revoke POST /admin/invites/{id}/revoke
func (h *Handler) Revoke(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.Revoke(r.Context(), r.PathValue("id")); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "邀请链接已撤销")
}

type previewRequest struct {
	Token string `json:"token"`
}

// Preview POST /auth/invites/preview：注册页打开邀请链接时校验，令牌放在请求体里不进访问日志。
func (h *Handler) Preview(w http.ResponseWriter, r *http.Request) {
	var req previewRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, shared.BadRequest("请求体格式错误"))
		return
	}
	dto, err := h.svc.Preview(r.Context(), req.Token)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}
