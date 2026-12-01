// Package middleware 提供 HTTP 中间件，处理认证、日志、限流等横切关注点
package middleware

import (
	"net/http"
	"strings"
	"time"

	"github.com/rs/zerolog/log"
)

// responseWriter 包装 http.ResponseWriter 以捕获状态码
type responseWriter struct {
	http.ResponseWriter
	// statusCode HTTP 响应状态码
	statusCode int
}

// WriteHeader 重写 WriteHeader 方法，记录状态码
func (rw *responseWriter) WriteHeader(code int) {
	rw.statusCode = code
	rw.ResponseWriter.WriteHeader(code)
}

// Flush 转发到底层 ResponseWriter，使包装后的 writer 满足 http.Flusher 接口。
//
// 必要性：SSE 端点（如 code-runner/stream）会对 ResponseWriter 做
// w.(http.Flusher) 类型断言。若不经此转发，logger 中间件包装后下游拿到的是
// *responseWriter，未实现 Flusher，断言失败导致 SSE 端点返回 500。
func (rw *responseWriter) Flush() {
	if f, ok := rw.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

// Unwrap 让 http.ResponseController 取到底层 writer；WebSocket 升级依赖它 Hijack 连接。
func (rw *responseWriter) Unwrap() http.ResponseWriter {
	return rw.ResponseWriter
}

// RequestLogger 复用请求日志的起止时刻；Observe 为 nil 时只记录日志。
type RequestLogger struct {
	Observe func(time.Time, time.Duration)
}

// Middleware 在下游返回后记业务接口耗时，不让探活、观测端点本身或长连接稀释窗口。
func (l RequestLogger) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// 记录请求开始时间
		start := time.Now()

		// 包装 ResponseWriter 以捕获状态码
		wrapped := &responseWriter{
			ResponseWriter: w,
			statusCode:     http.StatusOK,
		}
		var observedHeaders http.Header
		if l.Observe != nil && strings.HasPrefix(r.URL.Path, "/api/v1/") &&
			r.URL.Path != "/api/v1/admin/system/http-overview" && r.Method != http.MethodConnect &&
			r.Header.Get("Upgrade") == "" {
			// 写出后才调用 net/http 的 Header 可能复制整个响应头；提前保留引用即可读到 SSE 类型。
			observedHeaders = w.Header()
		}

		// 将请求传递给下一个处理器
		next.ServeHTTP(wrapped, r)

		// 计算请求处理耗时
		finished := time.Now()
		duration := finished.Sub(start)
		if observedHeaders != nil && wrapped.statusCode != http.StatusSwitchingProtocols {
			mediaType, _, _ := strings.Cut(observedHeaders.Get("Content-Type"), ";")
			if !strings.EqualFold(strings.TrimSpace(mediaType), "text/event-stream") {
				l.Observe(finished, duration)
			}
		}

		// 根据状态码调整日志级别
		logger := log.Info()
		if wrapped.statusCode >= 500 {
			logger = log.Error()
		} else if wrapped.statusCode >= 400 {
			logger = log.Warn()
		}

		// 输出请求日志（携带 request_id 用于跨层链路追踪）
		logger.
			Str("request_id", GetRequestID(r)).
			Str("method", r.Method).
			Str("path", r.URL.Path).
			Str("ip", getClientIP(r)).
			Int("status", wrapped.statusCode).
			Dur("duration", duration).
			Msg("HTTP 请求")
	})
}
