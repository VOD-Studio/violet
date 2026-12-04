package app

import (
	"net/http"

	"gorm.io/gorm"

	appusage "violet-api/internal/application/omp_usage"
	domainapitoken "violet-api/internal/domain/api_token"
	inframcp "violet-api/internal/infrastructure/mcp"
	persist "violet-api/internal/infrastructure/persistence/gorm"
	usagehttp "violet-api/internal/interfaces/http/handler/omp_usage"
	"violet-api/internal/middleware"
)

type OMPUsageContainer struct {
	Handler *usagehttp.Handler
	PATAuth func(http.Handler) http.Handler
}

func NewOMPUsageContainer(db *gorm.DB, lookup domainapitoken.TokenLookup) *OMPUsageContainer {
	return &OMPUsageContainer{
		Handler: usagehttp.NewHandler(appusage.NewService(persist.NewOMPUsageRepository(db))),
		PATAuth: middleware.PATAuth(inframcp.NewPATVerifier(lookup)),
	}
}
