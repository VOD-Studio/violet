package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

// TestLogger_PreservesFlusher 防回归：Logger 中间件包装的 ResponseWriter
// 必须仍满足 http.Flusher，否则下游 SSE 端点（如 code-runner/stream）的
// w.(http.Flusher) 断言会失败并返回 500。
func TestLogger_PreservesFlusher(t *testing.T) {
	var sawFlusher bool
	h := RequestLogger{}.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, ok := w.(http.Flusher)
		sawFlusher = ok
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	assert.True(t, sawFlusher, "经过 Logger 包装后 ResponseWriter 仍应满足 http.Flusher")
}

// TestLogger_CapturesStatusCode 校验 Logger 仍正确捕获下游写入的状态码。
func TestLogger_CapturesStatusCode(t *testing.T) {
	for _, tc := range []struct {
		name string
		code int
	}{
		{"200", http.StatusOK},
		{"404", http.StatusNotFound},
		{"500", http.StatusInternalServerError},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := RequestLogger{}.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.code)
			}))

			req := httptest.NewRequest(http.MethodGet, "/", nil)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)

			assert.Equal(t, tc.code, rec.Code)
		})
	}
}

// TestResponseWriter_Flush_DelegatesToUnderlying 校验 Flush 转发到底层 Flusher；
// 底层不实现 Flusher 时不 panic（静默跳过）。
func TestResponseWriter_Flush_DelegatesToUnderlying(t *testing.T) {
	t.Run("底层实现 Flusher 时转发", func(t *testing.T) {
		rec := httptest.NewRecorder()
		var w http.ResponseWriter = &responseWriter{ResponseWriter: rec}
		f, ok := w.(http.Flusher)
		assert.True(t, ok)

		// 不应 panic，且底层 recorder 的 Flushed 被置位
		assert.NotPanics(t, func() { f.Flush() })
		assert.True(t, rec.Flushed)
	})

	t.Run("底层不实现 Flusher 时不 panic", func(t *testing.T) {
		var w http.ResponseWriter = &responseWriter{ResponseWriter: nilFlusherlessWriter{}}
		f, ok := w.(http.Flusher)
		assert.True(t, ok)
		assert.NotPanics(t, func() { f.Flush() })
	})
}

// TestLogger_AllowsHijack 防回归：WebSocket 升级经 http.ResponseController 劫持连接，
// Logger 包装后必须仍能通过 Unwrap 取到底层 Hijacker。
func TestLogger_AllowsHijack(t *testing.T) {
	hijacked := make(chan error, 1)
	srv := httptest.NewServer(RequestLogger{}.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, _, err := http.NewResponseController(w).Hijack()
		if err == nil {
			_ = conn.Close()
		}
		hijacked <- err
	})))
	defer srv.Close()

	resp, err := http.Get(srv.URL)
	if err == nil {
		_ = resp.Body.Close()
	}
	assert.NoError(t, <-hijacked)
}

// nilFlusherlessWriter 一个既不是 Flusher、也不写任何东西的最小 ResponseWriter，
// 仅用于覆盖 Flush 转发的「底层不支持」分支。
type nilFlusherlessWriter struct{}

func (nilFlusherlessWriter) Header() http.Header       { return http.Header{} }
func (nilFlusherlessWriter) Write([]byte) (int, error) { return 0, nil }
func (nilFlusherlessWriter) WriteHeader(int)           {}

func TestRequestLoggerObservesCompletedAPICallsOnly(t *testing.T) {
	for _, tc := range []struct {
		path, mediaType, upgrade string
		status                   int
		observed                 bool
	}{
		{"/api/v1/posts/", "application/json", "", 200, true},
		{"/api/v1/admin/posts", "application/json", "", 503, true},
		{"/api/v1/chat/stream", "text/event-stream; charset=utf-8", "", 200, false},
		{"/api/v1/presence/ingest", "", "websocket", 101, false},
		{"/api/v1/presence/ingest", "", "", 101, false},
		{"/api/health", "application/json", "", 200, false},
		{"/api/v1/admin/system/http-overview", "application/json", "", 200, false},
		{"/uploads/file", "image/png", "", 200, false},
	} {
		t.Run(tc.path, func(t *testing.T) {
			var observed bool
			var started, finishedHandler time.Time
			logger := RequestLogger{Observe: func(at time.Time, duration time.Duration) {
				observed = true
				assert.False(t, finishedHandler.IsZero())
				assert.False(t, at.Before(finishedHandler))
				assert.GreaterOrEqual(t, duration, finishedHandler.Sub(started))
			}}
			handler := logger.Middleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				started = time.Now()
				w.Header().Set("Content-Type", tc.mediaType)
				w.WriteHeader(tc.status)
				finishedHandler = time.Now()
			}))
			req := httptest.NewRequest(http.MethodGet, tc.path, nil)
			if tc.upgrade != "" {
				req.Header.Set("Upgrade", tc.upgrade)
			}
			handler.ServeHTTP(httptest.NewRecorder(), req)
			assert.Equal(t, tc.observed, observed)
		})
	}
}
