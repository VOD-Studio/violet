package routing

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLimitMCPScraperCalls(t *testing.T) {
	cases := []struct {
		name          string
		method        string
		body          string
		expectLimited bool
	}{
		{
			name:          "scrape_url 触发抓取限流",
			method:        http.MethodPost,
			body:          `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"scrape_url","arguments":{"url":"https://example.com"}}}`,
			expectLimited: true,
		},
		{
			name:          "订阅写工具触发抓取限流",
			method:        http.MethodPost,
			body:          `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_subscription","arguments":{"feed_url":"https://example.com/rss"}}}`,
			expectLimited: true,
		},
		{
			name:          "JSON-RPC 批量请求中包含抓取工具时触发限流",
			method:        http.MethodPost,
			body:          `[{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_drafts"}},{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"scrape_url"}}]`,
			expectLimited: true,
		},
		{
			name:          "普通文章工具不消耗抓取限流额度",
			method:        http.MethodPost,
			body:          `{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"create_post","arguments":{"title":"hi"}}}`,
			expectLimited: false,
		},
		{
			name:          "tools/list 不触发抓取限流",
			method:        http.MethodPost,
			body:          `{"jsonrpc":"2.0","id":4,"method":"tools/list"}`,
			expectLimited: false,
		},
		{
			name:          "GET SSE 连接不触发抓取限流",
			method:        http.MethodGet,
			body:          "",
			expectLimited: false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			limitedHits := 0
			fakeLimiter := func(next http.Handler) http.Handler {
				return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					limitedHits++
					next.ServeHTTP(w, r)
				})
			}

			var receivedBody string
			downstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				b, err := io.ReadAll(r.Body)
				require.NoError(t, err)
				receivedBody = string(b)
				w.WriteHeader(http.StatusOK)
			})

			handler := limitMCPScraperCalls(fakeLimiter)(downstream)
			req := httptest.NewRequest(tc.method, "/api/v1/mcp", bytes.NewBufferString(tc.body))
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)

			assert.Equal(t, http.StatusOK, rec.Code)
			assert.Equal(t, tc.body, receivedBody, "下游必须收到完整未截断的原始请求体")
			if tc.expectLimited {
				assert.Equal(t, 1, limitedHits)
			} else {
				assert.Equal(t, 0, limitedHits)
			}
		})
	}
}
