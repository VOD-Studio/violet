package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

func TestOnlyHashedFilesAreCachedForever(t *testing.T) {
	page := &fstest.MapFile{Data: []byte("x")}
	s := &Server{Deps: Deps{Assets: fstest.MapFS{"admin/index.html": page, "admin/files/app-1.js": page}}, mux: http.NewServeMux()}
	s.assetRoutes()
	const forever = "public, max-age=31536000, immutable"
	// 不存在的文件不能缓存，否则升级途中的一次 404 会留到一年后。
	for path, want := range map[string]string{"/admin/": "no-cache", "/admin/files/app-1.js": forever, "/admin/files/app-2.js": "", "/admin/files/": ""} {
		w := httptest.NewRecorder()
		s.mux.ServeHTTP(w, httptest.NewRequestWithContext(t.Context(), http.MethodGet, path, nil))
		if got := w.Header().Get("Cache-Control"); got != want {
			t.Errorf("%s 的缓存设置是 %q，期望 %q", path, got, want)
		}
	}
}
