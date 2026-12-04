package resumepdf

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainresume "violet-api/internal/domain/resume"
)

func TestLocalAvatarInlinerBlocksTraversalAndExternalURLs(t *testing.T) {
	dir := t.TempDir()
	// 最小合法 1x1 PNG
	pngBytes, err := base64.StdEncoding.DecodeString("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
	require.NoError(t, err)
	require.NoError(t, os.MkdirAll(filepath.Join(dir, "avatars"), 0o750))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "avatars", "me.png"), pngBytes, 0o640))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "avatars", "evil.html"), []byte("<html>no</html>"), 0o640))

	inliner := NewLocalAvatarInliner(dir, "/uploads/")
	ctx := context.Background()

	got := inliner.Inline(ctx, "/uploads/avatars/me.png?v=1")
	assert.True(t, strings.HasPrefix(got, "data:image/png;base64,"))

	assert.Empty(t, inliner.Inline(ctx, "https://evil.example/a.png"))
	assert.Empty(t, inliner.Inline(ctx, "http://169.254.169.254/latest/meta-data"))
	assert.Empty(t, inliner.Inline(ctx, "/uploads/../../etc/passwd"))
	assert.Empty(t, inliner.Inline(ctx, "/uploads/avatars/evil.html"))
}

func TestDiskStorageSaveReadDeleteAndRejectsTraversal(t *testing.T) {
	dir := t.TempDir()
	store := NewDiskStorage(dir)
	ctx := context.Background()

	require.NoError(t, store.Save(ctx, "ab/abcdef.pdf", []byte("%PDF-1.4 test")))
	data, err := store.Read(ctx, "ab/abcdef.pdf")
	require.NoError(t, err)
	assert.Equal(t, []byte("%PDF-1.4 test"), data)

	require.NoError(t, store.Delete(ctx, "ab/abcdef.pdf"))
	_, err = store.Read(ctx, "ab/abcdef.pdf")
	require.Error(t, err)

	assert.Error(t, store.Save(ctx, "../escape.pdf", []byte("bad")))
}

func TestClientRenderAndHealth(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/health":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true,"browser_connected":true,"active_jobs":0,"queued_jobs":0,"max_concurrent":2,"total_rendered":7,"rss_mb":120,"renderer_version":"1.2.3"}`))
		case "/internal/render":
			if r.Header.Get("Authorization") != "Bearer top-secret" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			w.Header().Set("Content-Type", "application/pdf")
			w.Header().Set("X-Resume-Page-Count", "2")
			w.Header().Set("X-Renderer-Version", "1.2.3")
			_, _ = w.Write([]byte("%PDF-1.4\nbody"))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client := NewClient(srv.URL, "top-secret", 10, "1.0.0")
	ctx := context.Background()

	health := client.Health(ctx)
	assert.True(t, health.Configured)
	assert.True(t, health.Healthy)
	assert.Equal(t, int64(7), health.TotalRendered)
	assert.Equal(t, "1.2.3", health.RendererVersion)

	res, err := client.Render(ctx, domainresume.PDFRenderPayload{
		Document:    domainresume.DefaultDocument("zh-CN"),
		TemplateID:  "classic-mono",
		ThemeConfig: domainresume.DefaultThemeConfig(),
		Locale:      "zh-CN",
	})
	require.NoError(t, err)
	assert.Equal(t, 2, res.PageCount)
	assert.True(t, strings.HasPrefix(string(res.Data), "%PDF-"))
}
