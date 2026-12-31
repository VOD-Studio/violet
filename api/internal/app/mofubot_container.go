package app

import (
	"context"
	"strings"

	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"

	"violet-api/config"
	appchat "violet-api/internal/application/chat"
	appmofubot "violet-api/internal/application/mofubot"
	appshared "violet-api/internal/application/shared"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/permission"
	domainsettings "violet-api/internal/domain/settings"
	domainshared "violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
	inframofubot "violet-api/internal/infrastructure/mofubot"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	mofubothttp "violet-api/internal/interfaces/http/handler/mofubot"
	"violet-api/internal/middleware"
	"violet-api/internal/openapi"
	"violet-api/internal/version"
)

type MofuBotContainer struct {
	Handler      *mofubothttp.Handler
	AdminHandler *mofubothttp.AdminHandler
	// Service 与 Dispatcher 在没有启用时为 nil。
	Service    *appmofubot.Service
	Dispatcher *inframofubot.Dispatcher
	store      *inframofubot.Store
}

func NewMofuBotContainer(cfg *config.Config, rdb *redis.Client, users domainuser.UserRepository, settings domainsettings.SettingsStore, checker middleware.PermissionChecker) (*MofuBotContainer, error) {
	reader := mofuBotUsers{users}
	if !cfg.MofuBot.Enabled() {
		return &MofuBotContainer{Handler: mofubothttp.NewHandler(nil, reader, checker), AdminHandler: mofubothttp.NewAdminHandler(nil)}, nil
	}
	spec, err := openapi.JSON()
	if err != nil {
		return nil, err
	}
	catalog, err := inframofubot.Catalog(spec)
	if err != nil {
		return nil, err
	}
	dispatcher, store := inframofubot.NewDispatcher(cfg.Cookie), inframofubot.NewStore(rdb)
	service := appmofubot.NewService(appmofubot.Config{
		Secret: []byte(cfg.ResourceSigningKey), Origins: cfg.CORSAllowedOrigins, PublicURL: cfg.MofuBot.PublicURL, Version: version.Version,
	}, inframofubot.NewClient(cfg.MofuBot.URL, cfg.MofuBot.SiteKey), store, dispatcher, catalog)
	var adminClient appmofubot.AdminClient
	if cfg.MofuBot.AdminToken != "" {
		adminClient = inframofubot.NewAdminClient(cfg.MofuBot.URL, cfg.MofuBot.AdminToken)
	}
	admin := appmofubot.NewAdmin(adminClient, mofuBotSiteModel{settings}, cfg.MofuBot.PublicURL)
	service.WithSetup(admin.AutoConfigure)
	return &MofuBotContainer{
		Handler: mofubothttp.NewHandler(service, reader, checker), AdminHandler: mofubothttp.NewAdminHandler(admin),
		Service: service, Dispatcher: dispatcher, store: store,
	}, nil
}

// joinRooms 让 MofuBot 以自动账号参与聊天室与推文评论，并发布与组织自己的内容。
func (c *MofuBotContainer) joinRooms(db *gorm.DB, cfg *config.Config, chat *ChatContainer, tweet *TweetContainer, post *PostContainer, series *SeriesContainer, diary *DiaryContainer, media *MediaContainer, music *MusicContainer, checker middleware.PermissionChecker, bus appshared.EventBus) {
	rooms := appmofubot.NewRooms(inframofubot.NewClient(cfg.MofuBot.URL, cfg.MofuBot.SiteKey), cfg.MofuBot.Username, appmofubot.RoomPorts{
		Accounts: mofuBotAccounts{chat.BotRepository, chat.BotService},
		Users:    gormrepo.NewUserRepository(db),
		Members:  gormrepo.NewChatRepository(db),
		Chat:     chat.ChatService,
		Tweets:   tweet.TweetService,
		Media:    media.UploadService,
		Images:   inframofubot.NewImages(cfg.UploadDir, cfg.UploadPathPrefix, cfg.Kizuna.LocalURL, cfg.Kizuna.Secret).WithFiles(chat.ChatService.FileForViewer),
		Pictures: inframofubot.Pictures{},
		Posts:    post.PostService,
		Series:   series.SeriesService,
		Diaries:  diary.Service,
		IsAdmin: func(u *domainuser.User) bool {
			return u.IsActive() && !u.IsShadow() && checker.HasPermission(string(u.Role()), u.IsRoot(), permission.AdminAccess.String())
		},
		CanRedact: func(u *domainuser.User) bool {
			return u.IsActive() && !u.IsShadow() && checker.HasPermission(string(u.Role()), u.IsRoot(), permission.ChatManage.String())
		},
	})
	c.Service.WithRooms(rooms)
	if cfg.Kizuna.Enabled() {
		peers := inframofubot.NewPeers(gormrepo.NewChatFederationRepository(db, cfg.Kizuna.Domain), cfg.Kizuna.LocalURL, cfg.Kizuna.Secret, cfg.Kizuna.Domain)
		rooms.WithPeers(peers, c.store).WithPeerSites(peers).WithGrantPauses(gormrepo.NewChatBotPauses(db))
	}
	if music.Service.Status().Configured {
		c.Service.WithSongs(music.Service, inframofubot.NewAudio())
	}
	c.AdminHandler.WithAccount(rooms)
	chat.ChatService.WithMessageObserver(rooms)
	chat.ChatService.WithChannelBots(rooms.ChannelBots)
	chat.ChatService.WithLocalBotCommands(rooms.Commands)
	chat.ChatService.WithBotReplyControl(rooms)
	bus.Subscribe("", rooms.HandleEvent)
}

type mofuBotAccounts struct {
	domainchat.BotRepository
	*appchat.BotService
}

// mofuBotSiteModel 每次读取最新的站点 LLM 设置。
type mofuBotSiteModel struct{ settings domainsettings.SettingsStore }

func (m mofuBotSiteModel) Model(ctx context.Context) (appmofubot.Model, error) {
	all, err := m.settings.GetAll(ctx)
	if err != nil {
		return appmofubot.Model{}, err
	}
	// 站点目前只支持 OpenAI 协议，其他取值不能直接沿用。
	if protocol := strings.ToLower(strings.TrimSpace(all["llm_protocol"])); protocol != "" && protocol != "openai" {
		return appmofubot.Model{}, nil
	}
	return appmofubot.Model{
		BaseURL: strings.TrimRight(strings.TrimSpace(all["llm_api_url"]), "/"),
		APIKey:  strings.TrimSpace(all["llm_api_key"]), Name: strings.TrimSpace(all["llm_model"]),
	}, nil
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
	return &appmofubot.User{ID: id, Name: user.Username().String(), DisplayName: user.DisplayName().String(), Avatar: user.AvatarURL()}, nil
}
