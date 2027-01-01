package app

import (
	"context"
	"net/http"

	"github.com/rs/zerolog/log"
	"gorm.io/gorm"

	"violet-api/config"
	appchat "violet-api/internal/application/chat"
	appappearance "violet-api/internal/application/chatappearance"
	appcustomemoji "violet-api/internal/application/customemoji"
	appmedia "violet-api/internal/application/media"
	appshared "violet-api/internal/application/shared"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/permission"
	domainshared "violet-api/internal/domain/shared"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	appearancegorm "violet-api/internal/infrastructure/persistence/gorm/chatappearance"
	infrapush "violet-api/internal/infrastructure/webpush"
	chathttp "violet-api/internal/interfaces/http/handler/chat"
	"violet-api/internal/middleware"
)

// ChatContainer 聚合聊天服务、HTTP handler、SSE handler 与自动账号。
type ChatContainer struct {
	ChatService   *appchat.Service
	ChatHandler   *chathttp.Handler
	StreamHandler *chathttp.StreamHandler
	BotService    *appchat.BotService
	// BotRepository 按虚拟用户反查自动账号。
	BotRepository     domainchat.BotRepository
	FederationAdapter http.Handler
}

// NewChatContainer 装配聊天领域、持久化与浏览器推送。
// customEmojiSvc 解析消息正文中的 [name:uuid] 自定义表情占位符。
func NewChatContainer(db *gorm.DB, cfg *config.Config, customEmojiSvc *appcustomemoji.Service, mediaRefs *appmedia.ReferenceService, music appchat.MusicResolver, checker middleware.PermissionChecker, bus appshared.EventBus) *ChatContainer {
	repo := gormrepo.NewChatRepository(db)
	reactionStore := gormrepo.NewChatMessageReactionStore(db)
	userRepo := gormrepo.NewUserRepository(db)
	fileRepo := gormrepo.NewFileRepository(db)
	tweetRepo := gormrepo.NewTweetRepository(db)
	manager := appchat.NewConnectionManager(log.Logger)
	var pushSender appchat.PushSender = appchat.NoopPushSender{}
	if cfg.WebPush.VAPIDPublicKey != "" && cfg.WebPush.VAPIDPrivateKey != "" && cfg.WebPush.VAPIDSubject != "" {
		pushSender = infrapush.NewSender(cfg.WebPush.VAPIDPublicKey, cfg.WebPush.VAPIDPrivateKey, cfg.WebPush.VAPIDSubject)
	}
	svc := appchat.NewService(repo, userRepo, fileRepo, manager, pushSender, cfg.WebPush.VAPIDPublicKey, nil, bus, reactionStore, tweetRepo, &chatCustomEmojiResolver{svc: customEmojiSvc}).
		WithMediaRefs(mediaRefs).
		WithAsyncPush(true)
	svc.WithMusicResolver(music)
	appearanceStore := appearancegorm.NewChatAppearanceStore(db)

	botRepo := gormrepo.NewBotRepository(db)
	svc.WithBotRepository(botRepo)
	svc.WithChannels(repo)
	svc.WithRooms(repo)
	svc.WithBotActivity(repo)
	svc.WithPresence(manager, gormrepo.NewChatUserSettingsRepository(db))
	manager.SetPresenceListener(func(userID domainshared.ID) {
		go svc.PresenceChanged(context.WithoutCancel(context.Background()), userID)
	})
	botService := appchat.NewBotService(botRepo, userRepo, fileRepo, bus, nil).WithMediaRefs(mediaRefs)

	chatHandler := chathttp.NewHandler(svc).WithPermissions(checker).WithUploadDir(cfg.UploadDir).WithAppearanceService(appappearance.NewService(appearanceStore, appearanceStore))
	var federationAdapter http.Handler
	if cfg.Kizuna.Enabled() {
		repo.WithFederationEmojiFiles(cfg.UploadDir, cfg.UploadPathPrefix)
		fileLinks := appchat.NewFileLinks(cfg.Kizuna.Domain, cfg.Kizuna.Secret)
		repo.WithFederationFileLinks(fileLinks.URL)
		botService.WithFederationDomain(cfg.Kizuna.Domain)
		federation := gormrepo.NewChatFederationRepository(db, cfg.Kizuna.Domain)
		federation.WithUploadConfig(cfg.UploadDir, cfg.UploadPathPrefix)
		chatHandler.WithFederation(federation, cfg.Kizuna.LocalURL, cfg.Kizuna.Secret, cfg.Kizuna.Domain)
		policy := cfg.Kizuna.BotFunctions
		botFunctions := appchat.NewFederationBotFunctions(federation, policy.Builtins, policy.Approval, policy.Delegation, policy.RoomNotifications).
			WithAutomation(policy.Automation)
		federationAdapter = chathttp.FederationAdapter(federation, cfg.Kizuna.Secret, cfg.UploadDir, svc.PublishFederatedEvents, svc.PublishFederatedEphemeral, chatHandler.PrefetchFederatedMedia, svc.PublicBotCommands, botFunctions)
		chatHandler.WithFileLinks(fileLinks)
		svc.WithFederationRoom(federation.Room)
		svc.WithFederationRoomsBatch(federation.RoomsByIDs)
		svc.WithFederationMedia(federation.RemoteMedia)
		svc.WithFederationMediaBatch(federation.RemoteMediaByMessages)
		svc.WithFederationReactionMedia(federation.RemoteReactionMedia)
		svc.WithFederationPoll(federation.Poll)
		svc.WithFederationActions(federation.RichAction)
		svc.WithFederationCard(federation.Card)
		federation.WithSiteAdmin(func(role string, root bool) bool {
			return checker.HasPermission(role, root, permission.AdminAccess.String())
		})
	}
	return &ChatContainer{
		ChatService:       svc,
		ChatHandler:       chatHandler,
		StreamHandler:     chathttp.NewStreamHandler(manager, svc),
		BotService:        botService,
		BotRepository:     botRepo,
		FederationAdapter: federationAdapter,
	}
}

// chatCustomEmojiResolver 将 customemoji.Service 适配为 chat.CustomEmojiResolver
// 端口：把共享 resolver 的 CustomEmojiRef 转成 chat 域自有的 CustomEmojiRefDTO
// 形态（不复用其它域的 DTO 类型，保持域边界；聊天不需要 OwnerID 字段）。
type chatCustomEmojiResolver struct {
	svc *appcustomemoji.Service
}

func (a *chatCustomEmojiResolver) ResolveByIDs(ctx context.Context, ids []domainshared.ID, viewerID domainshared.ID) (map[domainshared.ID]appchat.CustomEmojiRefDTO, error) {
	refs, err := a.svc.ResolveByIDs(ctx, ids, viewerID)
	if err != nil {
		return nil, err
	}
	result := make(map[domainshared.ID]appchat.CustomEmojiRefDTO, len(refs))
	for id, ref := range refs {
		result[id] = appchat.CustomEmojiRefDTO{
			URL:           ref.URL,
			CustomEmojiID: id.String(),
			Relation:      string(ref.Relation),
		}
	}
	return result, nil
}

func (a *chatCustomEmojiResolver) ValidateContent(ctx context.Context, content string, viewerID domainshared.ID) error {
	return a.svc.ValidateContent(ctx, content, viewerID)
}
