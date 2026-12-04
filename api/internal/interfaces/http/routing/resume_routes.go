package routing

import (
	"github.com/go-chi/chi/v5"

	"violet-api/internal/domain/permission"
	resumehttp "violet-api/internal/interfaces/http/handler/resume"
	"violet-api/internal/middleware"
)

// registerResumeRoutes 注册个人简历工作区与公开简历查看路由。
//
// - 个人工作区 /me/resumes/* 需要登录态与 resume:self 权限（默认授予所有注册用户，管理员可按角色收回）；
// - 公开只读入口 /resume 与 /users/{username}/resume 匿名可访问。
func registerResumeRoutes(v1 chi.Router, d *Deps) {
	if d.Resume == nil {
		return
	}
	v1.Get("/resume", d.Resume.GetSitePublic)
	v1.With(d.OptionalAuth, d.limit("resume-pdf-download", "GET /api/v1/resume/pdf")).
		Get("/resume/pdf", d.Resume.GetSitePublicPDF)
	v1.Get("/users/{username}/resume", d.Resume.GetUserPublic)
	v1.With(d.OptionalAuth, d.limit("resume-pdf-download", "GET /api/v1/users/{username}/resume/pdf")).
		Get("/users/{username}/resume/pdf", d.Resume.GetUserPublicPDF)
	v1.Get("/resumes/shared/{token}", d.Resume.GetSharedResume)
	v1.With(d.limit("resume-share-verify", "POST /api/v1/resumes/shared/{token}/verify")).
		Post("/resumes/shared/{token}/verify", d.Resume.VerifySharedPasscode)
	v1.With(d.OptionalAuth, d.limit("resume-pdf-download", "GET /api/v1/resumes/shared/{token}/pdf")).
		Get("/resumes/shared/{token}/pdf", d.Resume.GetSharedPDF)

	v1.Route("/me/resumes", func(r chi.Router) {
		r.Use(d.SessionAuth)
		r.Use(middleware.RequirePermission(d.PermissionChecker, permission.ResumeSelf.String()))
		r.Get("/", d.Resume.ListMine)
		r.Get("/quota", d.Resume.GetQuota)
		r.Post("/", d.Resume.Create)
		r.Post("/import", d.Resume.ImportJSON)
		r.Get("/{id}", d.Resume.GetMine)
		r.Put("/{id}", d.Resume.Save)
		r.Delete("/{id}", d.Resume.Delete)
		r.Post("/{id}/clone", d.Resume.Clone)
		r.Post("/{id}/publish", d.Resume.Publish)
		r.Post("/{id}/primary", d.Resume.SetPrimary)
		r.Get("/{id}/revisions", d.Resume.ListRevisions)
		r.Post("/{id}/revisions/{revId}/restore", d.Resume.RestoreRevision)
		r.Get("/{id}/export", d.Resume.ExportJSON)
		r.With(d.limit("resume-pdf-download", "GET /api/v1/me/resumes/{id}/pdf")).
			Get("/{id}/pdf", d.Resume.ExportMinePDF)
		r.Get("/{id}/shares", d.Resume.ListShares)
		r.Post("/{id}/shares", d.Resume.CreateShare)
		r.Patch("/{id}/shares/{shareId}", d.Resume.UpdateShare)
		r.Delete("/{id}/shares/{shareId}", d.Resume.RevokeShare)
	})
}

// registerAdminResumeRoutes 注册后台简历治理路由（配置站点 /resume 绑定、配额、渲染器健康与紧急下架）。
func registerAdminResumeRoutes(r chi.Router, resumeH *resumehttp.Handler, perm middleware.PermissionChecker) {
	if resumeH == nil {
		return
	}
	r.Route("/resumes", func(r chi.Router) {
		r.Group(func(r chi.Router) {
			r.Use(middleware.RequirePermission(perm, permission.ResumeView.String()))
			r.Get("/settings", resumeH.AdminGetSettings)
			r.Get("/public", resumeH.AdminListPublic)
			r.Get("/members/{userId}", resumeH.AdminGetMemberDetail)
			r.Get("/renderer-health", resumeH.AdminGetRendererHealth)
		})
		r.Group(func(r chi.Router) {
			r.Use(middleware.RequirePermission(perm, permission.ResumeManage.String()))
			r.Put("/settings", resumeH.AdminUpdateSettings)
			r.Post("/renderer-restart", resumeH.AdminRestartRenderer)
			r.Post("/{id}/unpublish", resumeH.AdminUnpublish)
		})
	})
}
