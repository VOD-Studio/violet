package resume

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
	"github.com/rs/zerolog/log"
	"golang.org/x/sync/singleflight"

	appshared "violet-api/internal/application/shared"
	domainresume "violet-api/internal/domain/resume"
	domainsettings "violet-api/internal/domain/settings"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

const (
	// RenderRateLimitUserPerMin 登录用户缓存未命中实时渲染每分钟上限。
	RenderRateLimitUserPerMin = 10
	// RenderRateLimitAnonPerMin 匿名访客缓存未命中实时渲染每分钟上限。
	RenderRateLimitAnonPerMin = 3
)

// PDFDownloadResult 导出 PDF 成功后的二进制与元信息载体。
type PDFDownloadResult struct {
	Data       []byte
	Filename   string
	PageCount  int
	CacheHit   bool
	CacheKey   string
	IsDraft    bool
	ResumeID   string
}

// RenderRateLimiter 针对缓存未命中的实时 PDF 渲染执行限流（缓存命中不扣减额度）。
type RenderRateLimiter interface {
	Allow(ctx context.Context, identity string, authenticated bool) (bool, error)
}

// RedisRenderRateLimiter 基于 Redis 固定窗口计数器的实时渲染限流器。
// 当 Redis 未配置（如单测）时降级使用进程内内存窗口，防止漏保护。
type RedisRenderRateLimiter struct {
	rdb        *redis.Client
	userMax    int
	anonMax    int
	window     time.Duration
	mu         sync.Mutex
	memBuckets map[string]*memBucket
}

type memBucket struct {
	count   int
	resetAt time.Time
}

func NewRedisRenderRateLimiter(rdb *redis.Client) *RedisRenderRateLimiter {
	return &RedisRenderRateLimiter{
		rdb:        rdb,
		userMax:    RenderRateLimitUserPerMin,
		anonMax:    RenderRateLimitAnonPerMin,
		window:     time.Minute,
		memBuckets: make(map[string]*memBucket),
	}
}

func (l *RedisRenderRateLimiter) Allow(ctx context.Context, identity string, authenticated bool) (bool, error) {
	limit := l.anonMax
	scope := "anon"
	if authenticated {
		limit = l.userMax
		scope = "user"
	}
	id := strings.TrimSpace(identity)
	if id == "" {
		id = "unknown"
	}
	if l.rdb != nil {
		key := fmt.Sprintf("rl:resume-pdf-render:%s:%s", scope, id)
		n, err := l.rdb.Incr(ctx, key).Result()
		if err != nil {
			// fail-open：Redis 瞬时抖动不阻断合法导出，由渲染器自身并发槽位兜底
			return true, nil
		}
		if n == 1 {
			_ = l.rdb.Expire(ctx, key, l.window).Err()
		}
		return int(n) <= limit, nil
	}

	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	key := scope + ":" + id
	b, ok := l.memBuckets[key]
	if !ok || now.After(b.resetAt) {
		l.memBuckets[key] = &memBucket{count: 1, resetAt: now.Add(l.window)}
		return true, nil
	}
	b.count++
	return b.count <= limit, nil
}

// ExportService 编排简历 PDF 导出、内容寻址缓存、并发合并、头像内联与过期文件清理。
type ExportService struct {
	repo         domainresume.Repository
	pdfRepo      domainresume.PDFExportRepository
	shares       domainresume.ShareLinkRepository
	users        domainuser.UserRepository
	settings     domainsettings.SettingsStore
	renderer     domainresume.PDFRenderer
	storage      domainresume.PDFStorage
	inliner      domainresume.AvatarInliner
	limiter      RenderRateLimiter
	bus          appshared.EventBus
	publishedTTL time.Duration
	draftTTL     time.Duration
	sf           singleflight.Group
	now          func() time.Time
}

// NewExportService 构造简历 PDF 导出编排服务。
func NewExportService(
	repo domainresume.Repository,
	pdfRepo domainresume.PDFExportRepository,
	users domainuser.UserRepository,
	settings domainsettings.SettingsStore,
	renderer domainresume.PDFRenderer,
	storage domainresume.PDFStorage,
	inliner domainresume.AvatarInliner,
	limiter RenderRateLimiter,
	cacheTTLDays int,
) *ExportService {
	pubTTL := domainresume.DefaultPublishedPDFCacheTTL
	if cacheTTLDays > 0 {
		pubTTL = time.Duration(cacheTTLDays) * 24 * time.Hour
	}
	return &ExportService{
		repo:         repo,
		pdfRepo:      pdfRepo,
		users:        users,
		settings:     settings,
		renderer:     renderer,
		storage:      storage,
		inliner:      inliner,
		limiter:      limiter,
		publishedTTL: pubTTL,
		draftTTL:     domainresume.DefaultDraftPDFCacheTTL,
		now:          func() time.Time { return time.Now().UTC() },
	}
}

// ExportMinePDF 导出本人简历 PDF（target 支持 draft / published，默认 published 若已发布否则 draft）。
func (s *ExportService) ExportMinePDF(ctx context.Context, ownerIDStr, resumeIDStr, target string) (PDFDownloadResult, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(ownerIDStr, resumeIDStr)
	if err != nil {
		return PDFDownloadResult{}, err
	}
	r, err := findOwnedFromRepo(ctx, s.repo, ownerID, resumeID)
	if err != nil {
		return PDFDownloadResult{}, err
	}

	normTarget := strings.ToLower(strings.TrimSpace(target))
	isDraft := false
	var doc domainresume.Document
	tplID := r.TemplateID()
	theme := r.ThemeConfig()
	locale := r.Locale()
	title := r.Title()
	switch normTarget {
	case "draft":
		isDraft = true
		doc = r.DraftDoc()
	case "published":
		pub := r.Published()
		if pub == nil {
			return PDFDownloadResult{}, domainresume.ErrNotPublished
		}
		doc = pub.Document
		tplID = pub.TemplateID
		theme = pub.ThemeConfig
		locale = pub.Locale
		title = pub.Title
	default:
		if pub := r.Published(); pub != nil {
			doc = pub.Document
			tplID = pub.TemplateID
			theme = pub.ThemeConfig
			locale = pub.Locale
			title = pub.Title
		} else {
			isDraft = true
			doc = r.DraftDoc()
		}
	}

	payload := domainresume.PDFRenderPayload{
		Document:    doc,
		TemplateID:  tplID,
		ThemeConfig: theme,
		Locale:      locale,
	}
	ttl := s.publishedTTL
	if isDraft {
		ttl = s.draftTTL
	}
	res, err := s.renderOrCached(ctx, r.GetID(), payload, ttl, ownerID.String(), true)
	if err != nil {
		return PDFDownloadResult{}, err
	}
	res.Filename = buildPDFFilename(doc.Basics.Name, title, isDraft)
	res.IsDraft = isDraft
	res.ResumeID = r.GetID().String()
	return res, nil
}

// ExportUserPublicPDF 导出指定用户的公开主简历（严格执行服务端脱敏与 allow_pdf 校验）。
func (s *ExportService) ExportUserPublicPDF(ctx context.Context, rawUsername, clientIdentity string, authenticated bool) (PDFDownloadResult, error) {
	username, err := domainuser.ParseUsername(strings.TrimSpace(rawUsername))
	if err != nil {
		return PDFDownloadResult{}, domainresume.ErrPublicNotFound
	}
	u, err := s.users.FindByUsername(ctx, username)
	if err != nil {
		if errors.Is(err, domainuser.ErrNotFound) {
			return PDFDownloadResult{}, domainresume.ErrPublicNotFound
		}
		return PDFDownloadResult{}, err
	}
	if !u.CanLogin() {
		return PDFDownloadResult{}, domainresume.ErrPublicNotFound
	}
	r, err := s.repo.FindPrimaryPublicByOwner(ctx, u.GetID())
	if err != nil {
		if errors.Is(err, domainresume.ErrNotFound) || errors.Is(err, domainresume.ErrPublicNotFound) {
			return PDFDownloadResult{}, domainresume.ErrPublicNotFound
		}
		return PDFDownloadResult{}, err
	}
	if !r.PublicAllowPDF() {
		return PDFDownloadResult{}, domainresume.ErrPDFNotAllowed
	}
	pub := r.Published()
	maskedDoc := r.PublicView()
	if pub == nil || maskedDoc == nil {
		return PDFDownloadResult{}, domainresume.ErrPublicNotFound
	}
	payload := domainresume.PDFRenderPayload{
		Document:    *maskedDoc,
		TemplateID:  pub.TemplateID,
		ThemeConfig: pub.ThemeConfig,
		Locale:      pub.Locale,
		Watermark:   r.PublicPrivacyMask().Watermark,
	}
	res, err := s.renderOrCached(ctx, r.GetID(), payload, s.publishedTTL, clientIdentity, authenticated)
	if err != nil {
		return PDFDownloadResult{}, err
	}
	res.Filename = buildPDFFilename(maskedDoc.Basics.Name, pub.Title, false)
	res.IsDraft = false
	res.ResumeID = r.GetID().String()
	return res, nil
}

// SetShareLinkRepository 绑定私密短链仓储，用于在短链 PDF 导出成功后累加下载计数。
func (s *ExportService) SetShareLinkRepository(shares domainresume.ShareLinkRepository) {
	s.shares = shares
}

// ExportSharedPDF 导出私密分享短链对应的脱敏版 PDF。
// 严格应用该短链自身的 PrivacyMask、页脚水印与同次发布冻结的模板/主题配置，
// 使不同脱敏组合天然拥有独立内容寻址缓存键且不受草稿改版影响。
func (s *ExportService) ExportSharedPDF(
	ctx context.Context,
	link *domainresume.ShareLink,
	r *domainresume.Resume,
	clientIdentity string,
	authenticated bool,
) (PDFDownloadResult, error) {
	if link == nil || r == nil || r.Published() == nil {
		return PDFDownloadResult{}, domainresume.ErrShareNotFound
	}
	if !link.AllowPDF() {
		return PDFDownloadResult{}, domainresume.ErrPDFNotAllowed
	}
	pub := r.Published()
	maskedDoc := domainresume.ApplyPrivacyMask(pub.Document, link.PrivacyMask())
	payload := domainresume.PDFRenderPayload{
		Document:    maskedDoc,
		TemplateID:  pub.TemplateID,
		ThemeConfig: pub.ThemeConfig,
		Locale:      pub.Locale,
		Watermark:   link.PrivacyMask().Watermark,
	}
	res, err := s.renderOrCached(ctx, r.GetID(), payload, s.publishedTTL, clientIdentity, authenticated)
	if err != nil {
		return PDFDownloadResult{}, err
	}
	if s.shares != nil {
		_ = s.shares.IncrementDownload(ctx, link.ID(), s.now())
	}
	res.Filename = buildPDFFilename(maskedDoc.Basics.Name, pub.Title, false)
	res.IsDraft = false
	res.ResumeID = r.GetID().String()
	return res, nil
}

// ExportSiteDefaultPDF 导出站点 /resume 快捷入口绑定的默认公开主简历 PDF。
func (s *ExportService) ExportSiteDefaultPDF(ctx context.Context, clientIdentity string, authenticated bool) (PDFDownloadResult, error) {
	if s.settings == nil {
		return PDFDownloadResult{}, domainresume.ErrPublicNotFound
	}
	m, err := s.settings.GetAll(ctx)
	if err != nil {
		return PDFDownloadResult{}, shared.Internal("读取简历配置失败", err)
	}
	defaultUsername := strings.TrimSpace(m[domainresume.SettingKeyDefaultUsername])
	if defaultUsername == "" {
		return PDFDownloadResult{}, domainresume.ErrPublicNotFound
	}
	return s.ExportUserPublicPDF(ctx, defaultUsername, clientIdentity, authenticated)
}

// GetRendererHealth 返回渲染服务实时健康快照与有效缓存占用（供后台简历治理页监控）。
func (s *ExportService) GetRendererHealth(ctx context.Context) domainresume.RendererHealth {
	var snap domainresume.RendererHealth
	if s.renderer == nil {
		snap = domainresume.RendererHealth{
			Configured: false,
			Healthy:    false,
			Message:    "渲染器适配器未初始化",
		}
	} else {
		snap = s.renderer.Health(ctx)
	}
	if s.pdfRepo != nil {
		if cnt, totalBytes, err := s.pdfRepo.Stats(ctx, s.now()); err == nil {
			snap.CacheFileCount = cnt
			snap.CacheTotalBytes = totalBytes
		}
	}
	return snap
}

// SetEventBus 注入领域事件总线，用于记录管理员手动重启渲染器等治理审计日志。
func (s *ExportService) SetEventBus(bus appshared.EventBus) {
	s.bus = bus
}

// RestartRenderer 请求内网渲染服务排空在途任务并平滑滚动重启常驻 Chromium 实例。
func (s *ExportService) RestartRenderer(ctx context.Context) error {
	if s.renderer == nil || !s.renderer.IsConfigured() {
		return domainresume.ErrPDFRendererUnavailable
	}
	if err := s.renderer.Restart(ctx); err != nil {
		return err
	}
	if s.bus != nil {
		evt := domainresume.NewResumeRendererRestarted(s.renderer.RendererVersion())
		_ = s.bus.Publish(ctx, []shared.DomainEvent{evt})
	}
	return nil
}

// CleanupExpiredPDFs 清理过期 PDF 缓存文件与数据库记录。
func (s *ExportService) CleanupExpiredPDFs(ctx context.Context) (int, error) {
	if s.pdfRepo == nil {
		return 0, nil
	}
	expired, err := s.pdfRepo.ListExpired(ctx, s.now(), 200)
	if err != nil {
		return 0, err
	}
	if len(expired) == 0 {
		return 0, nil
	}
	ids := make([]shared.ID, 0, len(expired))
	for _, rec := range expired {
		if s.storage != nil && rec.StorageKey != "" {
			if delErr := s.storage.Delete(ctx, rec.StorageKey); delErr != nil {
				log.Warn().Err(delErr).Str("storage_key", rec.StorageKey).Msg("清理过期简历 PDF 文件失败")
			}
		}
		ids = append(ids, rec.ID)
	}
	if err := s.pdfRepo.DeleteByIDs(ctx, ids); err != nil {
		return 0, err
	}
	return len(ids), nil
}

// RunCleanupLoop 周期性后台清理过期 PDF 缓存。
func (s *ExportService) RunCleanupLoop(ctx context.Context) {
	ticker := time.NewTicker(6 * time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if n, err := s.CleanupExpiredPDFs(ctx); err != nil {
				log.Warn().Err(err).Msg("定期清理过期简历 PDF 缓存失败")
			} else if n > 0 {
				log.Info().Int("cleaned", n).Msg("已清理过期简历 PDF 缓存")
			}
		}
	}
}

func (s *ExportService) renderOrCached(
	ctx context.Context,
	resumeID shared.ID,
	payload domainresume.PDFRenderPayload,
	ttl time.Duration,
	rateIdentity string,
	authenticated bool,
) (PDFDownloadResult, error) {
	if s.renderer == nil || !s.renderer.IsConfigured() {
		return PDFDownloadResult{}, domainresume.ErrPDFRendererUnavailable
	}

	cacheKey := domainresume.PDFCacheKey(payload, s.renderer.RendererVersion())

	// 1. 优先命中磁盘与数据库缓存（不消耗实时渲染限流额度）
	if hit, ok := s.tryReadCache(ctx, cacheKey); ok {
		return hit, nil
	}

	// 2. Singleflight 合并同 cache_key 并发渲染，仅在真正触发渲染前扣减限流额度，
	// 避免同一份简历被并发点击时重复扣额度或打爆 Chromium。
	v, err, _ := s.sf.Do(cacheKey, func() (any, error) {
		// double-check 缓存，避免排队后重复渲染
		if hit, ok := s.tryReadCache(ctx, cacheKey); ok {
			return hit, nil
		}

		if s.limiter != nil {
			allowed, lErr := s.limiter.Allow(ctx, rateIdentity, authenticated)
			if lErr == nil && !allowed {
				return PDFDownloadResult{}, domainresume.ErrPDFRateLimited
			}
		}

		renderPayload := payload
		if s.inliner != nil && strings.TrimSpace(renderPayload.Document.Basics.AvatarURL) != "" {
			renderPayload.Document.Basics.AvatarURL = s.inliner.Inline(ctx, renderPayload.Document.Basics.AvatarURL)
		} else {
			// 未配置内联器时强制清空头像路径，杜绝渲染器发起外联
			renderPayload.Document.Basics.AvatarURL = ""
		}

		rendered, rErr := s.renderer.Render(ctx, renderPayload)
		if rErr != nil {
			return PDFDownloadResult{}, rErr
		}

		storageKey := fmt.Sprintf("%s/%s.pdf", cacheKey[:2], cacheKey)
		if s.storage != nil {
			if saveErr := s.storage.Save(ctx, storageKey, rendered.Data); saveErr != nil {
				log.Warn().Err(saveErr).Str("cache_key", cacheKey).Msg("持久化简历 PDF 缓存文件失败")
				storageKey = ""
			}
		}

		if s.pdfRepo != nil && storageKey != "" {
			now := s.now()
			rec := &domainresume.PDFExport{
				ID:         shared.NewID(),
				ResumeID:   resumeID,
				CacheKey:   cacheKey,
				Status:     domainresume.PDFStatusReady,
				StorageKey: storageKey,
				FileSize:   int64(len(rendered.Data)),
				PageCount:  rendered.PageCount,
				ExpiresAt:  now.Add(ttl),
				CreatedAt:  now,
				UpdatedAt:  now,
			}
			if uErr := s.pdfRepo.Upsert(ctx, rec); uErr != nil {
				log.Warn().Err(uErr).Str("cache_key", cacheKey).Msg("写入简历 PDF 缓存元数据失败")
			}
		}

		return PDFDownloadResult{
			Data:      rendered.Data,
			PageCount: rendered.PageCount,
			CacheHit:  false,
			CacheKey:  cacheKey,
		}, nil
	})
	if err != nil {
		return PDFDownloadResult{}, err
	}
	return v.(PDFDownloadResult), nil
}

func (s *ExportService) tryReadCache(ctx context.Context, cacheKey string) (PDFDownloadResult, bool) {
	if s.pdfRepo == nil || s.storage == nil {
		return PDFDownloadResult{}, false
	}
	rec, err := s.pdfRepo.FindReadyByCacheKey(ctx, cacheKey, s.now())
	if err != nil || rec == nil || rec.StorageKey == "" {
		return PDFDownloadResult{}, false
	}
	data, err := s.storage.Read(ctx, rec.StorageKey)
	if err != nil || len(data) < 5 {
		return PDFDownloadResult{}, false
	}
	return PDFDownloadResult{
		Data:      data,
		PageCount: rec.PageCount,
		CacheHit:  true,
		CacheKey:  cacheKey,
	}, true
}

func buildPDFFilename(name, title string, isDraft bool) string {
	base := strings.TrimSpace(name)
	t := strings.TrimSpace(title)
	if base != "" && t != "" && !strings.Contains(t, base) {
		base = base + "-" + t
	} else if base == "" {
		base = t
	}
	if base == "" {
		base = "resume"
	}
	if isDraft {
		base += "-草稿"
	}
	replacer := strings.NewReplacer("/", "_", "\\", "_", ":", "_", "*", "_", "?", "_", "\"", "_", "<", "_", ">", "_", "|", "_", "\r", "", "\n", "")
	clean := strings.TrimSpace(replacer.Replace(base))
	if clean == "" {
		clean = "resume"
	}
	return clean + ".pdf"
}
