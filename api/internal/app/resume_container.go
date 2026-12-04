package app

import (
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"

	"violet-api/config"
	appresume "violet-api/internal/application/resume"
	appshared "violet-api/internal/application/shared"
	domainsettings "violet-api/internal/domain/settings"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	"violet-api/internal/infrastructure/resumepdf"
	resumehttp "violet-api/internal/interfaces/http/handler/resume"
)

// ResumeContainer 装配多用户简历模块、私密短链分享与服务端 PDF 导出链路的全部依赖。
type ResumeContainer struct {
	Handler       *resumehttp.Handler
	Service       *appresume.Service
	ShareService  *appresume.ShareService
	ExportService *appresume.ExportService
}

func NewResumeContainer(
	db *gorm.DB,
	rdb *redis.Client,
	cfg *config.Config,
	settingsStore domainsettings.SettingsStore,
	bus appshared.EventBus,
) *ResumeContainer {
	repo := gormrepo.NewResumeRepository(db)
	revRepo := gormrepo.NewResumeRevisionRepository(db)
	pdfRepo := gormrepo.NewResumePDFExportRepository(db)
	shareRepo := gormrepo.NewResumeShareLinkRepository(db)
	uow := gormrepo.NewResumeUnitOfWork(db)
	userRepo := gormrepo.NewUserRepository(db)
	service := appresume.NewService(repo, revRepo, uow, userRepo, settingsStore, bus)
	service.SetShareLinkRepository(shareRepo)

	shareService := appresume.NewShareService(repo, shareRepo, userRepo, []byte(cfg.ResourceSigningKey))

	renderer := resumepdf.NewClient(
		cfg.ResumePDF.RendererURL,
		cfg.ResumePDF.RendererToken,
		cfg.ResumePDF.TimeoutSecs,
		cfg.ResumePDF.RendererVersion,
	)
	storage := resumepdf.NewDiskStorage(cfg.ResumePDF.CacheDir)
	inliner := resumepdf.NewLocalAvatarInliner(cfg.UploadDir, cfg.UploadPathPrefix)
	limiter := appresume.NewRedisRenderRateLimiter(rdb)
	exportService := appresume.NewExportService(
		repo, pdfRepo, userRepo, settingsStore, renderer, storage, inliner, limiter, cfg.ResumePDF.CacheTTLDays,
	)
	exportService.SetShareLinkRepository(shareRepo)
	exportService.SetEventBus(bus)

	return &ResumeContainer{
		Handler:       resumehttp.NewHandler(service, exportService, shareService, cfg.Cookie),
		Service:       service,
		ShareService:  shareService,
		ExportService: exportService,
	}
}
