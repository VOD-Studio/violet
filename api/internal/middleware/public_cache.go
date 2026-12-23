package middleware

import (
	"bytes"
	"compress/gzip"
	"container/list"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/sync/singleflight"
)

const (
	defaultPublicCacheTTL           = 30 * time.Second
	defaultPublicCacheMaxBytes      = 32 << 20 // 32 MiB
	defaultPublicCacheMaxEntryBytes = 2 << 20  // 2 MiB
	defaultPublicCacheMaxEntries    = 512
	defaultPublicCacheControl       = "public, max-age=15, stale-while-revalidate=60"
	minGzipBytes                    = 512
	singleflightTimeout             = 15 * time.Second
)

// PublicResponseCacheConfig 配置公开只读接口的内存响应缓存。
type PublicResponseCacheConfig struct {
	// TTL 缓存条目新鲜期；默认 30s。
	TTL time.Duration
	// MaxBytes 缓存总字节上限（含原始与预压缩副本）；默认 32 MiB。
	MaxBytes int
	// MaxEntryBytes 单条响应体上限，超出后直接透传不缓存；默认 2 MiB。
	MaxEntryBytes int
	// MaxEntries 最多保留的缓存键数量；默认 512。
	MaxEntries int
	// CacheControl 下游未设置 Cache-Control 时附加的公开缓存头。
	CacheControl string
	// Now 时钟函数；留空时使用 time.Now，便于单元测试控制时间。
	Now func() time.Time
	// OnInvalidate 缓存清空后调用，表示公开内容可能已经变化；不能阻塞。
	OnInvalidate func()
}

type cachedPublicResponse struct {
	key          string
	status       int
	contentType  string
	cacheControl string
	etag         string
	extraHeaders http.Header
	rawBody      []byte
	gzipBody     []byte
	sizeBytes    int
	expiresAt    time.Time
}

type capturedResponse struct {
	status    int
	headers   http.Header
	body      []byte
	overflow  bool
	cacheable bool
	entry     *cachedPublicResponse
}

// PublicResponseCache 面向公开匿名只读 GET 接口的进程内单飞预压缩缓存。
//
// 仅应挂载在无鉴权、对所有访客输出一致的公开读路由上；写操作经 InvalidateOnMutation
// 或 InvalidateAll 主动递增代际并清空条目，防止并发读在写后回填过期副本。
type PublicResponseCache struct {
	ttl           time.Duration
	maxBytes      int
	maxEntryBytes int
	maxEntries    int
	cacheControl  string
	now           func() time.Time
	onInvalidate  func()

	epoch atomic.Uint64
	sf    singleflight.Group

	mu         sync.RWMutex
	entries    map[string]*list.Element
	order      *list.List
	totalBytes int
}

// NewPublicResponseCache 创建公开只读响应缓存实例。
func NewPublicResponseCache(cfg PublicResponseCacheConfig) *PublicResponseCache {
	if cfg.TTL <= 0 {
		cfg.TTL = defaultPublicCacheTTL
	}
	if cfg.MaxBytes <= 0 {
		cfg.MaxBytes = defaultPublicCacheMaxBytes
	}
	if cfg.MaxEntryBytes <= 0 {
		cfg.MaxEntryBytes = defaultPublicCacheMaxEntryBytes
	}
	if cfg.MaxEntries <= 0 {
		cfg.MaxEntries = defaultPublicCacheMaxEntries
	}
	if strings.TrimSpace(cfg.CacheControl) == "" {
		cfg.CacheControl = defaultPublicCacheControl
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	return &PublicResponseCache{
		ttl:           cfg.TTL,
		maxBytes:      cfg.MaxBytes,
		maxEntryBytes: cfg.MaxEntryBytes,
		maxEntries:    cfg.MaxEntries,
		cacheControl:  cfg.CacheControl,
		now:           cfg.Now,
		onInvalidate:  cfg.OnInvalidate,
		entries:       make(map[string]*list.Element),
		order:         list.New(),
	}
}

// InvalidateAll 清空全部缓存条目并推进代际，阻断在途旧读回填。
func (c *PublicResponseCache) InvalidateAll() {
	if c == nil {
		return
	}
	c.mu.Lock()
	c.epoch.Add(1)
	c.entries = make(map[string]*list.Element)
	c.order.Init()
	c.totalBytes = 0
	c.mu.Unlock()
	if c.onInvalidate != nil {
		c.onInvalidate()
	}
}

// Middleware 为公开 GET/HEAD 路由提供单飞回源、预压缩 gzip、ETag/304 与内存直出。
func (c *PublicResponseCache) Middleware(next http.Handler) http.Handler {
	if c == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			next.ServeHTTP(w, r)
			return
		}

		key := canonicalCacheKey(r)
		now := c.now()
		if entry := c.getFresh(key, now); entry != nil {
			writeCachedResponse(w, r, entry, "hit")
			return
		}

		// HEAD 未命中时直接透传，避免把无正文的 HEAD 响应写入缓存。
		if r.Method == http.MethodHead {
			next.ServeHTTP(w, r)
			return
		}

		v, _, _ := c.sf.Do(key, func() (any, error) {
			// 二次检查：前一批单飞可能刚写入新鲜副本。
			if entry := c.getFresh(key, c.now()); entry != nil {
				return &capturedResponse{cacheable: true, entry: entry}, nil
			}
			reqEpoch := c.epoch.Load()
			capRes := c.fetchAndCapture(next, r, key)
			if capRes.cacheable && capRes.entry != nil {
				c.store(capRes.entry, reqEpoch)
			}
			return capRes, nil
		})

		capRes := v.(*capturedResponse)
		if capRes.cacheable && capRes.entry != nil {
			writeCachedResponse(w, r, capRes.entry, "miss")
			return
		}
		writeUncachedResponse(w, capRes)
	})
}

// InvalidateOnMutation 在满足条件的写请求成功后清空公开读缓存。
//
// 对 GET/HEAD/OPTIONS 或不需要失效的路径直接零包装透传，不影响 SSE 与 WebSocket 升级。
func (c *PublicResponseCache) InvalidateOnMutation(shouldInvalidate func(*http.Request) bool) func(http.Handler) http.Handler {
	if c == nil {
		return func(next http.Handler) http.Handler { return next }
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !isMutatingMethod(r.Method) || (shouldInvalidate != nil && !shouldInvalidate(r)) {
				next.ServeHTTP(w, r)
				return
			}
			rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
			next.ServeHTTP(rec, r)
			if rec.status < http.StatusBadRequest {
				c.InvalidateAll()
			}
		})
	}
}

func (c *PublicResponseCache) getFresh(key string, now time.Time) *cachedPublicResponse {
	c.mu.RLock()
	elem, ok := c.entries[key]
	if !ok {
		c.mu.RUnlock()
		return nil
	}
	entry := elem.Value.(*cachedPublicResponse)
	c.mu.RUnlock()
	if !now.Before(entry.expiresAt) {
		return nil
	}
	return entry
}

func (c *PublicResponseCache) store(entry *cachedPublicResponse, reqEpoch uint64) {
	if entry.sizeBytes > c.maxBytes {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.epoch.Load() != reqEpoch {
		return
	}
	if old, ok := c.entries[entry.key]; ok {
		c.removeElementLocked(old)
	}
	elem := c.order.PushBack(entry)
	c.entries[entry.key] = elem
	c.totalBytes += entry.sizeBytes
	for c.totalBytes > c.maxBytes || c.order.Len() > c.maxEntries {
		front := c.order.Front()
		if front == nil {
			break
		}
		c.removeElementLocked(front)
	}
}

func (c *PublicResponseCache) removeElementLocked(elem *list.Element) {
	entry := elem.Value.(*cachedPublicResponse)
	delete(c.entries, entry.key)
	c.order.Remove(elem)
	c.totalBytes -= entry.sizeBytes
}

func (c *PublicResponseCache) fetchAndCapture(next http.Handler, r *http.Request, key string) *capturedResponse {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), singleflightTimeout)
	defer cancel()

	// 去掉条件请求头与编码协商头，保证单飞回源产出完整、未压缩的规范 200 响应。
	downstreamReq := r.Clone(ctx)
	downstreamReq.Header = r.Header.Clone()
	downstreamReq.Header.Del("If-None-Match")
	downstreamReq.Header.Del("If-Modified-Since")
	downstreamReq.Header.Del("Accept-Encoding")

	buf := &captureResponseWriter{
		headers:  make(http.Header),
		status:   http.StatusOK,
		maxBytes: c.maxEntryBytes,
	}
	next.ServeHTTP(buf, downstreamReq)

	res := &capturedResponse{
		status:   buf.status,
		headers:  buf.headers,
		body:     buf.body.Bytes(),
		overflow: buf.overflow,
	}
	if !isCacheableCapture(res) {
		return res
	}

	raw := append([]byte(nil), res.body...)
	etag := res.headers.Get("ETag")
	if etag == "" {
		sum := sha256.Sum256(raw)
		etag = `W/"` + hex.EncodeToString(sum[:16]) + `"`
	}
	cc := res.headers.Get("Cache-Control")
	if strings.TrimSpace(cc) == "" {
		cc = c.cacheControl
	}
	ct := res.headers.Get("Content-Type")
	if ct == "" {
		ct = "application/json; charset=utf-8"
	}

	var gz []byte
	if len(raw) >= minGzipBytes {
		if compressed, ok := compressGzip(raw); ok && len(compressed) < len(raw) {
			gz = compressed
		}
	}

	extra := make(http.Header)
	for k, vals := range res.headers {
		switch http.CanonicalHeaderKey(k) {
		case "Content-Type", "Content-Length", "Content-Encoding", "Cache-Control", "Etag", "Vary", "Transfer-Encoding", "Connection", "Set-Cookie":
			continue
		default:
			extra[k] = append([]string(nil), vals...)
		}
	}

	entry := &cachedPublicResponse{
		key:          key,
		status:       http.StatusOK,
		contentType:  ct,
		cacheControl: cc,
		etag:         etag,
		extraHeaders: extra,
		rawBody:      raw,
		gzipBody:     gz,
		sizeBytes:    len(raw) + len(gz),
		expiresAt:    c.now().Add(c.ttl),
	}
	res.cacheable = true
	res.entry = entry
	return res
}

func isCacheableCapture(res *capturedResponse) bool {
	if res.overflow || res.status != http.StatusOK {
		return false
	}
	if len(res.headers.Values("Set-Cookie")) > 0 {
		return false
	}
	if res.headers.Get("Content-Encoding") != "" {
		return false
	}
	if hasNoStoreDirective(res.headers.Get("Cache-Control")) {
		return false
	}
	return true
}

func hasNoStoreDirective(cc string) bool {
	for part := range strings.SplitSeq(cc, ",") {
		directive := strings.ToLower(strings.TrimSpace(part))
		if name, _, _ := strings.Cut(directive, "="); name == "private" || name == "no-store" || name == "no-cache" {
			return true
		}
	}
	return false
}

func writeCachedResponse(w http.ResponseWriter, r *http.Request, entry *cachedPublicResponse, state string) {
	hdr := w.Header()
	for k, vals := range entry.extraHeaders {
		hdr[k] = append([]string(nil), vals...)
	}
	hdr.Set("Cache-Control", entry.cacheControl)
	hdr.Set("ETag", entry.etag)
	hdr.Set("X-API-Cache", state)
	appendVary(hdr, "Accept-Encoding")

	if matchesWeakOrStrongETag(r.Header.Get("If-None-Match"), entry.etag) {
		w.WriteHeader(http.StatusNotModified)
		return
	}

	body := entry.rawBody
	if entry.gzipBody != nil && acceptsGzip(r.Header.Get("Accept-Encoding")) {
		hdr.Set("Content-Encoding", "gzip")
		body = entry.gzipBody
	}
	hdr.Set("Content-Type", entry.contentType)
	hdr.Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(entry.status)
	if r.Method != http.MethodHead {
		_, _ = w.Write(body)
	}
}

func writeUncachedResponse(w http.ResponseWriter, res *capturedResponse) {
	hdr := w.Header()
	for k, vals := range res.headers {
		if http.CanonicalHeaderKey(k) == "Content-Length" {
			continue
		}
		hdr[k] = append([]string(nil), vals...)
	}
	hdr.Set("X-API-Cache", "bypass")
	hdr.Set("Content-Length", strconv.Itoa(len(res.body)))
	w.WriteHeader(res.status)
	_, _ = w.Write(res.body)
}

func canonicalCacheKey(r *http.Request) string {
	if r.URL.RawQuery == "" {
		return r.URL.Path
	}
	return r.URL.Path + "?" + r.URL.Query().Encode()
}

func compressGzip(raw []byte) ([]byte, bool) {
	var buf bytes.Buffer
	gw, err := gzip.NewWriterLevel(&buf, gzip.DefaultCompression)
	if err != nil {
		return nil, false
	}
	if _, err := gw.Write(raw); err != nil {
		_ = gw.Close()
		return nil, false
	}
	if err := gw.Close(); err != nil {
		return nil, false
	}
	return buf.Bytes(), true
}

func acceptsGzip(header string) bool {
	for part := range strings.SplitSeq(header, ",") {
		token, params, _ := strings.Cut(part, ";")
		if !strings.EqualFold(strings.TrimSpace(token), "gzip") {
			continue
		}
		if isZeroQuality(params) {
			return false
		}
		return true
	}
	return false
}

func isZeroQuality(params string) bool {
	for param := range strings.SplitSeq(params, ";") {
		k, v, ok := strings.Cut(strings.TrimSpace(param), "=")
		if !ok || !strings.EqualFold(strings.TrimSpace(k), "q") {
			continue
		}
		q, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
		return err == nil && q <= 0
	}
	return false
}

func matchesWeakOrStrongETag(header, etag string) bool {
	if header == "" || etag == "" {
		return false
	}
	for candidate := range strings.SplitSeq(header, ",") {
		candidate = strings.TrimSpace(candidate)
		if candidate == "*" || candidate == etag {
			return true
		}
	}
	return false
}

func appendVary(h http.Header, value string) {
	for _, existing := range h.Values("Vary") {
		for part := range strings.SplitSeq(existing, ",") {
			if strings.EqualFold(strings.TrimSpace(part), value) {
				return
			}
		}
	}
	h.Add("Vary", value)
}

func isMutatingMethod(method string) bool {
	switch method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return true
	default:
		return false
	}
}

type captureResponseWriter struct {
	headers     http.Header
	body        bytes.Buffer
	status      int
	wroteHeader bool
	maxBytes    int
	overflow    bool
}

func (w *captureResponseWriter) Header() http.Header { return w.headers }

func (w *captureResponseWriter) WriteHeader(code int) {
	if w.wroteHeader {
		return
	}
	w.status = code
	w.wroteHeader = true
}

func (w *captureResponseWriter) Write(p []byte) (int, error) {
	if !w.wroteHeader {
		w.WriteHeader(http.StatusOK)
	}
	if w.body.Len()+len(p) > w.maxBytes {
		w.overflow = true
	}
	return w.body.Write(p)
}

type statusRecorder struct {
	http.ResponseWriter
	status      int
	wroteHeader bool
}

func (r *statusRecorder) WriteHeader(code int) {
	if !r.wroteHeader {
		r.status = code
		r.wroteHeader = true
	}
	r.ResponseWriter.WriteHeader(code)
}

func (r *statusRecorder) Flush() {
	if f, ok := r.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func (r *statusRecorder) Unwrap() http.ResponseWriter {
	return r.ResponseWriter
}
