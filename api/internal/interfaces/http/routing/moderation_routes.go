package routing

import (
	"github.com/go-chi/chi/v5"

	"violet-api/internal/domain/permission"
	"violet-api/internal/middleware"
)

func registerModerationAdminRoutes(r chi.Router, d *Deps) {
	if d.Moderation == nil {
		return
	}
	h := d.Moderation
	r.Route("/moderation", func(r chi.Router) {
		r.Group(func(r chi.Router) {
			r.Use(middleware.RequirePermission(d.PermissionChecker, permission.ModerationView.String()))
			r.Get("/policies", h.ListPolicies)
			r.Get("/terms", h.ListTerms)
			r.Get("/terms/export", h.ExportTerms)
			r.Get("/blacklist", h.ListBlacklist)
			r.Post("/test", h.TestEvaluate)
		})
		r.Group(func(r chi.Router) {
			r.Use(middleware.RequirePermission(d.PermissionChecker, permission.ModerationManage.String()))
			r.Put("/policies/{scene}", h.UpdatePolicy)
			r.Post("/terms", h.CreateTerm)
			r.Patch("/terms/{id}", h.UpdateTerm)
			r.Delete("/terms/{id}", h.DeleteTerm)
			r.Post("/terms/import", h.ImportTerms)
			r.Post("/terms/reset-builtin", h.ResetBuiltinTerms)
			r.Post("/blacklist", h.CreateBlacklist)
			r.Patch("/blacklist/{id}", h.UpdateBlacklist)
			r.Delete("/blacklist/{id}", h.DeleteBlacklist)
		})
	})
}
