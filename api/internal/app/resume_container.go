package app

import (
	"gorm.io/gorm"

	appresume "blog-api/internal/application/resume"
	appshared "blog-api/internal/application/shared"
	domainsettings "blog-api/internal/domain/settings"
	gormrepo "blog-api/internal/infrastructure/persistence/gorm"
	resumehttp "blog-api/internal/interfaces/http/handler/resume"
)

// ResumeContainer 装配多用户简历模块的全部层级依赖。
type ResumeContainer struct {
	Handler *resumehttp.Handler
	Service *appresume.Service
}

func NewResumeContainer(db *gorm.DB, settingsStore domainsettings.SettingsStore, bus appshared.EventBus) *ResumeContainer {
	repo := gormrepo.NewResumeRepository(db)
	revRepo := gormrepo.NewResumeRevisionRepository(db)
	uow := gormrepo.NewResumeUnitOfWork(db)
	userRepo := gormrepo.NewUserRepository(db)
	service := appresume.NewService(repo, revRepo, uow, userRepo, settingsStore, bus)
	return &ResumeContainer{
		Handler: resumehttp.NewHandler(service),
		Service: service,
	}
}
