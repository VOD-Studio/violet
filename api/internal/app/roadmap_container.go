package app

import (
	approadmap "violet-api/internal/application/roadmap"
	appshared "violet-api/internal/application/shared"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	roadmaphttp "violet-api/internal/interfaces/http/handler/roadmap"
	"violet-api/internal/middleware"

	"gorm.io/gorm"
)

type RoadmapContainer struct {
	Handler         *roadmaphttp.Handler
	Service         *approadmap.Service
	Relations       *roadmaphttp.RelationHandler
	RelationService *approadmap.RelationService
}

func NewRoadmapContainer(db *gorm.DB, checker middleware.PermissionChecker, bus appshared.EventBus) *RoadmapContainer {
	repo := gormrepo.NewRoadmapRepository(db)
	relations := approadmap.NewRelationService(gormrepo.NewRoadmapRelationRepository(db), checker, bus)
	service := approadmap.NewService(repo, gormrepo.NewProjectRepository(db), checker, bus, approadmap.WithRelations(relations))
	return &RoadmapContainer{
		Handler: roadmaphttp.NewHandler(service), Service: service,
		Relations: roadmaphttp.NewRelationHandler(relations), RelationService: relations,
	}
}
