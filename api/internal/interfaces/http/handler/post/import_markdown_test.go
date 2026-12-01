package post

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestImportMarkdownRejectsInvalidEnvelope(t *testing.T) {
	h := newTestHandler()
	for _, tc := range []struct{ body, message string }{
		{`{"title":"只有元数据"}`, "content_md"},
		{`{"title":"缺少 HTML","content_md":""}`, "content_html"},
		{`{"slug":null}`, "slug"},
		{`{"tags":"Go"}`, "tags"},
		{`{"author_id":"其他人"}`, "author_id"},
		{`{"scheduled_at":"2030-01-01T00:00:00Z"}`, "scheduled_at"},
		{`{"title":"正文","content_md":"","content_html":""} {"status":"published"}`, "一个 JSON 对象"},
	} {
		w := httptest.NewRecorder()
		h.ImportMarkdown(w, httptest.NewRequest(http.MethodPost, "/admin/posts/import-markdown", strings.NewReader(tc.body)))
		require.Equal(t, http.StatusBadRequest, w.Code, tc.body)
		require.Contains(t, w.Body.String(), tc.message, tc.body)
	}
}
