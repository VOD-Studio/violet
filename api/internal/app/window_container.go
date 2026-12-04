package app

import (
	"github.com/redis/go-redis/v9"

	appshared "violet-api/internal/application/shared"
	appwindow "violet-api/internal/application/window"
	domainsettings "violet-api/internal/domain/settings"
	infraopenmeteo "violet-api/internal/infrastructure/openmeteo"
	windowhttp "violet-api/internal/interfaces/http/handler/window"
)

type WindowContainer struct {
	Handler *windowhttp.Handler
}

func NewWindowContainer(settingsStore domainsettings.SettingsStore, rdb *redis.Client, bus appshared.EventBus) *WindowContainer {
	svc := appwindow.NewService(settingsStore, infraopenmeteo.NewClient(), rdb, bus)
	return &WindowContainer{Handler: windowhttp.NewHandler(svc)}
}
