package app

import (
	"context"

	"github.com/redis/go-redis/v9"

	"violet-api/config"
	appmofubot "violet-api/internal/application/mofubot"
	domainshared "violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
	inframofubot "violet-api/internal/infrastructure/mofubot"
	mofubothttp "violet-api/internal/interfaces/http/handler/mofubot"
	"violet-api/internal/middleware"
	"violet-api/internal/openapi"
)

type MofuBotContainer struct {
	Handler *mofubothttp.Handler
	// Service 与 Dispatcher 在没有启用时为 nil。
	Service    *appmofubot.Service
	Dispatcher *inframofubot.Dispatcher
}

func NewMofuBotContainer(cfg *config.Config, rdb *redis.Client, users domainuser.UserRepository, checker middleware.PermissionChecker) (*MofuBotContainer, error) {
	reader := mofuBotUsers{users}
	if !cfg.MofuBot.Enabled() {
		return &MofuBotContainer{Handler: mofubothttp.NewHandler(nil, reader, checker)}, nil
	}
	spec, err := openapi.JSON()
	if err != nil {
		return nil, err
	}
	catalog, err := inframofubot.Catalog(spec)
	if err != nil {
		return nil, err
	}
	dispatcher := inframofubot.NewDispatcher(cfg.Cookie)
	service := appmofubot.NewService(appmofubot.Config{
		Secret: []byte(cfg.ResourceSigningKey), Origins: cfg.CORSAllowedOrigins, PublicURL: cfg.MofuBot.PublicURL,
	}, inframofubot.NewClient(cfg.MofuBot.URL, cfg.MofuBot.SiteKey), inframofubot.NewStore(rdb), dispatcher, catalog)
	return &MofuBotContainer{Handler: mofubothttp.NewHandler(service, reader, checker), Service: service, Dispatcher: dispatcher}, nil
}

type mofuBotUsers struct{ repo domainuser.UserRepository }

func (u mofuBotUsers) User(ctx context.Context, id string) (*appmofubot.User, error) {
	userID, err := domainshared.ParseID(id)
	if err != nil {
		return nil, domainshared.Unauthorized("未登录")
	}
	user, err := u.repo.FindByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	return &appmofubot.User{ID: id, Name: user.Username().String(), Avatar: user.AvatarURL()}, nil
}
