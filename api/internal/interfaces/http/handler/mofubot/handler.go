// Package mofubot 提供聊天窗口所在页面需要的接口：嵌入信息、用户身份与操作确认。
package mofubot

import (
	"context"
	"encoding/json"
	"net/http"

	app "violet-api/internal/application/mofubot"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
	"violet-api/internal/middleware"
)

// UserReader 按编号读取签发身份所需的用户资料。
type UserReader interface {
	User(ctx context.Context, id string) (*app.User, error)
}

type Handler struct {
	service *app.Service
	users   UserReader
	checker middleware.PermissionChecker
}

// NewHandler service 为 nil 表示没有启用 MofuBot，此时只会返回空的嵌入信息。
func NewHandler(service *app.Service, users UserReader, checker middleware.PermissionChecker) *Handler {
	return &Handler{service: service, users: users, checker: checker}
}

// Embed 返回加载聊天窗口所需的信息，未启用或尚未连接时 data 为 null。GET /mofubot
func (h *Handler) Embed(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if h.service == nil {
		response.RespondOK(w, nil)
		return
	}
	if embed := h.service.Embed(); embed != nil {
		response.RespondOK(w, embed)
		return
	}
	response.RespondOK(w, nil)
}

// Identity 为当前登录会话签发短期身份。POST /mofubot/identity
func (h *Handler) Identity(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if h.service == nil {
		response.RespondError(w, r, domainshared.NotFound("没有启用 MofuBot"))
		return
	}
	ctx := r.Context()
	user, err := h.users.User(ctx, middleware.GetUserID(ctx))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	user.Admin = h.checker.HasPermission(middleware.GetUserRole(ctx), middleware.GetUserIsRoot(ctx), "admin:access")
	token, err := h.service.SignIdentity(ctx, *user, middleware.GetSessionID(ctx), middleware.GetClientIPFromContext(ctx), r.UserAgent())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, map[string]string{"token": token})
}

// Pending 返回等待当前用户确认的操作，用于在聊天室里显示确认卡片。GET /mofubot/confirmations/{id}
func (h *Handler) Pending(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if h.service == nil {
		response.RespondError(w, r, domainshared.NotFound("没有启用 MofuBot"))
		return
	}
	ctx := r.Context()
	pending, err := h.service.Pending(ctx, r.PathValue("id"),
		middleware.GetUserID(ctx), middleware.GetSessionID(ctx), middleware.GetClientIPFromContext(ctx), r.UserAgent())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, pending)
}

// Decide 处理用户对一次操作的决定，只有发起操作的用户本人可以调用。POST /mofubot/confirmations/{id}
func (h *Handler) Decide(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Approve *bool `json:"approve"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&req); err != nil || req.Approve == nil {
		response.RespondError(w, r, domainshared.BadRequest("需要 approve"))
		return
	}
	if h.service == nil {
		response.RespondError(w, r, domainshared.NotFound("没有启用 MofuBot"))
		return
	}
	ctx := r.Context()
	result, ok, err := h.service.Decide(ctx, r.PathValue("id"), *req.Approve,
		middleware.GetUserID(ctx), middleware.GetSessionID(ctx), middleware.GetClientIPFromContext(ctx), r.UserAgent())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if !ok {
		response.RespondError(w, r, domainshared.NotFound("这次确认已过期或已处理"))
		return
	}
	message := ""
	if result.Error != nil {
		message = result.Error.Message
	}
	response.RespondOK(w, map[string]string{"status": result.Status, "message": message})
}

// GetActionCard 读取当前用户在私聊中收到的交互卡片。GET /mofubot/actions/{id}
func (h *Handler) GetActionCard(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if h.service == nil {
		response.RespondError(w, r, domainshared.NotFound("没有启用 MofuBot"))
		return
	}
	card, err := h.service.GetActionCard(r.Context(), r.PathValue("id"), middleware.GetUserID(r.Context()))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, card)
}

// SubmitActionCard 提交当前用户在私聊交互卡片上的选择。POST /mofubot/actions/{id}
func (h *Handler) SubmitActionCard(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if h.service == nil {
		response.RespondError(w, r, domainshared.NotFound("没有启用 MofuBot"))
		return
	}
	var req app.SubmitActionCardInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&req); err != nil {
		response.RespondError(w, r, domainshared.BadRequest("请求体格式不正确"))
		return
	}
	card, err := h.service.SubmitActionCard(r.Context(), r.PathValue("id"), middleware.GetUserID(r.Context()), req)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, card)
}
