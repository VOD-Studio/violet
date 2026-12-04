// Package stats 提供 stats 模块的 HTTP handler。
package stats

import (
	"net/http"
	"strconv"

	appstats "violet-api/internal/application/stats"
	domainstats "violet-api/internal/domain/stats"
	"violet-api/internal/interfaces/http/response"
	"violet-api/internal/middleware"
)

// Handler 仪表盘统计 HTTP handler
type Handler struct {
	svc        *appstats.Service
	navigation *appstats.NavigationQuery
	overview   *appstats.OverviewQuery
}

// NewHandler 构造统计 handler
func NewHandler(svc *appstats.Service, navigation *appstats.NavigationQuery, overview *appstats.OverviewQuery) *Handler {
	return &Handler{svc: svc, navigation: navigation, overview: overview}
}

// GetDashboardStats 后台总览统计
func (h *Handler) GetDashboardStats(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	data, err := h.svc.GetDashboard(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, data)
}

// GetOverview 不接受客户端权限或日期范围，所有计数都来自同一服务端快照。
func (h *Handler) GetOverview(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	w.Header().Set("Cache-Control", "private, no-store")
	data, err := h.overview.Get(ctx, middleware.GetUserRole(ctx), middleware.GetUserIsRoot(ctx))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, data)
}

// GetNavigation 只从经认证的上下文传递操作者身份，查询串只能选择面板。
func (h *Handler) GetNavigation(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	data, err := h.navigation.Get(ctx, domainstats.NavigationSection(r.URL.Query().Get("section")),
		middleware.GetUserID(ctx), middleware.GetUserRole(ctx), middleware.GetUserIsRoot(ctx))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	response.RespondOK(w, data)
}

// GetViewTrends 浏览量趋势，days 查询参数指定日聚合窗口（7/30，默认 30）
func (h *Handler) GetViewTrends(w http.ResponseWriter, r *http.Request) {
	days := domainstats.DefaultTrendDays
	if v := r.URL.Query().Get("days"); v != "" {
		if d, err := strconv.Atoi(v); err == nil {
			days = d
		}
	}
	data, err := h.svc.GetViewTrends(r.Context(), days)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, data)
}

// GetPublicStats 公开只读统计（About 页站点生命体征用，无需鉴权）
func (h *Handler) GetPublicStats(w http.ResponseWriter, r *http.Request) {
	data, err := h.svc.GetPublic(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, data)
}
