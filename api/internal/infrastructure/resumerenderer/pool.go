package resumerenderer

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/rs/zerolog"
)

// HealthSnapshot 描述渲染服务的实时健康状态与容量指标，与后端 resumepdf.Client 字段契约对齐。
type HealthSnapshot struct {
	OK                bool   `json:"ok"`
	BrowserConnected  bool   `json:"browser_connected"`
	ChromiumVersion   string `json:"chromium_version,omitempty"`
	ActiveJobs        int    `json:"active_jobs"`
	QueuedJobs        int    `json:"queued_jobs"`
	MaxConcurrent     int    `json:"max_concurrent"`
	MaxQueue          int    `json:"max_queue"`
	TotalRendered     int64  `json:"total_rendered"`
	TotalFailed       int64  `json:"total_failed"`
	BrowserRestarts   int64  `json:"browser_restarts"`
	RssMB             int    `json:"rss_mb"`
	MaxBrowserRssMB   int    `json:"max_browser_rss_mb"`
	MaxJobsPerBrowser int64  `json:"max_jobs_per_browser"`
	RendererVersion   string `json:"renderer_version"`
}

// managedBrowser 记录一个常驻 Chromium 实例及其当前在途渲染引用计数，
// 保证平滑滚动重启时绝不强杀正在打印中的并发任务。
type managedBrowser struct {
	inst            BrowserInstance
	inFlight        int
	jobsCompleted   int64
	retired         bool
	retiredDoneChan chan struct{}
	closeDoneOnce   sync.Once
}

func (mb *managedBrowser) signalRetiredDrained() {
	mb.closeDoneOnce.Do(func() {
		close(mb.retiredDoneChan)
	})
}

// Pool 管理常驻 Chromium 进程生命周期、并发槽位、有界排队、崩溃自愈与平滑滚动重启。
type Pool struct {
	cfg      Config
	logger   zerolog.Logger
	launcher BrowserLauncher
	rssFn    func(browserPID int) int

	mu             sync.Mutex
	slotCond       *sync.Cond
	current        *managedBrowser
	restarting     bool
	closing        bool
	activeJobs     int
	queuedJobs     int
	totalRendered  int64
	totalFailed    int64
	browserRestart int64

	// browserOpMu 串行化浏览器启动与关闭，避免并发任务同时拉起多个 Chromium 进程。
	browserOpMu sync.Mutex
}

// PoolOption 允许在测试中注入自定义的浏览器启动器或 RSS 探针。
type PoolOption func(*Pool)

// WithLauncher 覆盖默认的 LaunchChromedpBrowser 启动器。
func WithLauncher(fn BrowserLauncher) PoolOption {
	return func(p *Pool) {
		if fn != nil {
			p.launcher = fn
		}
	}
}

// WithRSSProbe 覆盖默认的 ProcessTreeRssMB 内存采样函数。
func WithRSSProbe(fn func(browserPID int) int) PoolOption {
	return func(p *Pool) {
		if fn != nil {
			p.rssFn = fn
		}
	}
}

// NewPool 构造渲染器池；浏览器实例按需懒启动，也可调用 Warmup 提前预热。
func NewPool(cfg Config, logger zerolog.Logger, opts ...PoolOption) (*Pool, error) {
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	p := &Pool{
		cfg:      cfg,
		logger:   logger,
		launcher: LaunchChromedpBrowser,
		rssFn:    ProcessTreeRssMB,
	}
	p.slotCond = sync.NewCond(&p.mu)
	for _, opt := range opts {
		opt(p)
	}
	return p, nil
}

// Warmup 预启动常驻 Chromium 实例，让首个导出请求无需承担冷启动延迟。
func (p *Pool) Warmup(ctx context.Context) error {
	mb, err := p.acquireBrowser(ctx)
	if err != nil {
		return err
	}
	p.releaseBrowser(mb, false)
	return nil
}

// Render 排队获取并发渲染槽位、获取健康浏览器实例并执行单次 PDF 渲染。
// 若底层浏览器在执行期间意外崩溃，会标记失效并在仍有剩余预算时自动拉起新浏览器重试一次。
func (p *Pool) Render(ctx context.Context, req RenderRequest) (RenderResult, error) {
	// 前置快速校验，非法输入不占排队槽位也不触发浏览器冷启动。
	if _, err := NormalizePaperSize(req.PaperSize); err != nil {
		return RenderResult{}, err
	}
	if _, err := BuildPayloadInitScript(req.Payload); err != nil {
		return RenderResult{}, err
	}

	if err := p.acquireSlot(ctx); err != nil {
		return RenderResult{}, err
	}
	defer p.releaseSlot()

	var lastErr error
	for attempt := 0; attempt < 2; attempt++ {
		mb, err := p.acquireBrowser(ctx)
		if err != nil {
			p.recordFailure()
			return RenderResult{}, err
		}

		res, err := mb.inst.Render(ctx, req)
		if err == nil {
			p.recordSuccess()
			p.releaseBrowser(mb, true)
			return res, nil
		}

		lastErr = err
		browserDied := !mb.inst.Connected() || errors.Is(err, ErrPageCrashed)
		if browserDied {
			p.retireBrowserAsync(mb, "browser disconnected or target crashed")
		} else {
			p.releaseBrowser(mb, false)
		}

		// 只有因浏览器崩溃断开且调用方未取消时，才自动拉起新浏览器重试一次。
		if !browserDied || ctx.Err() != nil || errors.Is(err, ErrTooManyPages) || errors.Is(err, ErrInvalidInput) {
			break
		}
		p.logger.Warn().Err(err).Int("attempt", attempt+1).Msg("retrying render on fresh chromium instance after crash")
	}

	p.recordFailure()
	return RenderResult{}, lastErr
}

// Health 返回服务实时健康与负载快照，不阻塞在途渲染任务。
func (p *Pool) Health() HealthSnapshot {
	p.mu.Lock()
	active := p.activeJobs
	queued := p.queuedJobs
	totalRendered := p.totalRendered
	totalFailed := p.totalFailed
	restarts := p.browserRestart
	closing := p.closing
	mb := p.current
	p.mu.Unlock()

	connected := false
	pid := 0
	chromeVer := ""
	if mb != nil && mb.inst != nil {
		connected = mb.inst.Connected()
		pid = mb.inst.PID()
		chromeVer = mb.inst.Version()
	}

	return HealthSnapshot{
		OK:                !closing,
		BrowserConnected:  connected,
		ChromiumVersion:   chromeVer,
		ActiveJobs:        active,
		QueuedJobs:        queued,
		MaxConcurrent:     p.cfg.MaxConcurrent,
		MaxQueue:          p.cfg.MaxQueue,
		TotalRendered:     totalRendered,
		TotalFailed:       totalFailed,
		BrowserRestarts:   restarts,
		RssMB:             p.rssFn(pid),
		MaxBrowserRssMB:   p.cfg.MaxBrowserRssMB,
		MaxJobsPerBrowser: p.cfg.MaxJobsPerBrowser,
		RendererVersion:   p.cfg.RendererVersion,
	}
}

// TriggerRestart 触发一次手动平滑滚动重启：标记当前 Chromium 实例退役，待在途任务排空后关闭，
// 下一个请求或异步预热会自动拉起全新的浏览器实例。
func (p *Pool) TriggerRestart() bool {
	p.mu.Lock()
	mb := p.current
	if mb == nil || mb.retired || p.closing {
		p.mu.Unlock()
		return false
	}
	mb.retired = true
	p.current = nil
	p.browserRestart++
	closeNow := mb.inFlight == 0
	p.mu.Unlock()

	p.logger.Info().Msg("manual graceful chromium restart requested")
	if closeNow {
		mb.signalRetiredDrained()
		go func() {
			closeCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			_ = mb.inst.Close(closeCtx)
		}()
	}
	return true
}

// Close 优雅停机：拒绝新请求、等待在途任务完成（受 ctx 截止时间约束）并关闭常驻 Chromium 进程。
func (p *Pool) Close(ctx context.Context) error {
	p.mu.Lock()
	if p.closing {
		p.mu.Unlock()
		return nil
	}
	p.closing = true
	p.slotCond.Broadcast()
	p.mu.Unlock()

	// 等待在途任务收尾，受 ctx 超时控制。
	drainDone := make(chan struct{})
	go func() {
		p.mu.Lock()
		for p.activeJobs > 0 {
			p.slotCond.Wait()
		}
		p.mu.Unlock()
		close(drainDone)
	}()

	select {
	case <-drainDone:
	case <-ctx.Done():
	}

	p.browserOpMu.Lock()
	defer p.browserOpMu.Unlock()

	p.mu.Lock()
	mb := p.current
	p.current = nil
	p.mu.Unlock()

	if mb != nil && mb.inst != nil {
		closeCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return mb.inst.Close(closeCtx)
	}
	return nil
}

// acquireSlot 获取一个并发槽位；槽位满时进入有界等待队列并响应 ctx 取消。
func (p *Pool) acquireSlot(ctx context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()

	if p.closing {
		return ErrShuttingDown
	}
	if p.activeJobs < p.cfg.MaxConcurrent {
		p.activeJobs++
		return nil
	}
	if p.queuedJobs >= p.cfg.MaxQueue {
		return ErrQueueFull
	}

	p.queuedJobs++
	// ctx 取消时主动广播唤醒等待中的 goroutine，避免退出延迟。
	stopCancel := context.AfterFunc(ctx, func() {
		p.mu.Lock()
		p.slotCond.Broadcast()
		p.mu.Unlock()
	})
	defer stopCancel()

	for {
		if p.closing {
			p.queuedJobs--
			return ErrShuttingDown
		}
		if ctx.Err() != nil {
			p.queuedJobs--
			return ctx.Err()
		}
		if p.activeJobs < p.cfg.MaxConcurrent {
			p.queuedJobs--
			p.activeJobs++
			return nil
		}
		p.slotCond.Wait()
	}
}

func (p *Pool) releaseSlot() {
	p.mu.Lock()
	if p.activeJobs > 0 {
		p.activeJobs--
	}
	p.slotCond.Broadcast()
	p.mu.Unlock()
}

// acquireBrowser 返回一个健康、未退役的常驻浏览器实例并增加其在途引用计数。
func (p *Pool) acquireBrowser(ctx context.Context) (*managedBrowser, error) {
	// 快速路径：已有健康浏览器且未触发重启。
	p.mu.Lock()
	if p.closing {
		p.mu.Unlock()
		return nil, ErrShuttingDown
	}
	if p.current != nil && !p.current.retired && p.current.inst.Connected() && !p.restarting {
		mb := p.current
		mb.inFlight++
		p.mu.Unlock()
		return mb, nil
	}
	p.mu.Unlock()

	// 慢路径：串行处理冷启动或平滑滚动重启。
	p.browserOpMu.Lock()
	defer p.browserOpMu.Unlock()

	p.mu.Lock()
	if p.closing {
		p.mu.Unlock()
		return nil, ErrShuttingDown
	}
	if p.current != nil && !p.current.retired && p.current.inst.Connected() {
		mb := p.current
		mb.inFlight++
		p.mu.Unlock()
		return mb, nil
	}
	old := p.current
	p.current = nil
	p.mu.Unlock()

	if old != nil {
		p.closeManagedBrowser(ctx, old)
	}

	launchCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	inst, err := p.launcher(launchCtx, p.cfg, p.logger)
	if err != nil {
		return nil, fmt.Errorf("ensure chromium browser: %w", err)
	}

	mb := &managedBrowser{
		inst:            inst,
		inFlight:        1,
		retiredDoneChan: make(chan struct{}),
	}

	p.mu.Lock()
	if p.closing {
		p.mu.Unlock()
		_ = inst.Close(context.Background())
		return nil, ErrShuttingDown
	}
	p.current = mb
	p.restarting = false
	p.mu.Unlock()

	return mb, nil
}

// releaseBrowser 递减在途引用计数；若达到任务数或内存阈值，触发平滑滚动重启（等待其他并发任务排空后关闭旧实例）。
func (p *Pool) releaseBrowser(mb *managedBrowser, completedJob bool) {
	var (
		shouldCloseNow bool
		triggerRetire  bool
		retireReason   string
		checkRSSPID    int
	)

	p.mu.Lock()
	if mb.inFlight > 0 {
		mb.inFlight--
	}
	if completedJob {
		mb.jobsCompleted++
	}

	if mb.retired && mb.inFlight == 0 {
		shouldCloseNow = true
	} else if !mb.retired && p.current == mb && !p.closing {
		if mb.jobsCompleted >= p.cfg.MaxJobsPerBrowser {
			triggerRetire = true
			retireReason = fmt.Sprintf("reached max_jobs_per_browser (%d)", p.cfg.MaxJobsPerBrowser)
			mb.retired = true
			p.current = nil
			p.browserRestart++
			if mb.inFlight == 0 {
				shouldCloseNow = true
			}
		} else if completedJob && p.cfg.MaxBrowserRssMB > 0 {
			checkRSSPID = mb.inst.PID()
		}
	}
	p.mu.Unlock()

	// 在锁外采样进程树 RSS，避免 /proc 系统调用阻塞并发槽位调度。
	if !triggerRetire && completedJob && p.cfg.MaxBrowserRssMB > 0 {
		if rssMB := p.rssFn(checkRSSPID); rssMB >= p.cfg.MaxBrowserRssMB {
			p.mu.Lock()
			if !mb.retired && p.current == mb && !p.closing {
				triggerRetire = true
				retireReason = fmt.Sprintf("rss %dMB exceeded max_browser_rss_mb %dMB", rssMB, p.cfg.MaxBrowserRssMB)
				mb.retired = true
				p.current = nil
				p.browserRestart++
				if mb.inFlight == 0 {
					shouldCloseNow = true
				}
			}
			p.mu.Unlock()
		}
	}

	if triggerRetire {
		p.logger.Info().Str("reason", retireReason).Msg("retiring chromium instance for rolling restart")
	}
	if shouldCloseNow {
		mb.signalRetiredDrained()
		go func() {
			closeCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			_ = mb.inst.Close(closeCtx)
		}()
	}
}

func (p *Pool) retireBrowserAsync(mb *managedBrowser, reason string) {
	var shouldCloseNow bool
	p.mu.Lock()
	if mb.inFlight > 0 {
		mb.inFlight--
	}
	if !mb.retired {
		mb.retired = true
		if p.current == mb {
			p.current = nil
		}
		p.browserRestart++
	}
	if mb.inFlight == 0 {
		shouldCloseNow = true
	}
	p.mu.Unlock()

	p.logger.Warn().Str("reason", reason).Msg("retiring unhealthy chromium instance")
	if shouldCloseNow {
		mb.signalRetiredDrained()
		go func() {
			closeCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			_ = mb.inst.Close(closeCtx)
		}()
	}
}

func (p *Pool) closeManagedBrowser(ctx context.Context, mb *managedBrowser) {
	p.mu.Lock()
	if !mb.retired {
		mb.retired = true
	}
	waitNeeded := mb.inFlight > 0
	p.mu.Unlock()

	if waitNeeded {
		select {
		case <-mb.retiredDoneChan:
		case <-ctx.Done():
		case <-time.After(10 * time.Second):
		}
	}
	closeCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = mb.inst.Close(closeCtx)
}

func (p *Pool) recordSuccess() {
	p.mu.Lock()
	p.totalRendered++
	p.mu.Unlock()
}

func (p *Pool) recordFailure() {
	p.mu.Lock()
	p.totalFailed++
	p.mu.Unlock()
}
