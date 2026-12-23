package chat

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/upload"
)

func requireDownloadOnly(t *testing.T, header http.Header) {
	t.Helper()
	require.Equal(t, "application/octet-stream", header.Get("Content-Type"))
	require.True(t, strings.HasPrefix(header.Get("Content-Disposition"), "attachment; filename"), header.Get("Content-Disposition"))
	require.Equal(t, "nosniff", header.Get("X-Content-Type-Options"))
	require.Contains(t, header.Get("Content-Security-Policy"), "sandbox")
	require.Equal(t, "private, no-store", header.Get("Cache-Control"))
}

func TestDownloadChatFile(t *testing.T) {
	dir := t.TempDir()
	outside := filepath.Join(t.TempDir(), "secret.txt")
	require.NoError(t, os.WriteFile(outside, []byte("secret"), 0o600))
	require.NoError(t, os.Mkdir(filepath.Join(dir, "chat-file"), 0o755))
	path := filepath.Join(dir, "chat-file", "a.pdf")
	require.NoError(t, os.WriteFile(path, []byte("%PDF-1.7"), 0o600))
	require.NoError(t, os.Symlink(outside, filepath.Join(dir, "chat-file", "link.txt")))
	handler := NewHandler(nil).WithUploadDir(dir)

	get := func(stored string, findErr error) *httptest.ResponseRecorder {
		file, err := upload.NewFile(shared.NewID(), shared.NewID(), upload.PurposeChatFile, "报价\r\n\"单\".pdf", stored, "", 8, "application/pdf", "")
		require.NoError(t, err)
		router := chi.NewRouter()
		router.Get("/{conversationId}/{messageId}/{fileId}", func(w http.ResponseWriter, r *http.Request) {
			handler.download(w, r, func(_, _, _ shared.ID) (*upload.File, error) { return file, findErr })
		})
		rec := httptest.NewRecorder()
		id := shared.NewID().String()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/"+id+"/"+id+"/"+id, nil))
		return rec
	}
	rec := get(path, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, "%PDF-1.7", rec.Body.String())
	requireDownloadOnly(t, rec.Header())
	require.NotContains(t, rec.Header().Get("Content-Disposition"), "\n")

	require.Equal(t, http.StatusForbidden, get(path, shared.Forbidden("不是成员")).Code)
	for _, stored := range []string{outside, filepath.Join(dir, "chat-file", "link.txt"), filepath.Join(dir, "chat-file"), filepath.Join(dir, "chat-file", "gone.pdf")} {
		require.Equal(t, http.StatusNotFound, get(stored, nil).Code, stored)
	}
}

func TestLinkedFileNeedsLinks(t *testing.T) {
	router := chi.NewRouter()
	handler := NewHandler(nil)
	router.Get("/{conversationId}/{messageId}/{fileId}", handler.DownloadLinkedFile)
	id := shared.NewID().String()
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/"+id+"/"+id+"/"+id+"?sig=x", nil))
	require.Equal(t, http.StatusNotFound, rec.Code)
}

func TestProxyFederatedFile(t *testing.T) {
	content, status := "%PDF-1.7 正文", http.StatusOK
	sidecar := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer secret" || r.URL.Path != "/local/v1/media/f1@b.example" {
			t.Error(errors.New("请求没有发给边车的媒体接口"))
		}
		// 对端声明的类型不影响本站的响应头。
		w.Header().Set("Content-Type", "text/html")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(content))
	}))
	defer sidecar.Close()
	handler := NewHandler(nil)
	handler.WithFederation(&memoryFederationPrivacyStore{}, sidecar.URL, "secret", "a.example")
	get := func(name string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		handler.proxyFederatedFile(rec, httptest.NewRequest(http.MethodGet, "/", nil), v1.MediaItem{
			MediaID: "f1@b.example", URL: "http://169.254.169.254/latest", MimeType: appchat.FederationFileMIME, Alt: name,
		})
		return rec
	}
	rec := get("../合同.pdf")
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, content, rec.Body.String())
	requireDownloadOnly(t, rec.Header())

	content = "<html><script>"
	require.Equal(t, http.StatusBadRequest, get("合同.pdf").Code, "内容与文件名不符")
	status = http.StatusNotFound
	require.Equal(t, http.StatusBadGateway, get("合同.pdf").Code)
}
