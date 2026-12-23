package routing

import "github.com/go-chi/chi/v5"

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
			r.Post("/confirmations/{id}", d.MofuBot.Decide)
		})
	})
}
