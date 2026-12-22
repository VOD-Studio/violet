package routing

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type errReadCloser struct{}

func (errReadCloser) Read([]byte) (int, error) { return 0, errors.New("read failed") }
func (errReadCloser) Close() error             { return nil }

func TestLimitMCPScraperCalls(t *testing.T) {
	cases := []struct {
		name       string
		method     string
		body       string
		expectHits int
	}{
		{
			name:       "scrape_url 触发抓取限流",
			method:     http.MethodPost,
			body:       `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"scrape_url","arguments":{"url":"https://example.com"}}}`,
			expectHits: 1,
		},
		{
			name:       "订阅写工具触发抓取限流",
			method:     http.MethodPost,
			body:       `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_subscription","arguments":{"feed_url":"https://example.com/rss"}}}`,
			expectHits: 1,
		},
		{
			name:       "JSON-RPC 批量请求中包含抓取工具时触发限流",
			method:     http.MethodPost,
			body:       `[{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_drafts"}},{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"scrape_url"}}]`,
			expectHits: 1,
		},
		{
			name:       "批量请求含非对象 params 条目时不会绕过抓取限流",
			method:     http.MethodPost,
			body:       `[{"jsonrpc":"2.0","id":1,"method":"ping","params":[]},{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"scrape_url"}}]`,
			expectHits: 1,
		},
		{
			name:       "批量请求含多条抓取调用时按实际条数扣减额度",
			method:     http.MethodPost,
			body:       `[{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"scrape_url"}},{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_subscription"}}]`,
			expectHits: 2,
		},
		{
			name:       "普通文章工具不消耗抓取限流额度",
			method:     http.MethodPost,
			body:       `{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"create_post","arguments":{"title":"hi"}}}`,
			expectHits: 0,
		},
		{
			name:       "tools/list 不触发抓取限流",
			method:     http.MethodPost,
			body:       `{"jsonrpc":"2.0","id":4,"method":"tools/list"}`,
			expectHits: 0,
		},
		{
			name:       "GET SSE 连接不触发抓取限流",
			method:     http.MethodGet,
			body:       "",
			expectHits: 0,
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
			assert.Equal(t, tc.expectHits, limitedHits)
		})
	}

	t.Run("批量请求超出限流配额时立刻返回 429 且不进入下游", func(t *testing.T) {
		remaining := 1
		quotaLimiter := func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if remaining <= 0 {
					w.WriteHeader(http.StatusTooManyRequests)
					return
				}
				remaining--
				next.ServeHTTP(w, r)
			})
		}
		downstreamCalled := false
		handler := limitMCPScraperCalls(quotaLimiter)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			downstreamCalled = true
			w.WriteHeader(http.StatusOK)
		}))
		body := `[{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"scrape_url"}},{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"scrape_url"}}]`
		req := httptest.NewRequest(http.MethodPost, "/api/v1/mcp", bytes.NewBufferString(body))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assert.Equal(t, http.StatusTooManyRequests, rec.Code)
		assert.False(t, downstreamCalled)
	})

	t.Run("请求体读取失败返回 400 且不放行下游", func(t *testing.T) {
		downstreamCalled := false
		handler := limitMCPScraperCalls(func(next http.Handler) http.Handler { return next })(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			downstreamCalled = true
			w.WriteHeader(http.StatusOK)
		}))
		req := httptest.NewRequest(http.MethodPost, "/api/v1/mcp", errReadCloser{})
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assert.Equal(t, http.StatusBadRequest, rec.Code)
		assert.False(t, downstreamCalled)
	})

	t.Run("超过检查上限的超大请求体返回 413 且不进入下游", func(t *testing.T) {
		downstreamCalled := false
		handler := limitMCPScraperCalls(func(next http.Handler) http.Handler { return next })(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			downstreamCalled = true
			w.WriteHeader(http.StatusOK)
		}))
		oversized := bytes.Repeat([]byte(" "), mcpScraperInspectLimit+1)
		req := httptest.NewRequest(http.MethodPost, "/api/v1/mcp", bytes.NewReader(oversized))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assert.Equal(t, http.StatusRequestEntityTooLarge, rec.Code)
		assert.False(t, downstreamCalled)
	})
}
