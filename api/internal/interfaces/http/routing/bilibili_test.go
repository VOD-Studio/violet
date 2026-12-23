package routing

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/alicebob/miniredis/v2"
	"github.com/go-chi/chi/v5"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"

	applp "violet-api/internal/application/linkpreview"
	linkpreviewhttp "violet-api/internal/interfaces/http/handler/linkpreview"
)

func TestBilibiliRequiresSessionBeforeResolving(t *testing.T) {
	d := fullRouterDeps()
	d.Redis = newRoutingTestRedis(t)
	d.LinkPreview = linkpreviewhttp.NewHandler(nil, applp.NewBilibiliService(nil, nil))
	d.SessionAuth = func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("X-Test-User") == "" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
	r := chi.NewRouter()
	registerLinkCardRoutes(r, d)
	for _, path := range []string{"/link-cards/bilibili?ref=invalid", "/link-cards/bilibili/related?id=invalid"} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		res := httptest.NewRecorder()
		r.ServeHTTP(res, req)
		require.Equal(t, http.StatusUnauthorized, res.Code)
		req.Header.Set("X-Test-User", "member")
		res = httptest.NewRecorder()
		r.ServeHTTP(res, req)
		require.Equal(t, http.StatusBadRequest, res.Code, res.Body.String())
	}
}

func newRoutingTestRedis(t *testing.T) *redis.Client {
	t.Helper()
	mr, err := miniredis.Run()
	require.NoError(t, err)
	t.Cleanup(mr.Close)
	return redis.NewClient(&redis.Options{Addr: mr.Addr()})
}
