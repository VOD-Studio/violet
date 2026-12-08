package app

import (
	"context"

	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"

	appmod "violet-api/internal/application/moderation"
	inframod "violet-api/internal/infrastructure/moderation"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	moderationhttp "violet-api/internal/interfaces/http/handler/moderation"
)

// ModerationContainer 内容风控模块容器。
type ModerationContainer struct {
	Service *appmod.Service
	Handler *moderationhttp.Handler
}

func NewModerationContainer(ctx context.Context, db *gorm.DB, rdb *redis.Client) *ModerationContainer {
	repo := gormrepo.NewModerationRepository(db)
	var notifier appmod.ReloadNotifier
	if rdb != nil {
		notifier = inframod.NewRedisReloadNotifier(rdb)
	}
	svc := appmod.NewService(ctx, repo, notifier)
	return &ModerationContainer{
		Service: svc,
		Handler: moderationhttp.NewHandler(svc),
	}
}
