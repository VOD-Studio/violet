package resumerenderer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/rs/zerolog"
)

// TestRealChromiumEndToEnd 在真实无头 Chromium 环境中验证整条渲染、SSRF 拦截、并发与超页保护链路。
// 默认单元测试不依赖本机浏览器，通过环境变量 RESUME_RENDERER_E2E=1 开启（构建镜像后必跑）。
func TestRealChromiumEndToEnd(t *testing.T) {
	if os.Getenv("RESUME_RENDERER_E2E") != "1" {
		t.Skip("set RESUME_RENDERER_E2E=1 inside chromium container to run real browser E2E test")
	}

	// 模拟内网前端打印路由：验证同源静态 CSS、内联 data: 头像、多页分页、弹窗防阻塞与外联 SSRF 拦截。
	mux := http.NewServeMux()
	mux.HandleFunc("/assets/resume.css", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/css; charset=utf-8")
		_, _ = w.Write([]byte(`
			@page { size: A4; margin: 0; }
			html, body { margin: 0; padding: 0; font-family: "Noto Sans SC", "Inter", sans-serif; }
			.rp-pg { width: 210mm; height: 297mm; padding: 14mm; box-sizing: border-box; page-break-after: always; break-after: page; }
			.rp-pg:last-child { page-break-after: auto; break-after: auto; }
			h1 { font-family: "Noto Serif SC", serif; font-size: 22pt; margin: 0 0 8pt; }
			code { font-family: "JetBrains Mono", monospace; }
		`))
	})
	mux.HandleFunc("/internal/resume-print", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <link rel="stylesheet" href="/assets/resume.css" />
</head>
<body>
  <main id="root"></main>
  <script>
    (async () => {
      const payload = window.__VIOLET_RESUME_PRINT_PAYLOAD__ || {};
      const pages = Number(payload.pages || 2);
      const name = payload.name || "张明远";
      const root = document.getElementById("root");

      // 故意触发两次外联 SSRF 请求（云元数据 IP + 外部域名），验证 Fetch 拦截器真实阻断且不卡死页面。
      const ssrfPromises = [
        fetch("http://169.254.169.254/latest/meta-data/").catch(() => "blocked"),
        fetch("https://example.com/ssrf-probe.png").catch(() => "blocked"),
      ];

      // 1x1 合法内联 PNG 头像，验证 data: URI 放行。
      const avatarDataURI = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

      for (let i = 1; i <= pages; i++) {
        const sec = document.createElement("section");
        sec.className = "rp-pg";
        sec.innerHTML = '<h1>' + name + ' · 第 ' + i + ' 页</h1>' +
          '<img src="' + avatarDataURI + '" width="32" height="32" alt="avatar" />' +
          '<p>全栈工程架构与服务端 PDF 渲染验证 · <code>go1.26 + chromedp</code></p>';
        root.appendChild(sec);
      }

      if (payload.trigger_alert) {
        window.alert("should be auto-dismissed");
      }

      await Promise.all(ssrfPromises);
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.__VIOLET_RESUME_PAGE_COUNT__ = pages;
          window.__VIOLET_RESUME_PRINT_READY__ = true;
        });
      });
    })();
  </script>
</body>
</html>`))
	})

	srv := httptest.NewServer(mux)
	defer srv.Close()

	cfg := DefaultConfig()
	cfg.PrintBaseURL = srv.URL
	cfg.MaxConcurrent = 2
	cfg.MaxQueue = 6
	cfg.DefaultRenderTimeout = 20 * time.Second
	cfg.ChromeBin = os.Getenv("CHROME_BIN")

	logger := zerolog.New(os.Stdout).With().Timestamp().Logger()
	pool, err := NewPool(cfg, logger)
	if err != nil {
		t.Fatalf("NewPool: %v", err)
	}
	defer func() {
		closeCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := pool.Close(closeCtx); err != nil {
			t.Errorf("Pool.Close: %v", err)
		}
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	if err := pool.Warmup(ctx); err != nil {
		t.Fatalf("Warmup failed: %v", err)
	}

	// 1. 单次渲染：验证 PDF 魔数、2 页结构、外联 SSRF 真实被阻断、弹窗自动关闭。
	res, err := pool.Render(ctx, RenderRequest{
		Payload:   json.RawMessage(`{"name":"张明远","pages":2,"trigger_alert":true}`),
		PaperSize: "A4",
	})
	if err != nil {
		t.Fatalf("single real chromium render failed: %v", err)
	}
	if !bytes.HasPrefix(res.PDF, []byte("%PDF-")) {
		t.Fatalf("invalid PDF magic header")
	}
	if len(res.PDF) < 4096 {
		t.Fatalf("PDF suspiciously small (%d bytes)", len(res.PDF))
	}
	if res.PageCount != 2 {
		t.Fatalf("expected 2 PDF pages, got %d", res.PageCount)
	}
	if res.BlockedRequests < 2 {
		t.Fatalf("expected >= 2 blocked SSRF requests, got %d", res.BlockedRequests)
	}
	if !bytes.Contains(res.PDF, []byte("/StructTreeRoot")) {
		t.Fatalf("expected tagged PDF marker /StructTreeRoot")
	}

	// 2. 并发渲染（4 并发压测 MaxConcurrent=2）：所有隐身上下文互不干扰且全部成功。
	var wg sync.WaitGroup
	errCh := make(chan error, 4)
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			payload := fmt.Sprintf(`{"name":"并发测试用户-%d","pages":2}`, idx)
			r, err := pool.Render(ctx, RenderRequest{
				Payload:   json.RawMessage(payload),
				PaperSize: "Letter",
			})
			if err != nil {
				errCh <- fmt.Errorf("job %d: %w", idx, err)
				return
			}
			if r.PageCount != 2 || len(r.PDF) < 4096 {
				errCh <- fmt.Errorf("job %d unexpected result: pages=%d bytes=%d", idx, r.PageCount, len(r.PDF))
			}
		}(i)
	}
	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Fatal(err)
	}

	// 3. 超页拦截（11 页 > MaxResumePages=10）：返回 ErrTooManyPages。
	if _, err := pool.Render(ctx, RenderRequest{
		Payload:   json.RawMessage(`{"name":"超页测试","pages":11}`),
		PaperSize: "A4",
	}); !errors.Is(err, ErrTooManyPages) {
		t.Fatalf("expected ErrTooManyPages for 11 pages, got %v", err)
	}

	// 4. 通过真实 HTTP 端点（POST /internal/render + GET /health + Bearer 鉴权）走通完整线协议。
	cfg.AuthToken = "e2e-secret-token"
	apiSrv := httptest.NewServer(NewHandler(pool, cfg, logger))
	defer apiSrv.Close()

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, apiSrv.URL+"/internal/render",
		bytes.NewReader([]byte(`{"payload":{"name":"端到端接口验证","pages":2},"paper_size":"A4","timeout_ms":15000}`)))
	if err != nil {
		t.Fatalf("new http request: %v", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer e2e-secret-token")
	httpResp, err := http.DefaultClient.Do(httpReq)
	if err != nil {
		t.Fatalf("POST /internal/render failed: %v", err)
	}
	defer httpResp.Body.Close()
	if httpResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 from /internal/render, got %d", httpResp.StatusCode)
	}
	if httpResp.Header.Get("X-Resume-Page-Count") != "2" {
		t.Fatalf("expected X-Resume-Page-Count=2, got %q", httpResp.Header.Get("X-Resume-Page-Count"))
	}

	// 5. 实时健康检查：验证常驻 Chromium 连接态、真实版本号、合理物理内存（PSS）且未误触发滚动重启。
	snap := pool.Health()
	if !snap.OK || !snap.BrowserConnected || snap.ChromiumVersion == "" || snap.RssMB <= 0 {
		t.Fatalf("unexpected real chromium health snapshot: %+v", snap)
	}
	if snap.BrowserRestarts != 0 {
		t.Fatalf("expected 0 spurious browser restarts across 6 renders, got %d (rss=%dMB)", snap.BrowserRestarts, snap.RssMB)
	}
	if snap.TotalRendered != 6 {
		t.Fatalf("expected 6 successful renders, got %d", snap.TotalRendered)
	}
	t.Logf("E2E passed: version=%s pss=%dMB restarts=%d blocked_ssrf=%d pdf_bytes=%d",
		snap.ChromiumVersion, snap.RssMB, snap.BrowserRestarts, res.BlockedRequests, len(res.PDF))
}
