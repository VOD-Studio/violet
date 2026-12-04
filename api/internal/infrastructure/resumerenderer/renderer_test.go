package resumerenderer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/rs/zerolog"
)

func TestResolveSafePrintURL(t *testing.T) {
	t.Parallel()

	t.Run("accepts default and sub-path under /internal/resume-print", func(t *testing.T) {
		got, origin, err := ResolveSafePrintURL("http://web:3000", "/internal/resume-print")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got != "http://web:3000/internal/resume-print" {
			t.Fatalf("got url %q", got)
		}
		if origin != "http://web:3000" {
			t.Fatalf("got origin %q", origin)
		}
	})

	badCases := []struct {
		name string
		base string
		path string
	}{
		{"non-http base", "file:///etc/passwd", "/internal/resume-print"},
		{"base with userinfo", "http://user:pass@web:3000", "/internal/resume-print"},
		{"traversal path", "http://web:3000", "/internal/resume-print/../../admin"},
		{"backslash path", "http://web:3000", `/internal\resume-print`},
		{"absolute path override", "http://web:3000", "http://169.254.169.254/latest/meta-data/"},
		{"protocol relative override", "http://web:3000", "//evil.example/internal/resume-print"},
		{"outside print prefix", "http://web:3000", "/admin/resumes"},
		{"prefix collision", "http://web:3000", "/internal/resume-print-evil"},
	}

	for _, tc := range badCases {
		t.Run(tc.name, func(t *testing.T) {
			if _, _, err := ResolveSafePrintURL(tc.base, tc.path); err == nil {
				t.Fatalf("expected error for base=%q path=%q, got nil", tc.base, tc.path)
			}
		})
	}
}

func TestIsAllowedRenderRequest(t *testing.T) {
	t.Parallel()

	origin := "http://web:3000"
	allowed := []string{
		"http://web:3000/internal/resume-print",
		"http://web:3000/assets/main-abc.js",
		"HTTP://WEB:3000/assets/styles.css",
		"data:image/png;base64,iVBORw0KGgo=",
		"blob:http://web:3000/1234",
		"about:blank",
	}
	for _, u := range allowed {
		if !IsAllowedRenderRequest(u, origin) {
			t.Errorf("expected allowed for %q", u)
		}
	}

	blocked := []string{
		"",
		"https://web:3000/internal/resume-print",
		"http://web:3000.evil.com/x.js",
		"http://web:3000@evil.com/x.js",
		"http://169.254.169.254/latest/meta-data/",
		"http://127.0.0.1:9090/api/v1/resumes",
		"https://cdn.jsdelivr.net/npm/font.css",
		"file:///etc/passwd",
		"ws://web:3000/socket",
		"javascript:alert(1)",
	}
	for _, u := range blocked {
		if IsAllowedRenderRequest(u, origin) {
			t.Errorf("expected blocked for %q", u)
		}
	}
}

func TestBuildPayloadInitScript(t *testing.T) {
	t.Parallel()

	raw := json.RawMessage(`{"document":{"basics":{"name":"</script><script>alert(1)</script>\u2028\u2029"}}}`)
	script, err := BuildPayloadInitScript(raw)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if strings.Contains(script, "</script>") {
		t.Fatalf("script must escape closing script tag: %s", script)
	}
	if !strings.Contains(script, "window.__VIOLET_RESUME_PRINT_PAYLOAD__") {
		t.Fatalf("missing payload assignment: %s", script)
	}

	for _, invalid := range []string{"", "[]", "null", "{bad"} {
		if _, err := BuildPayloadInitScript(json.RawMessage(invalid)); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("expected ErrInvalidInput for %q, got %v", invalid, err)
		}
	}
}

func TestCountPDFPages(t *testing.T) {
	t.Parallel()

	sample := []byte("%PDF-1.4\n1 0 obj << /Type /Pages /Count 3 >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Type /Page >> endobj\n4 0 obj << /Type /Page >> endobj\n")
	if got := CountPDFPages(sample); got != 3 {
		t.Fatalf("expected 3 pages, got %d", got)
	}

	compressed := []byte("%PDF-1.7\n1 0 obj << /Type /Pages /Kids [2 0 R] /Count 2 >> endobj\n")
	if got := CountPDFPages(compressed); got != 2 {
		t.Fatalf("expected 2 pages from Pages tree fallback, got %d", got)
	}

	if got := CountPDFPages([]byte("not a pdf")); got != 0 {
		t.Fatalf("expected 0 for non-pdf, got %d", got)
	}
}

func TestParseSmapsRollupPSSBytes(t *testing.T) {
	t.Parallel()

	sample := []byte("aaaac2dd0000-ffffec023000 ---p 00000000 00:00 0 [rollup]\nRss: 960 kB\nPss: 416 kB\nPss_Dirty: 52 kB\n")
	got, ok := parseSmapsRollupPSSBytes(sample)
	if !ok || got != 416*1024 {
		t.Fatalf("expected 425984 bytes, got %d (ok=%v)", got, ok)
	}
	if _, ok := parseSmapsRollupPSSBytes([]byte("Rss: 960 kB\n")); ok {
		t.Fatal("expected ok=false when Pss line missing")
	}
}

// fakeBrowser 模拟常驻 Chromium 实例，用于精确验证并发、队列、滚动重启与崩溃恢复语义。
type fakeBrowser struct {
	id        int
	renderFn  func(ctx context.Context, req RenderRequest) (RenderResult, error)
	connected atomic.Bool
	closed    atomic.Bool
	lostCh    chan struct{}
	closeCh   chan struct{}
	closeOnce sync.Once
}

func newFakeBrowser(id int, fn func(ctx context.Context, req RenderRequest) (RenderResult, error)) *fakeBrowser {
	fb := &fakeBrowser{
		id:       id,
		renderFn: fn,
		lostCh:   make(chan struct{}),
		closeCh:  make(chan struct{}),
	}
	fb.connected.Store(true)
	return fb
}

func (f *fakeBrowser) Render(ctx context.Context, req RenderRequest) (RenderResult, error) {
	return f.renderFn(ctx, req)
}

func (f *fakeBrowser) Connected() bool {
	return f.connected.Load() && !f.closed.Load()
}

func (f *fakeBrowser) Lost() <-chan struct{} {
	return f.lostCh
}

func (f *fakeBrowser) PID() int        { return 1000 + f.id }
func (f *fakeBrowser) Version() string { return "HeadlessChrome/fake" }

func (f *fakeBrowser) Close(_ context.Context) error {
	f.closeOnce.Do(func() {
		f.closed.Store(true)
		f.connected.Store(false)
		close(f.closeCh)
	})
	return nil
}

func TestPoolConcurrencyQueueAndCancellation(t *testing.T) {
	t.Parallel()

	started := make(chan struct{}, 2)
	release := make(chan struct{})
	fb := newFakeBrowser(1, func(ctx context.Context, _ RenderRequest) (RenderResult, error) {
		started <- struct{}{}
		select {
		case <-release:
			return RenderResult{PDF: []byte("%PDF-1.4\n/Type /Page\n"), PageCount: 1}, nil
		case <-ctx.Done():
			return RenderResult{}, ctx.Err()
		}
	})

	cfg := DefaultConfig()
	cfg.MaxConcurrent = 2
	cfg.MaxQueue = 1

	pool, err := NewPool(cfg, zerolog.Nop(),
		WithLauncher(func(_ context.Context, _ Config, _ zerolog.Logger) (BrowserInstance, error) {
			return fb, nil
		}),
		WithRSSProbe(func(int) int { return 64 }),
	)
	if err != nil {
		t.Fatalf("NewPool: %v", err)
	}
	defer func() { _ = pool.Close(context.Background()) }()

	req := RenderRequest{Payload: json.RawMessage(`{"document":{}}`), PaperSize: "A4"}

	// 启动 2 个占满并发槽位的任务。
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := pool.Render(context.Background(), req); err != nil {
				t.Errorf("active render failed: %v", err)
			}
		}()
	}
	<-started
	<-started

	// 第 3 个进入唯一排队位，带可取消上下文。
	queuedCtx, cancelQueued := context.WithCancel(context.Background())
	queuedErrCh := make(chan error, 1)
	go func() {
		_, err := pool.Render(queuedCtx, req)
		queuedErrCh <- err
	}()

	// 等待第 3 个真正进入队列。
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if pool.Health().QueuedJobs == 1 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if got := pool.Health().QueuedJobs; got != 1 {
		t.Fatalf("expected 1 queued job, got %d", got)
	}

	// 第 4 个因队列已满立即被拒，返回 ErrQueueFull。
	if _, err := pool.Render(context.Background(), req); !errors.Is(err, ErrQueueFull) {
		t.Fatalf("expected ErrQueueFull, got %v", err)
	}

	// 取消排队中的第 3 个任务，应立刻释放排队计数。
	cancelQueued()
	if err := <-queuedErrCh; !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled for aborted queued job, got %v", err)
	}
	if got := pool.Health().QueuedJobs; got != 0 {
		t.Fatalf("expected 0 queued jobs after cancellation, got %d", got)
	}

	close(release)
	wg.Wait()

	snap := pool.Health()
	if snap.TotalRendered != 2 || snap.ActiveJobs != 0 {
		t.Fatalf("unexpected health snapshot: %+v", snap)
	}
}

func TestPoolRollingRestartDrainsInFlightAndReplacesBrowser(t *testing.T) {
	t.Parallel()

	var launches atomic.Int32
	job1Done := make(chan struct{})
	job2Entered := make(chan struct{})
	job2Release := make(chan struct{})

	var browsers []*fakeBrowser
	var browsersMu sync.Mutex

	cfg := DefaultConfig()
	cfg.MaxConcurrent = 2
	cfg.MaxJobsPerBrowser = 1 // 完成 1 次任务就触发滚动重启

	pool, err := NewPool(cfg, zerolog.Nop(),
		WithLauncher(func(_ context.Context, _ Config, _ zerolog.Logger) (BrowserInstance, error) {
			id := int(launches.Add(1))
			fb := newFakeBrowser(id, func(_ context.Context, req RenderRequest) (RenderResult, error) {
				if id == 1 && strings.Contains(string(req.Payload), `"slow"`) {
					close(job2Entered)
					<-job2Release
				}
				return RenderResult{PDF: []byte("%PDF-1.4\n/Type /Page\n"), PageCount: 1}, nil
			})
			browsersMu.Lock()
			browsers = append(browsers, fb)
			browsersMu.Unlock()
			return fb, nil
		}),
		WithRSSProbe(func(int) int { return 64 }),
	)
	if err != nil {
		t.Fatalf("NewPool: %v", err)
	}
	defer func() { _ = pool.Close(context.Background()) }()

	// 先启动一个慢任务占住 browser #1。
	slowErrCh := make(chan error, 1)
	go func() {
		_, err := pool.Render(context.Background(), RenderRequest{
			Payload:   json.RawMessage(`{"tag":"slow"}`),
			PaperSize: "A4",
		})
		slowErrCh <- err
	}()
	<-job2Entered

	// 再并发跑一个快任务，它会完成并达到 MaxJobsPerBrowser=1，触发 browser #1 退役。
	go func() {
		_, err := pool.Render(context.Background(), RenderRequest{
			Payload:   json.RawMessage(`{"tag":"fast"}`),
			PaperSize: "A4",
		})
		if err != nil {
			t.Errorf("fast render failed: %v", err)
		}
		close(job1Done)
	}()
	<-job1Done

	// 此时慢任务仍在执行中，browser #1 绝不能被提前强杀！
	browsersMu.Lock()
	b1 := browsers[0]
	browsersMu.Unlock()
	if b1.closed.Load() {
		t.Fatal("browser #1 was closed while an in-flight job was still running")
	}

	// 新任务应拉起全新的 browser #2。
	if _, err := pool.Render(context.Background(), RenderRequest{
		Payload:   json.RawMessage(`{"tag":"after-retire"}`),
		PaperSize: "A4",
	}); err != nil {
		t.Fatalf("post-retire render failed: %v", err)
	}
	if got := launches.Load(); got != 2 {
		t.Fatalf("expected 2 browser launches, got %d", got)
	}

	// 放行慢任务，之后 browser #1 应被排空并异步关闭。
	close(job2Release)
	if err := <-slowErrCh; err != nil {
		t.Fatalf("slow render failed: %v", err)
	}
	select {
	case <-b1.closeCh:
	case <-time.After(2 * time.Second):
		t.Fatal("browser #1 was not closed after in-flight job drained")
	}
}

func TestPoolCrashRecoveryRetriesOnceOnFreshBrowser(t *testing.T) {
	t.Parallel()

	var launches atomic.Int32
	cfg := DefaultConfig()
	cfg.MaxConcurrent = 2

	pool, err := NewPool(cfg, zerolog.Nop(),
		WithLauncher(func(_ context.Context, _ Config, _ zerolog.Logger) (BrowserInstance, error) {
			id := int(launches.Add(1))
			var fb *fakeBrowser
			fb = newFakeBrowser(id, func(_ context.Context, _ RenderRequest) (RenderResult, error) {
				if id == 1 {
					fb.connected.Store(false)
					close(fb.lostCh)
					return RenderResult{}, ErrPageCrashed
				}
				return RenderResult{PDF: []byte("%PDF-1.4\n/Type /Page\n"), PageCount: 2}, nil
			})
			return fb, nil
		}),
		WithRSSProbe(func(int) int { return 64 }),
	)
	if err != nil {
		t.Fatalf("NewPool: %v", err)
	}
	defer func() { _ = pool.Close(context.Background()) }()

	res, err := pool.Render(context.Background(), RenderRequest{
		Payload:   json.RawMessage(`{"document":{}}`),
		PaperSize: "A4",
	})
	if err != nil {
		t.Fatalf("expected crash recovery to succeed, got %v", err)
	}
	if res.PageCount != 2 || launches.Load() != 2 {
		t.Fatalf("unexpected recovery result: pages=%d launches=%d", res.PageCount, launches.Load())
	}
}

func TestHTTPHandlerAuthLimitsAndStatusMapping(t *testing.T) {
	t.Parallel()

	cfg := DefaultConfig()
	cfg.AuthToken = "secret-token-123"
	cfg.RendererVersion = "2.1.0"

	fb := newFakeBrowser(1, func(_ context.Context, req RenderRequest) (RenderResult, error) {
		if strings.Contains(string(req.Payload), `"too_many"`) {
			return RenderResult{}, ErrTooManyPages
		}
		return RenderResult{PDF: []byte("%PDF-1.4\n/Type /Page\n/Type /Page\n"), PageCount: 2}, nil
	})
	pool, err := NewPool(cfg, zerolog.Nop(),
		WithLauncher(func(_ context.Context, _ Config, _ zerolog.Logger) (BrowserInstance, error) {
			return fb, nil
		}),
		WithRSSProbe(func(int) int { return 128 }),
	)
	if err != nil {
		t.Fatalf("NewPool: %v", err)
	}
	defer func() { _ = pool.Close(context.Background()) }()

	handler := NewHandler(pool, cfg, zerolog.Nop())

	t.Run("GET /health returns metrics snapshot", func(t *testing.T) {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/health", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", rec.Code)
		}
		var snap HealthSnapshot
		if err := json.Unmarshal(rec.Body.Bytes(), &snap); err != nil {
			t.Fatalf("decode health: %v", err)
		}
		if !snap.OK || snap.RendererVersion != "2.1.0" || snap.RssMB != 128 {
			t.Fatalf("unexpected health snapshot: %+v", snap)
		}
	})

	t.Run("POST /internal/render rejects missing or wrong token", func(t *testing.T) {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/internal/render", strings.NewReader(`{"payload":{}}`))
		req.Header.Set("Authorization", "Bearer wrong")
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("expected 401, got %d", rec.Code)
		}
	})

	t.Run("POST /internal/render accepts payload with 2MiB base64-inlined avatar", func(t *testing.T) {
		// 2MiB 原始图片经 base64 编码后约 2.67MiB，必须在请求体预算内通过而非返回 413。
		encodedAvatar := strings.Repeat("A", 2_800_000)
		body := `{"payload":{"document":{"basics":{"avatar_url":"data:image/png;base64,` + encodedAvatar + `"}}},"paper_size":"A4"}`
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/internal/render", strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer secret-token-123")
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200 for 2MiB inlined avatar payload, got %d: %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("POST /internal/render rejects oversized body with 413", func(t *testing.T) {
		huge := bytes.Repeat([]byte("a"), MaxRequestBodyBytes+1024)
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/internal/render", bytes.NewReader(huge))
		req.Header.Set("Authorization", "Bearer secret-token-123")
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("expected 413, got %d", rec.Code)
		}
	})

	t.Run("POST /internal/render maps ErrTooManyPages to 422", func(t *testing.T) {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/internal/render", strings.NewReader(`{"payload":{"too_many":true},"paper_size":"A4"}`))
		req.Header.Set("Authorization", "Bearer secret-token-123")
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("expected 422, got %d", rec.Code)
		}
	})

	t.Run("POST /internal/render returns PDF and headers on success", func(t *testing.T) {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/internal/render", strings.NewReader(`{"payload":{"document":{}},"paper_size":"A4"}`))
		req.Header.Set("Authorization", "Bearer secret-token-123")
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
		}
		if rec.Header().Get("Content-Type") != "application/pdf" {
			t.Fatalf("unexpected content-type: %q", rec.Header().Get("Content-Type"))
		}
		if rec.Header().Get("X-Resume-Page-Count") != "2" {
			t.Fatalf("unexpected page count header: %q", rec.Header().Get("X-Resume-Page-Count"))
		}
		if rec.Header().Get("X-Renderer-Version") != "2.1.0" {
			t.Fatalf("unexpected renderer version header: %q", rec.Header().Get("X-Renderer-Version"))
		}
		if !bytes.HasPrefix(rec.Body.Bytes(), []byte("%PDF-")) {
			t.Fatalf("response body is not a PDF")
		}
	})
}
