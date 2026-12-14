package middleware

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPublicResponseCache_HitGzipAndETag(t *testing.T) {
	now := time.Date(2026, 12, 14, 12, 0, 0, 0, time.UTC)
	cache := NewPublicResponseCache(PublicResponseCacheConfig{
		TTL: 30 * time.Second,
		Now: func() time.Time { return now },
	})

	payload := `{"data":"` + strings.Repeat("violet-cache-payload-", 40) + `"}`
	var calls atomic.Int32
	h := cache.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_, _ = w.Write([]byte(payload))
	}))

	// 1. 首次请求 miss + 预压缩 gzip
	req1 := httptest.NewRequest(http.MethodGet, "/api/v1/posts?limit=20&page=1", nil)
	req1.Header.Set("Accept-Encoding", "gzip, br")
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, req1)

	require.Equal(t, http.StatusOK, rec1.Code)
	assert.Equal(t, "miss", rec1.Header().Get("X-API-Cache"))
	assert.Equal(t, "gzip", rec1.Header().Get("Content-Encoding"))
	assert.Contains(t, rec1.Header().Get("Vary"), "Accept-Encoding")
	etag := rec1.Header().Get("ETag")
	require.NotEmpty(t, etag)
	assert.Equal(t, int32(1), calls.Load())

	gr, err := gzip.NewReader(rec1.Body)
	require.NoError(t, err)
	decoded, err := io.ReadAll(gr)
	require.NoError(t, err)
	require.NoError(t, gr.Close())
	assert.Equal(t, payload, string(decoded))

	// 2. query 参数顺序不同仍命中同一缓存键，且无 Accept-Encoding 时返回原文
	req2 := httptest.NewRequest(http.MethodGet, "/api/v1/posts?page=1&limit=20", nil)
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)

	require.Equal(t, http.StatusOK, rec2.Code)
	assert.Equal(t, "hit", rec2.Header().Get("X-API-Cache"))
	assert.Empty(t, rec2.Header().Get("Content-Encoding"))
	assert.Equal(t, payload, rec2.Body.String())
	assert.Equal(t, int32(1), calls.Load())

	// 3. 携带匹配 ETag 返回 304
	req3 := httptest.NewRequest(http.MethodGet, "/api/v1/posts?page=1&limit=20", nil)
	req3.Header.Set("If-None-Match", etag)
	rec3 := httptest.NewRecorder()
	h.ServeHTTP(rec3, req3)

	require.Equal(t, http.StatusNotModified, rec3.Code)
	assert.Equal(t, "hit", rec3.Header().Get("X-API-Cache"))
	assert.Empty(t, rec3.Body.Bytes())
	assert.Equal(t, int32(1), calls.Load())

	// 4. 超过 TTL 后重新回源
	now = now.Add(31 * time.Second)
	req4 := httptest.NewRequest(http.MethodGet, "/api/v1/posts?page=1&limit=20", nil)
	rec4 := httptest.NewRecorder()
	h.ServeHTTP(rec4, req4)

	require.Equal(t, http.StatusOK, rec4.Code)
	assert.Equal(t, "miss", rec4.Header().Get("X-API-Cache"))
	assert.Equal(t, int32(2), calls.Load())
}

func TestPublicResponseCache_SingleflightCoalescesConcurrentMisses(t *testing.T) {
	cache := NewPublicResponseCache(PublicResponseCacheConfig{TTL: 30 * time.Second})
	var calls atomic.Int32
	gate := make(chan struct{})
	started := make(chan struct{}, 1)

	h := cache.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		select {
		case started <- struct{}{}:
		default:
		}
		<-gate
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_, _ = w.Write([]byte(`{"data":"shared"}`))
	}))

	const workers = 16
	var wg sync.WaitGroup
	results := make([]string, workers)
	for i := range workers {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			req := httptest.NewRequest(http.MethodGet, "/api/v1/posts", nil)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			require.Equal(t, http.StatusOK, rec.Code)
			results[idx] = rec.Body.String()
		}(i)
	}

	<-started
	time.Sleep(15 * time.Millisecond)
	close(gate)
	wg.Wait()

	assert.Equal(t, int32(1), calls.Load(), "并发回源应只调用下游一次")
	for _, body := range results {
		assert.Equal(t, `{"data":"shared"}`, body)
	}
}

func TestPublicResponseCache_MutationInvalidatesAndSkipsInFlightStaleStore(t *testing.T) {
	cache := NewPublicResponseCache(PublicResponseCacheConfig{TTL: time.Minute})
	var version atomic.Int32
	version.Store(1)
	entered := make(chan struct{})
	release := make(chan struct{})

	readHandler := cache.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		v := version.Load()
		if v == 1 {
			close(entered)
			<-release
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"v":` + strconv.Itoa(int(v)) + `}`))
	}))

	// 发起在途读（v=1）
	done := make(chan string, 1)
	go func() {
		rec := httptest.NewRecorder()
		readHandler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/posts", nil))
		done <- rec.Body.String()
	}()
	<-entered

	// 在读未结束前执行写操作并触发失效
	writeHandler := cache.InvalidateOnMutation(func(r *http.Request) bool {
		return !strings.HasSuffix(r.URL.Path, "/view")
	})(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		version.Store(2)
		w.WriteHeader(http.StatusOK)
	}))
	writeHandler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPatch, "/api/v1/admin/posts/1", nil))

	close(release)
	assert.Equal(t, `{"v":1}`, <-done)

	// 写前的在途读不得把旧结果写入缓存，下一次读必须拿到 v=2
	rec := httptest.NewRecorder()
	readHandler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/posts", nil))
	assert.Equal(t, "miss", rec.Header().Get("X-API-Cache"))
	assert.Equal(t, `{"v":2}`, rec.Body.String())

	// 被排除的路径（/view）不清空缓存
	writeHandler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, "/api/v1/posts/1/view", nil))
	recHit := httptest.NewRecorder()
	readHandler.ServeHTTP(recHit, httptest.NewRequest(http.MethodGet, "/api/v1/posts", nil))
	assert.Equal(t, "hit", recHit.Header().Get("X-API-Cache"))
}

func TestPublicResponseCache_SkipsPrivateAndErrorResponses(t *testing.T) {
	cache := NewPublicResponseCache(PublicResponseCacheConfig{TTL: time.Minute})
	var calls atomic.Int32
	h := cache.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		if r.URL.Path == "/private" {
			w.Header().Set("Cache-Control", "private, no-store")
			_, _ = w.Write([]byte(`{"ok":true}`))
			return
		}
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"n":` + strconv.Itoa(int(n)) + `}`))
	}))

	for range 2 {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/private", nil))
		assert.Equal(t, "bypass", rec.Header().Get("X-API-Cache"))
	}
	assert.Equal(t, int32(2), calls.Load())

	for range 2 {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/missing", nil))
		assert.Equal(t, http.StatusNotFound, rec.Code)
	}
	assert.Equal(t, int32(4), calls.Load())
}
