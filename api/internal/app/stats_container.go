package app

import (
	"gorm.io/gorm"

	appstats "violet-api/internal/application/stats"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	statshttp "violet-api/internal/interfaces/http/handler/stats"
)

// StatsContainer 仪表盘统计模块容器
type StatsContainer struct {
	StatsHandler *statshttp.Handler
}

// NewStatsContainer 装配统计模块
func NewStatsContainer(db *gorm.DB, checker appstats.PermissionChecker) *StatsContainer {
	store := gormrepo.NewStatsStore(db)
	svc := appstats.NewService(store)
	return &StatsContainer{StatsHandler: statshttp.NewHandler(svc,
		appstats.NewNavigationQuery(store, checker), appstats.NewOverviewQuery(store, checker))}
}
