// Package drawpreset 提供抽签短链预设的创建与匿名读取 HTTP handler。
package drawpreset

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"

	appdrawpreset "violet-api/internal/application/drawpreset"
	domaindrawpreset "violet-api/internal/domain/drawpreset"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
)

const maxCreateBodyBytes = domaindrawpreset.MaxPayloadBytes + 1024

var errBadBody = domainshared.BadRequest("请求体格式错误")

// Handler 抽签短链预设 HTTP handler。
type Handler struct {
	svc *appdrawpreset.Service
}

// NewHandler 构造抽签短链预设 handler。
func NewHandler(svc *appdrawpreset.Service) *Handler {
	return &Handler{svc: svc}
}

type createRequest struct {
	// Payload 完整抽签配置 JSON 对象快照
	Payload json.RawMessage `json:"payload"`
}

// Create 生成新的抽签短链预设（受 CSRF 与按 IP 限流保护）。
func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	var req createRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxCreateBodyBytes)).Decode(&req); err != nil {
		response.RespondError(w, r, errBadBody)
		return
	}
	out, err := h.svc.Create(r.Context(), req.Payload)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	response.RespondCreated(w, out)
}

// Get 公开按短链码读取抽签预设，供 /draw/{code} 跨设备还原配置。
func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	code := chi.URLParam(r, "code")
	out, err := h.svc.Get(r.Context(), code)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	response.RespondOK(w, out)
}
