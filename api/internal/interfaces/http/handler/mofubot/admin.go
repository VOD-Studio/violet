package mofubot

import (
	"net/http"

	"github.com/rs/zerolog/log"

	app "violet-api/internal/application/mofubot"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
	"violet-api/internal/middleware"
)

// AdminHandler 网站后台管理 MofuBot 的接口。
type AdminHandler struct{ admin *app.Admin }

// NewAdminHandler admin 为 nil 表示没有启用 MofuBot。
func NewAdminHandler(admin *app.Admin) *AdminHandler { return &AdminHandler{admin} }

func (h *AdminHandler) enabled(w http.ResponseWriter, r *http.Request) bool {
	w.Header().Set("Cache-Control", "no-store")
	if h.admin == nil {
		response.RespondError(w, r, domainshared.NotFound("没有启用 MofuBot"))
		return false
	}
	return true
}

// Status 返回配置进度，没有后台凭据时 data 为 null。GET /admin/mofubot
func (h *AdminHandler) Status(w http.ResponseWriter, r *http.Request) {
	if !h.enabled(w, r) {
		return
	}
	status, err := h.admin.Status(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if status == nil {
		response.RespondOK(w, nil)
		return
	}
	response.RespondOK(w, status)
}

// Login 签发打开 MofuBot 后台的一次性地址。POST /admin/mofubot/login
func (h *AdminHandler) Login(w http.ResponseWriter, r *http.Request) {
	if !h.enabled(w, r) {
		return
	}
	address, err := h.admin.LoginURL(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	log.Info().Str("user_id", middleware.GetUserID(r.Context())).Msg("管理员打开 MofuBot 后台")
	response.RespondCreated(w, map[string]string{"url": address})
}

// UseSiteModel 让 MofuBot 沿用站点的 LLM 设置。POST /admin/mofubot/model
func (h *AdminHandler) UseSiteModel(w http.ResponseWriter, r *http.Request) {
	if !h.enabled(w, r) {
		return
	}
	if err := h.admin.UseSiteModel(r.Context()); err != nil {
		response.RespondError(w, r, err)
		return
	}
	log.Info().Str("user_id", middleware.GetUserID(r.Context())).Msg("MofuBot 沿用站点的 LLM 设置")
	response.RespondOK(w, map[string]bool{"chat_configured": true})
}
