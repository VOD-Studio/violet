// Package useradmin 提供 useradmin 模块的 HTTP handler。
package useradmin

import (
	"encoding/json"
	"net/http"

	domainshared "violet-api/internal/domain/shared"

	appuseradmin "violet-api/internal/application/useradmin"
	interfacesmw "violet-api/internal/interfaces/http/middleware"
	"violet-api/internal/interfaces/http/response"
)

// Handler 用户管理 HTTP handler
type Handler struct {
	svc *appuseradmin.Service
}

// NewHandler 构造用户管理 handler
func NewHandler(svc *appuseradmin.Service) *Handler {
	return &Handler{svc: svc}
}

func (h *Handler) operatorInfo(r *http.Request) (string, string, bool, string, string) {
	userID := interfacesmw.GetUserIDFromContext(r)
	role := interfacesmw.GetUserRoleFromContext(r)
	isRoot := interfacesmw.GetUserIsRootFromContext(r)
	ip := r.Header.Get("X-Real-IP")
	if ip == "" {
		ip = r.Header.Get("X-Forwarded-For")
	}
	if ip == "" {
		ip = r.RemoteAddr
	}
	return userID, role, isRoot, ip, r.Header.Get("User-Agent")
}

// ListUsers 用户列表
func (h *Handler) ListUsers(w http.ResponseWriter, r *http.Request) {
	isActive := parseBoolPtr(r.URL.Query().Get("is_active"))
	filter := appuseradmin.ListFilter{
		Role:     r.URL.Query().Get("role"),
		IsActive: isActive,
		Keyword:  r.URL.Query().Get("keyword"),
		// status=deleted 查看已注销用户；缺省仅活跃
		Status: r.URL.Query().Get("status"),
	}
	result, err := h.svc.List(r.Context(), filter, response.ParsePageQuery(r))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, result.Items, result.Page, result.Limit, result.Total)
}

// GetUserDetail 用户详情
func (h *Handler) GetUserDetail(w http.ResponseWriter, r *http.Request) {
	dto, err := h.svc.GetDetail(r.Context(), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// CreateUser 创建用户
func (h *Handler) CreateUser(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username    string `json:"username" validate:"required"`
		DisplayName string `json:"display_name" validate:"omitempty,max=32"`
		Email       string `json:"email" validate:"required,email"`
		Password    string `json:"password" validate:"required,min=6"`
		Role        string `json:"role"`
		IsActive    *bool  `json:"is_active"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	opID, opRole, opIsBuiltin, ip, ua := h.operatorInfo(r)
	active := true
	if req.IsActive != nil {
		active = *req.IsActive
	}
	role := req.Role
	if role == "" {
		role = "user"
	}
	dto, err := h.svc.Create(r.Context(), appuseradmin.CreateInput{
		Username: req.Username, DisplayName: req.DisplayName, Email: req.Email, Password: req.Password,
		Role: role, IsActive: active, IPAddress: ip, UserAgent: ua,
	}, opID, opRole, opIsBuiltin)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

// UpdateUser 更新用户
func (h *Handler) UpdateUser(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username    *string `json:"username"`
		DisplayName *string `json:"display_name"`
		Email       *string `json:"email"`
		Password    *string `json:"password"`
		Role        *string `json:"role"`
		IsActive    *bool   `json:"is_active"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	opID, opRole, opIsBuiltin, ip, ua := h.operatorInfo(r)
	dto, err := h.svc.Update(r.Context(), appuseradmin.UpdateInput{
		ID: r.PathValue("id"), Username: req.Username, DisplayName: req.DisplayName, Email: req.Email,
		Password: req.Password, Role: req.Role, IsActive: req.IsActive,
		IPAddress: ip, UserAgent: ua,
	}, opID, opRole, opIsBuiltin)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// DeleteUser 注销用户（软删除）
func (h *Handler) DeleteUser(w http.ResponseWriter, r *http.Request) {
	opID, opRole, opIsBuiltin, ip, ua := h.operatorInfo(r)
	if err := h.svc.Delete(r.Context(), r.PathValue("id"), opID, opRole, opIsBuiltin, ip, ua); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "用户已注销")
}

// RestoreUser 恢复注销用户
func (h *Handler) RestoreUser(w http.ResponseWriter, r *http.Request) {
	opID, opRole, opIsBuiltin, ip, ua := h.operatorInfo(r)
	dto, err := h.svc.Restore(r.Context(), r.PathValue("id"), opID, opRole, opIsBuiltin, ip, ua)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// MergeUsers 合并账号（secondary 内容归属迁入 primary 后删除 secondary）
func (h *Handler) MergeUsers(w http.ResponseWriter, r *http.Request) {
	var req struct {
		PrimaryID       string `json:"primary_id" validate:"required,uuid"`
		SecondaryID     string `json:"secondary_id" validate:"required,uuid"`
		ConfirmUsername string `json:"confirm_username" validate:"required"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if req.PrimaryID == "" || req.SecondaryID == "" || req.ConfirmUsername == "" {
		response.RespondError(w, r, domainshared.BadRequest("primary_id/secondary_id/confirm_username 均必填"))
		return
	}
	opID, opRole, opIsBuiltin, ip, ua := h.operatorInfo(r)
	dto, err := h.svc.MergeUsers(r.Context(), appuseradmin.MergeInput{
		PrimaryID: req.PrimaryID, SecondaryID: req.SecondaryID, ConfirmUsername: req.ConfirmUsername,
	}, opID, opRole, opIsBuiltin, ip, ua)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// UpdateUserRole 修改用户角色
func (h *Handler) UpdateUserRole(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Role string `json:"role" validate:"required"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	opID, opRole, opIsBuiltin, ip, ua := h.operatorInfo(r)
	if err := h.svc.UpdateUserRole(r.Context(), r.PathValue("id"), req.Role, opID, opRole, opIsBuiltin, ip, ua); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "用户角色已更新")
}

// UpdateUserStatus 修改用户状态
func (h *Handler) UpdateUserStatus(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IsActive bool `json:"is_active"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	opID, opRole, opIsBuiltin, ip, ua := h.operatorInfo(r)
	if err := h.svc.UpdateUserStatus(r.Context(), r.PathValue("id"), req.IsActive, opID, opRole, opIsBuiltin, ip, ua); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "用户状态已更新")
}

// RevokeSessions 让用户在所有设备上退出：POST /admin/users/{id}/revoke-sessions
func (h *Handler) RevokeSessions(w http.ResponseWriter, r *http.Request) {
	opID, _, opIsBuiltin, _, _ := h.operatorInfo(r)
	if err := h.svc.RevokeAllSessions(r.Context(), r.PathValue("id"), opID, opIsBuiltin); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "已退出所有设备")
}

// BatchUpdateStatus 批量启用/禁用
func (h *Handler) BatchUpdateStatus(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs      []string `json:"ids" validate:"required,min=1"`
		IsActive bool     `json:"is_active"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	opID, opRole, opIsBuiltin, ip, ua := h.operatorInfo(r)
	affected, err := h.svc.BatchUpdateStatus(r.Context(), req.IDs, req.IsActive, opID, opRole, opIsBuiltin, ip, ua)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, map[string]any{"affected": affected})
}

// BatchUpdateRole 批量修改角色
func (h *Handler) BatchUpdateRole(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs  []string `json:"ids" validate:"required,min=1"`
		Role string   `json:"role" validate:"required"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	opID, opRole, opIsBuiltin, ip, ua := h.operatorInfo(r)
	affected, err := h.svc.BatchUpdateRole(r.Context(), req.IDs, req.Role, opID, opRole, opIsBuiltin, ip, ua)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, map[string]any{"affected": affected})
}

func parseBoolPtr(s string) *bool {
	if s == "" {
		return nil
	}
	b := s == "true" || s == "1"
	return &b
}
