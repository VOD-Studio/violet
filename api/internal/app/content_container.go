package app

import (
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"

	appann "violet-api/internal/application/announcement"
	appproj "violet-api/internal/application/project"
	appreleases "violet-api/internal/application/releases"
	approadmap "violet-api/internal/application/roadmap"
	appshared "violet-api/internal/application/shared"
	infragithub "violet-api/internal/infrastructure/github"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	contenthttp "violet-api/internal/interfaces/http/handler/content"
)

// ContentContainer announcement + project 模块容器
type ContentContainer struct {
	ContentHandler      *contenthttp.Handler
	AnnouncementService *appann.Service
	ProjectService      *appproj.Service
}

// NewContentContainer 装配 announcement + project DDD 模块
func NewContentContainer(db *gorm.DB, bus appshared.EventBus, rdb *redis.Client, stars appproj.RepoStarsReader) *ContentContainer {
	annRepo := gormrepo.NewAnnouncementRepository(db)
	projRepo := gormrepo.NewProjectRepository(db)

	annSvc := appann.NewService(annRepo, bus).WithUnitOfWork(gormrepo.NewAnnouncementUnitOfWork(db))
	projSvc := appproj.NewService(projRepo).WithUnitOfWork(gormrepo.NewProjectUnitOfWork(db)).WithRoadmapSummaries(
		approadmap.NewProjectSummaryReader(gormrepo.NewRoadmapSummaryReader(db)),
	).WithReleaseSummaries(appreleases.NewPublicSummaryReader(infragithub.NewAdapter(), rdb)).WithRepoStars(stars)

	return &ContentContainer{
		ContentHandler:      contenthttp.NewHandler(annSvc, projSvc),
		AnnouncementService: annSvc,
		ProjectService:      projSvc,
	}
}
