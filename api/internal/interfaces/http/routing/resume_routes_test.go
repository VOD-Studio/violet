package routing

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/permission"
	resumehttp "violet-api/internal/interfaces/http/handler/resume"
	"violet-api/internal/middleware"
)

type stubResumePermChecker struct {
	allow bool
}

func (s stubResumePermChecker) HasPermission(string, bool, ...string) bool { return s.allow }

func TestResumeRoutesExposePublicWorkspaceAndAdminEndpoints(t *testing.T) {
	identity := func(next http.Handler) http.Handler { return next }

	public := chi.NewRouter()
	registerResumeRoutes(public, &Deps{
		SessionAuth:       identity,
		OptionalAuth:      identity,
		PermissionChecker: stubResumePermChecker{allow: true},
		Resume:            &resumehttp.Handler{},
	})
	routes := routeMethods(t, public)
	require.Contains(t, routes, "GET /resume")
	require.Contains(t, routes, "GET /resume/pdf")
	require.Contains(t, routes, "GET /users/{username}/resume")
	require.Contains(t, routes, "GET /users/{username}/resume/pdf")
	require.Contains(t, routes, "GET /resumes/shared/{token}")
	require.Contains(t, routes, "POST /resumes/shared/{token}/verify")
	require.Contains(t, routes, "GET /resumes/shared/{token}/pdf")
	require.Contains(t, routes, "GET /me/resumes/")
	require.Contains(t, routes, "GET /me/resumes/quota")
	require.Contains(t, routes, "POST /me/resumes/")
	require.Contains(t, routes, "POST /me/resumes/import")
	require.Contains(t, routes, "PUT /me/resumes/{id}")
	require.Contains(t, routes, "POST /me/resumes/{id}/publish")
	require.Contains(t, routes, "POST /me/resumes/{id}/primary")
	require.Contains(t, routes, "GET /me/resumes/{id}/revisions")
	require.Contains(t, routes, "GET /me/resumes/{id}/export")
	require.Contains(t, routes, "GET /me/resumes/{id}/pdf")
	require.Contains(t, routes, "GET /me/resumes/{id}/shares")
	require.Contains(t, routes, "POST /me/resumes/{id}/shares")
	require.Contains(t, routes, "PATCH /me/resumes/{id}/shares/{shareId}")
	require.Contains(t, routes, "DELETE /me/resumes/{id}/shares/{shareId}")

	admin := chi.NewRouter()
	registerAdminResumeRoutes(admin, &resumehttp.Handler{}, stubResumePermChecker{allow: true})
	adminRoutes := routeMethods(t, admin)
	require.Contains(t, adminRoutes, "GET /resumes/settings")
	require.Contains(t, adminRoutes, "PUT /resumes/settings")
	require.Contains(t, adminRoutes, "GET /resumes/public")
	require.Contains(t, adminRoutes, "GET /resumes/members/{userId}")
	require.Contains(t, adminRoutes, "GET /resumes/renderer-health")
	require.Contains(t, adminRoutes, "POST /resumes/renderer-restart")
	require.Contains(t, adminRoutes, "POST /resumes/{id}/unpublish")
}

func TestResumeRoutesBlockWorkspaceWhenSelfPermissionRevoked(t *testing.T) {
	injectRole := func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ctx := context.WithValue(r.Context(), middleware.UserIDKey, "11111111-1111-1111-1111-111111111111")
			ctx = context.WithValue(ctx, middleware.UserRoleKey, "user")
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}

	r := chi.NewRouter()
	registerResumeRoutes(r, &Deps{
		SessionAuth:       injectRole,
		OptionalAuth:      injectRole,
		PermissionChecker: stubResumePermChecker{allow: false},
		Resume:            &resumehttp.Handler{},
	})

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/me/resumes/", nil)
	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)

	assert.Equal(t, "resume:self", permission.ResumeSelf.String())
	assert.Equal(t, "resume:view", permission.ResumeView.String())
	assert.Equal(t, "resume:manage", permission.ResumeManage.String())
}

var _ middleware.PermissionChecker = stubResumePermChecker{}
