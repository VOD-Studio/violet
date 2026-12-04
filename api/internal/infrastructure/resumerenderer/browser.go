package resumerenderer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/chromedp/cdproto/browser"
	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/emulation"
	"github.com/chromedp/cdproto/fetch"
	"github.com/chromedp/cdproto/inspector"
	"github.com/chromedp/cdproto/network"
	"github.com/chromedp/cdproto/page"
	"github.com/chromedp/cdproto/runtime"
	"github.com/chromedp/chromedp"
	"github.com/rs/zerolog"
)

// RenderRequest 描述一次无头 Chromium PDF 渲染任务输入。
type RenderRequest struct {
	// Payload 注入给前端打印路由的完整简历载荷 JSON（已完成服务端脱敏与头像内联）。
	Payload json.RawMessage
	// PaperSize 纸张规格名称（A4 / Letter）。
	PaperSize string
	// PrintPath 可选打印路由路径覆盖，留空使用配置默认值（仍受 /internal/resume-print 校验）。
	PrintPath string
	// Timeout 本次渲染超时时间；<=0 时使用配置默认值。
	Timeout time.Duration
}

// RenderResult 描述一次成功渲染返回的 PDF 产物与观测指标。
type RenderResult struct {
	// PDF 合法的 PDF 二进制内容（以 %PDF- 开头）。
	PDF []byte
	// PageCount 最终 PDF 页数（已校验 <= MaxResumePages）。
	PageCount int
	// BlockedRequests 本次渲染期间被 Fetch 拦截器阻断的非白名单请求数。
	BlockedRequests int64
}

// BrowserInstance 抽象单个常驻 Chromium 实例，便于 Pool 生命周期管理与确定性单元测试。
type BrowserInstance interface {
	// Render 在隔离的隐身 BrowserContext 中执行单次渲染。
	Render(ctx context.Context, req RenderRequest) (RenderResult, error)
	// Connected 返回 Chromium 进程与 CDP 通道是否仍然存活。
	Connected() bool
	// Lost 返回在浏览器意外断开或退出时关闭的只读通道。
	Lost() <-chan struct{}
	// PID 返回 Chromium 主进程 PID（用于统计整棵进程树 RSS）。
	PID() int
	// Version 返回 Chromium 产品版本字符串（如 HeadlessChrome/158.0...）。
	Version() string
	// Close 优雅关闭浏览器并回收临时用户数据目录。
	Close(ctx context.Context) error
}

// BrowserLauncher 创建并预热一个常驻 Chromium 实例。
type BrowserLauncher func(ctx context.Context, cfg Config, logger zerolog.Logger) (BrowserInstance, error)

type chromedpBrowser struct {
	cfg         Config
	logger      zerolog.Logger
	userDataDir string

	allocCancel context.CancelFunc
	rootCtx     context.Context
	rootCancel  context.CancelFunc

	browser *chromedp.Browser
	version string
	pid     int

	closeOnce sync.Once
	closed    atomic.Bool
}

// LaunchChromedpBrowser 启动一个常驻无头 Chromium 实例并完成 CDP 握手与版本探测。
func LaunchChromedpBrowser(ctx context.Context, cfg Config, logger zerolog.Logger) (BrowserInstance, error) {
	userDataDir, err := os.MkdirTemp("", "violet-chromium-*")
	if err != nil {
		return nil, fmt.Errorf("create chromium user data dir: %w", err)
	}

	opts := slices.Clone(chromedp.DefaultExecAllocatorOptions[:])
	opts = append(opts,
		chromedp.Headless,
		chromedp.DisableGPU,
		chromedp.NoFirstRun,
		chromedp.NoDefaultBrowserCheck,
		chromedp.UserDataDir(userDataDir),
		chromedp.Flag("disable-software-rasterizer", true),
		chromedp.Flag("disable-translate", true),
		chromedp.Flag("mute-audio", true),
		chromedp.Flag("font-render-hinting", "none"),
		chromedp.Flag("run-all-compositor-stages-before-draw", true),
	)
	if cfg.NoSandbox {
		opts = append(opts,
			chromedp.NoSandbox,
			chromedp.Flag("disable-setuid-sandbox", true),
		)
	}
	if cfg.ChromeBin != "" {
		opts = append(opts, chromedp.ExecPath(cfg.ChromeBin))
	}

	// rootCtx 不能带超时，否则超时触发会直接杀掉常驻浏览器；
	// 启动阶段通过独立的看门狗取消防止冷启动无限卡死。
	allocCtx, allocCancel := chromedp.NewExecAllocator(context.Background(), opts...)
	rootCtx, rootCancel := chromedp.NewContext(allocCtx)

	cleanupOnErr := func() {
		rootCancel()
		allocCancel()
		_ = os.RemoveAll(userDataDir)
	}

	startupDone := make(chan struct{})
	stopWatch := context.AfterFunc(ctx, func() {
		select {
		case <-startupDone:
		default:
			rootCancel()
		}
	})

	if err := chromedp.Do(rootCtx); err != nil {
		close(startupDone)
		stopWatch()
		cleanupOnErr()
		return nil, fmt.Errorf("launch headless chromium: %w", err)
	}
	close(startupDone)
	stopWatch()

	c := chromedp.FromContext(rootCtx)
	if c == nil || c.Browser == nil {
		cleanupOnErr()
		return nil, errors.New("chromedp browser handle unavailable after startup")
	}

	verCtx, verCancel := context.WithTimeout(rootCtx, 5*time.Second)
	defer verCancel()
	verRes, err := chromedp.CallBrowser(verCtx, browser.GetVersion, cdp.Empty{})
	version := "chromium"
	if err == nil && verRes.Product != "" {
		version = verRes.Product
	}

	pid := 0
	if proc := c.Browser.Process(); proc != nil {
		pid = proc.Pid
	}

	logger.Info().
		Int("chromium_pid", pid).
		Str("chromium_version", version).
		Msg("headless chromium browser launched")

	return &chromedpBrowser{
		cfg:         cfg,
		logger:      logger,
		userDataDir: userDataDir,
		allocCancel: allocCancel,
		rootCtx:     rootCtx,
		rootCancel:  rootCancel,
		browser:     c.Browser,
		version:     version,
		pid:         pid,
	}, nil
}

func (b *chromedpBrowser) Connected() bool {
	if b.closed.Load() || b.browser == nil {
		return false
	}
	select {
	case <-b.browser.LostConnection:
		return false
	default:
		return true
	}
}

func (b *chromedpBrowser) Lost() <-chan struct{} {
	if b.browser == nil {
		ch := make(chan struct{})
		close(ch)
		return ch
	}
	return b.browser.LostConnection
}

func (b *chromedpBrowser) PID() int {
	return b.pid
}

func (b *chromedpBrowser) Version() string {
	return b.version
}

func (b *chromedpBrowser) Close(ctx context.Context) error {
	var closeErr error
	b.closeOnce.Do(func() {
		b.closed.Store(true)
		closeTimeout := 5 * time.Second
		if deadline, ok := ctx.Deadline(); ok {
			if rem := time.Until(deadline); rem > 0 && rem < closeTimeout {
				closeTimeout = rem
			}
		}
		cctx, cancel := context.WithTimeout(b.rootCtx, closeTimeout)
		defer cancel()
		closeErr = chromedp.Cancel(cctx)
		b.rootCancel()
		b.allocCancel()
		if rmErr := os.RemoveAll(b.userDataDir); rmErr != nil && closeErr == nil {
			closeErr = rmErr
		}
		b.logger.Info().Int("chromium_pid", b.pid).Msg("headless chromium browser closed")
	})
	return closeErr
}

// Render 在独立隐身 BrowserContext + 独立窗口中执行单次简历打印，任务结束即彻底销毁上下文。
func (b *chromedpBrowser) Render(ctx context.Context, req RenderRequest) (RenderResult, error) {
	paperSpec, err := NormalizePaperSize(req.PaperSize)
	if err != nil {
		return RenderResult{}, err
	}
	printPath := req.PrintPath
	if strings.TrimSpace(printPath) == "" {
		printPath = b.cfg.PrintPath
	}
	safeURL, allowedOrigin, err := ResolveSafePrintURL(b.cfg.PrintBaseURL, printPath)
	if err != nil {
		return RenderResult{}, fmt.Errorf("%w: %v", ErrInvalidInput, err)
	}
	initScript, err := BuildPayloadInitScript(req.Payload)
	if err != nil {
		return RenderResult{}, err
	}

	timeout := req.Timeout
	if timeout <= 0 {
		timeout = b.cfg.DefaultRenderTimeout
	}
	if timeout > b.cfg.MaxRenderTimeout {
		timeout = b.cfg.MaxRenderTimeout
	}

	// 每个渲染任务使用独立的隐身 BrowserContext，避免 cookie/storage/cache/字形状态跨用户污染，
	// 且独立窗口确保并发渲染时各页面的 requestAnimationFrame 不会被后台标签页节流。
	tabCtx, tabCancel := chromedp.NewContext(b.rootCtx, chromedp.WithNewBrowserContext())
	defer func() {
		_ = chromedp.Cancel(tabCtx)
		tabCancel()
	}()

	jobBaseCtx, causeCancel := context.WithCancelCause(tabCtx)
	defer causeCancel(nil)

	jobCtx, timeoutCancel := context.WithTimeout(jobBaseCtx, timeout)
	defer timeoutCancel()

	// 将调用方 HTTP 请求取消同步到本次渲染上下文，但绝不取消常驻 rootCtx。
	stopCallerCancel := context.AfterFunc(ctx, func() {
		causeCancel(context.Cause(ctx))
	})
	defer stopCallerCancel()

	// 先订阅全部关键事件再开启 Fetch 拦截与导航，保证不丢任何早期事件。
	pausedEvents := chromedp.Events(jobCtx, fetch.RequestPaused)
	dialogEvents := chromedp.Events(jobCtx, page.JavascriptDialogOpening)
	crashEvents := chromedp.Events(jobCtx, inspector.TargetCrashed)
	exceptionEvents := chromedp.Events(jobCtx, runtime.ExceptionThrown)

	var (
		blockedCount atomic.Int64
		excMu        sync.Mutex
		lastJSExc    string
		eventWG      sync.WaitGroup
	)

	// 1. 网络白名单拦截器：只放行同源站点、data:/blob: 与 about:blank，其余全部立即阻断。
	eventWG.Add(1)
	go func() {
		defer eventWG.Done()
		var reqWG sync.WaitGroup
		defer reqWG.Wait()

		for ev, err := range pausedEvents {
			if err != nil {
				return
			}
			paused := ev
			reqWG.Add(1)
			go func() {
				defer reqWG.Done()
				if paused.ResponseStatusCode != 0 || paused.ResponseErrorReason != "" {
					_, _ = chromedp.Call(jobCtx, fetch.ContinueResponse, fetch.ContinueResponseParams{
						RequestID: paused.RequestID,
					})
					return
				}
				reqURL := ""
				if paused.Request != nil {
					reqURL = paused.Request.URL
				}
				if IsAllowedRenderRequest(reqURL, allowedOrigin) {
					_, _ = chromedp.Call(jobCtx, fetch.ContinueRequest, fetch.ContinueRequestParams{
						RequestID: paused.RequestID,
					})
					return
				}
				blockedCount.Add(1)
				b.logger.Debug().Str("blocked_url", reqURL).Msg("blocked non-allowlisted render subresource")
				_, _ = chromedp.Call(jobCtx, fetch.FailRequest, fetch.FailRequestParams{
					RequestID:   paused.RequestID,
					ErrorReason: network.ErrorReasonBlockedByClient,
				})
			}()
		}
	}()

	// 2. 自动关闭任意 JS 弹窗（alert/confirm/prompt），防止阻塞渲染标签页。
	eventWG.Add(1)
	go func() {
		defer eventWG.Done()
		for _, err := range dialogEvents {
			if err != nil {
				return
			}
			go func() {
				_, _ = chromedp.Call(jobCtx, page.HandleJavaScriptDialog, page.HandleJavaScriptDialogParams{
					Accept: false,
				})
			}()
		}
	}()

	// 3. 监听目标进程崩溃，第一时间中止任务而非傻等超时。
	eventWG.Add(1)
	go func() {
		defer eventWG.Done()
		for _, err := range crashEvents {
			if err != nil {
				return
			}
			causeCancel(ErrPageCrashed)
			return
		}
	}()

	// 4. 捕获页面未处理 JS 异常用于超时或失败诊断。
	eventWG.Add(1)
	go func() {
		defer eventWG.Done()
		for ev, err := range exceptionEvents {
			if err != nil {
				return
			}
			if ev.ExceptionDetails != nil {
				msg := ev.ExceptionDetails.Text
				if ev.ExceptionDetails.Exception != nil && ev.ExceptionDetails.Exception.Description != "" {
					msg = ev.ExceptionDetails.Exception.Description
				}
				excMu.Lock()
				if lastJSExc == "" {
					lastJSExc = msg
				}
				excMu.Unlock()
			}
		}
	}()

	defer func() {
		causeCancel(nil)
		eventWG.Wait()
	}()

	// 预配置渲染隔离环境：绕过 SW、锁定浅色主题、固定视口、在文档加载前注入载荷并开启 Fetch 拦截。
	setupErr := chromedp.Do(jobCtx,
		chromedp.Func(func(ctx context.Context, t *chromedp.Target) error {
			if _, err := cdp.Call(ctx, t, network.SetBypassServiceWorker, network.SetBypassServiceWorkerParams{
				Bypass: true,
			}); err != nil {
				return fmt.Errorf("bypass service worker: %w", err)
			}
			if _, err := cdp.Call(ctx, t, emulation.SetDeviceMetricsOverride, emulation.SetDeviceMetricsOverrideParams{
				Width:             paperSpec.ViewportWidth,
				Height:            paperSpec.ViewportHeight,
				DeviceScaleFactor: 1,
			}); err != nil {
				return fmt.Errorf("set viewport: %w", err)
			}
			if _, err := cdp.Call(ctx, t, emulation.SetEmulatedMedia, emulation.SetEmulatedMediaParams{
				Features: []*emulation.MediaFeature{
					{Name: "prefers-color-scheme", Value: "light"},
				},
			}); err != nil {
				return fmt.Errorf("emulate light color scheme: %w", err)
			}
			if _, err := cdp.Call(ctx, t, page.AddScriptToEvaluateOnNewDocument, page.AddScriptToEvaluateOnNewDocumentParams{
				Source: initScript,
			}); err != nil {
				return fmt.Errorf("inject print payload script: %w", err)
			}
			if _, err := cdp.Call(ctx, t, fetch.Enable, fetch.EnableParams{
				Patterns: []*fetch.RequestPattern{
					{URLPattern: "*", RequestStage: fetch.RequestStageRequest},
				},
			}); err != nil {
				return fmt.Errorf("enable fetch interception: %w", err)
			}
			return nil
		}),
	)
	if setupErr != nil {
		return RenderResult{}, b.classifyRenderError(jobCtx, ctx, setupErr, &excMu, &lastJSExc)
	}

	// 导航到内网纯净打印路由并校验主文档 HTTP 状态码，避免 404/500 傻等超时。
	navResp, err := chromedp.RunResponse(jobCtx, chromedp.Navigate(safeURL))
	if err != nil {
		return RenderResult{}, b.classifyRenderError(jobCtx, ctx, fmt.Errorf("navigate print page: %w", err), &excMu, &lastJSExc)
	}
	if navResp != nil && navResp.Status >= 400 {
		return RenderResult{}, fmt.Errorf("print route %s returned HTTP %d", safeURL, navResp.Status)
	}

	// 等待前端分页与字体就绪标志位。
	_, err = chromedp.Run(jobCtx, chromedp.Poll[bool](
		"window.__VIOLET_RESUME_PRINT_READY__ === true",
		chromedp.WithPollingInterval(50*time.Millisecond),
	))
	if err != nil {
		return RenderResult{}, b.classifyRenderError(jobCtx, ctx, fmt.Errorf("wait print ready: %w", err), &excMu, &lastJSExc)
	}

	// 在打印前再确认一次 document.fonts.ready（容忍异常，避免字体加载报错阻断打印）。
	_, _ = chromedp.Run(jobCtx, chromedp.Evaluate[bool](
		`(async () => { try { if (document.fonts && document.fonts.ready) { await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]); } } catch (_) {} return true; })()`,
		chromedp.EvalAwaitPromise,
	))

	// 读取前端实测页数，提前拦下超页简历，避免浪费 PDF 生成开销。
	jsPageCount, err := chromedp.Run(jobCtx, chromedp.Evaluate[int](
		"Number(window.__VIOLET_RESUME_PAGE_COUNT__) || 0",
	))
	if err != nil {
		return RenderResult{}, b.classifyRenderError(jobCtx, ctx, fmt.Errorf("read page count: %w", err), &excMu, &lastJSExc)
	}
	if jsPageCount > MaxResumePages {
		return RenderResult{}, fmt.Errorf("%w: reported %d pages (max %d)", ErrTooManyPages, jsPageCount, MaxResumePages)
	}

	// 切换至 print 媒体类型并保留浅色模式，确保 @media print 样式完全生效。
	if err := chromedp.Do(jobCtx, chromedp.Func(func(ctx context.Context, t *chromedp.Target) error {
		_, err := cdp.Call(ctx, t, emulation.SetEmulatedMedia, emulation.SetEmulatedMediaParams{
			Media: "print",
			Features: []*emulation.MediaFeature{
				{Name: "prefers-color-scheme", Value: "light"},
			},
		})
		return err
	})); err != nil {
		return RenderResult{}, b.classifyRenderError(jobCtx, ctx, fmt.Errorf("emulate print media: %w", err), &excMu, &lastJSExc)
	}

	pdfBytes, err := chromedp.Run(jobCtx, chromedp.PrintToPDF(
		chromedp.PDFPaper(paperSpec.Paper),
		chromedp.PDFMargin(0),
		chromedp.PDFPrintBackground(),
		chromedp.PDFPreferCSSPageSize(),
		chromedp.PDFOutlineAndTagged(),
	))
	if err != nil {
		return RenderResult{}, b.classifyRenderError(jobCtx, ctx, fmt.Errorf("print to pdf: %w", err), &excMu, &lastJSExc)
	}

	if len(pdfBytes) < 5 || !bytes.Equal(pdfBytes[:5], []byte("%PDF-")) {
		return RenderResult{}, errors.New("chromium returned invalid PDF bytes")
	}

	actualPages := CountPDFPages(pdfBytes)
	finalPages := jsPageCount
	if actualPages > 0 {
		finalPages = actualPages
	}
	if finalPages <= 0 {
		finalPages = 1
	}
	if finalPages > MaxResumePages {
		return RenderResult{}, fmt.Errorf("%w: generated %d pages (max %d)", ErrTooManyPages, finalPages, MaxResumePages)
	}

	return RenderResult{
		PDF:             pdfBytes,
		PageCount:       finalPages,
		BlockedRequests: blockedCount.Load(),
	}, nil
}

func (b *chromedpBrowser) classifyRenderError(
	jobCtx, callerCtx context.Context,
	err error,
	excMu *sync.Mutex,
	lastJSExc *string,
) error {
	if errors.Is(context.Cause(jobCtx), ErrPageCrashed) {
		return fmt.Errorf("%w: %v", ErrPageCrashed, err)
	}
	if callerCtx.Err() != nil {
		return callerCtx.Err()
	}

	excMu.Lock()
	jsErr := *lastJSExc
	excMu.Unlock()

	if errors.Is(err, context.DeadlineExceeded) || errors.Is(jobCtx.Err(), context.DeadlineExceeded) {
		if jsErr != "" {
			return fmt.Errorf("%w (page js exception: %s): %v", ErrRenderTimeout, jsErr, err)
		}
		return fmt.Errorf("%w: %v", ErrRenderTimeout, err)
	}
	if jsErr != "" {
		return fmt.Errorf("%w (page js exception: %s)", err, jsErr)
	}
	return err
}
