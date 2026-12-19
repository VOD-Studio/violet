package routing

import "github.com/go-chi/chi/v5"

// registerDrawPresetPublicRoutes 注册抽签短链的创建与读取端点，供 /admin/draw 与 /draw 跨设备生成和还原配置。
// 写操作受 v1 全局 CSRF 中间件与按 IP 限流保护。
func registerDrawPresetPublicRoutes(r chi.Router, d *Deps) {
	if d.DrawPreset == nil {
		return
	}
	r.Route("/draw-presets", func(r chi.Router) {
		r.With(d.limit("draw-preset-create", "POST /api/v1/draw-presets")).Post("/", d.DrawPreset.Create)
		r.With(d.limit("draw-preset-read", "GET /api/v1/draw-presets/{code}")).Get("/{code}", d.DrawPreset.Get)
	})
}
