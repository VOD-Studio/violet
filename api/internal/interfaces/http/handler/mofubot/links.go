package mofubot

import (
	"encoding/json"
	"net/http"

	app "violet-api/internal/application/mofubot"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
	"violet-api/internal/middleware"
)

// Links 列出能绑定账号的聊天平台和自己已经绑定的，没有启用 MofuBot 时为空。GET /mofubot/links
func (h *Handler) Links(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if h.service == nil {
		response.RespondOK(w, []app.LinkChannel{})
		return
	}
	list, err := h.service.LinkChannels(r.Context(), middleware.GetUserID(r.Context()))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, list)
}

// StartLink 为当前用户开始一次绑定。POST /mofubot/links
func (h *Handler) StartLink(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var req struct {
		Channel string `json:"channel"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&req); err != nil || req.Channel == "" {
		response.RespondError(w, r, domainshared.BadRequest("需要 channel"))
		return
	}
	if h.service == nil {
		response.RespondError(w, r, domainshared.NotFound("这个聊天平台"))
		return
	}
	user, err := h.users.User(r.Context(), middleware.GetUserID(r.Context()))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	started, err := h.service.StartLink(r.Context(), *user, req.Channel)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, started)
}

// RemoveLink 解除当前用户的一个绑定。DELETE /mofubot/links
func (h *Handler) RemoveLink(w http.ResponseWriter, r *http.Request) {
	channel, person := r.URL.Query().Get("channel"), r.URL.Query().Get("person")
	if channel == "" || person == "" {
		response.RespondError(w, r, domainshared.BadRequest("需要 channel 和 person"))
		return
	}
	if h.service == nil {
		response.RespondError(w, r, domainshared.NotFound("这个聊天平台"))
		return
	}
	if err := h.service.RemoveLink(r.Context(), middleware.GetUserID(r.Context()), channel, person); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}
