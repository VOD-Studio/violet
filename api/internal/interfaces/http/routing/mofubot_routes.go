package routing

import (
	"github.com/go-chi/chi/v5"

	"violet-api/internal/domain/permission"
	"violet-api/internal/middleware"
)

// registerMofuBotRoutes 注册聊天窗口所在页面使用的接口。
// MofuBot 服务端不调用这些接口：它的请求由网站主动领取。
func registerMofuBotRoutes(r chi.Router, d *Deps) {
	if d.MofuBot == nil {
		return
	}
	r.Route("/mofubot", func(r chi.Router) {
		r.Get("/", d.MofuBot.Embed)
		r.Group(func(r chi.Router) {
			r.Use(d.SessionAuth)
			r.Post("/identity", d.MofuBot.Identity)
			r.Get("/confirmations/{id}", d.MofuBot.Pending)
			r.Post("/confirmations/{id}", d.MofuBot.Decide)
			r.Get("/actions/{id}", d.MofuBot.GetActionCard)
			r.Post("/actions/{id}", d.MofuBot.SubmitActionCard)
			r.Get("/links", d.MofuBot.Links)
			r.Post("/links", d.MofuBot.StartLink)
			r.Delete("/links", d.MofuBot.RemoveLink)
		})
	})
}

// registerMofuBotAdminRoutes 注册网站后台管理 MofuBot 的接口。
// 进入 MofuBot 后台能查看全部对话、安装插件和下载数据，因此与系统维护使用同一权限。
func registerMofuBotAdminRoutes(r chi.Router, d *Deps) {
	if d.MofuBotAdmin == nil {
		return
	}
	r.Route("/mofubot", func(r chi.Router) {
		r.Use(middleware.RequirePermission(d.PermissionChecker, permission.SystemManage.String()))
		r.Get("/", d.MofuBotAdmin.Status)
		r.Post("/login", d.MofuBotAdmin.Login)
		r.Post("/model", d.MofuBotAdmin.UseSiteModel)
		r.Get("/account", d.MofuBotAdmin.Account)
		r.Patch("/account", d.MofuBotAdmin.UpdateAccount)
	})
}
