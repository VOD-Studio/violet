// Package app 根容器：聚合全部 DDD 模块容器，封装跨模块依赖的装配顺序。
//
// 各模块独立 container 仍在同包下（xxx_container.go）。NewContainer 仅按
// 依赖序串联装配，集中 main 的命令式 new 调用，使 main 回归编排角色。
package app

import (
	"context"

	"github.com/rs/zerolog/log"

	"violet-api/config"
	appaudit "violet-api/internal/application/audit"
	authcmd "violet-api/internal/application/auth/command"
	appprofile "violet-api/internal/application/publicprofile"
	infraemail "violet-api/internal/infrastructure/email"
	infraeventbus "violet-api/internal/infrastructure/eventbus"
	infraimage "violet-api/internal/infrastructure/image"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	profilehttp "violet-api/internal/interfaces/http/handler/publicprofile"
)

type Container struct {
	Role            *RoleContainer
	Settings        *SettingsContainer
	SiteIdentity    *SiteIdentityContainer
	SiteImpression  *SiteImpressionContainer
	Auth            *AuthContainer
	Content         *ContentContainer
	Roadmap         *RoadmapContainer
	Music           *MusicContainer
	Comment         *CommentContainer
	Post            *PostContainer
	Tag             *TagContainer
	GitHub          *GitHubContainer
	Releases        *ReleasesContainer
	Audit           *AuditContainer
	Stats           *StatsContainer
	UserAdmin       *UserAdminContainer
	CommentReaction *CommentReactionContainer
	APIToken        *APITokenContainer
	OMPUsage        *OMPUsageContainer
	Subscription    *SubscriptionContainer
	MCP             *MCPContainer
	System          *SystemContainer
	Media           *MediaContainer
	CodeRunner      *CodeRunnerContainer
	Image           *ImageContainer
	Tweet           *TweetContainer
	PublicProfile   *profilehttp.Handler
	FriendLink      *FriendLinkContainer
	Series          *SeriesContainer
	Gallery         *GalleryContainer
	Note            *NoteContainer
	Journal         *JournalContainer
	Publication     *PublicationContainer
	Persona         *PersonaContainer
	Resume          *ResumeContainer
	Notification    *NotificationContainer
	Chat            *ChatContainer
	CustomEmoji     *CustomEmojiContainer
	LinkPreview     *LinkPreviewContainer
	Presence        *PresenceContainer
	Moderation      *ModerationContainer
	DrawPreset      *DrawPresetContainer
	MofuBot         *MofuBotContainer
}

// 跨模块依赖（装配顺序即依赖序）：
//   - role 无依赖但持有 cleanup
//   - emailSender 从 cfg 派生，被 auth + comment + friendlink 复用
//   - post.PostService 被 subscription + mcp 依赖
//   - apiToken.TokenLookup + comment.CommentService 被 mcp 依赖
//
// 返回的 cleanup 仅释放 role 容器资源；infra（DB/Redis）的释放仍由 main 管理。
// ctx 用于 system 容器的后台采样 goroutine 生命周期。
func NewContainer(ctx context.Context, infra *Infra, cfg *config.Config) (*Container, func(), error) {
	db := infra.Gorm
	rdb := infra.Redis

	// 事件总线：进程内 InMemory 同步实现，全部模块共享单一实例，
	// 保证跨模块事件（role 创建 → 审计订阅者）在同一总线上可达。
	bus := infraeventbus.NewInMemory()

	// 审计订阅者：消费全部领域事件 → 写 audit_events（append-only）
	auditSub := appaudit.NewSubscriber(gormrepo.NewEventStore(db), log.Logger)
	auditSub.Subscribe(bus)

	role, roleCleanup, err := InitializeRoleContainer(db, bus)
	if err != nil {
		return nil, nil, err
	}

	emailSender := infraemail.NewSender(cfg.ResendAPIKey, cfg.EmailFrom, cfg.Environment != "production")
	permissionChecker := role.PermissionChecker

	// OAuth 凭据运行时存储：初始值来自 env；auth（登录链路）与 settings
	// （公开 client_id 下发）共享同一实例，后台写入即刻全局生效。
	oauthCreds := authcmd.NewOAuthCredentials(cfg.GoogleClientID, cfg.GithubClientID, cfg.GithubClientSecret)

	settings := NewSettingsContainer(db, bus, oauthCreds, cfg.CodeRunner)
	policies := settings.RuntimePolicies
	encoder := infraimage.NewEncoder()
	policies.SetImageValidator(infraimage.ValidatePolicy)
	siteIdentity := NewSiteIdentityContainer(settings.Store)
	siteImpression := NewSiteImpressionContainer(db, []byte(cfg.ResourceSigningKey), cfg.Cookie)
	customEmoji := NewCustomEmojiContainer(db, permissionChecker, settings.Service, cfg.CustomEmojiMaxPerUser, cfg.UploadPathPrefix)

	auth, err := NewAuthContainer(db, rdb, cfg, emailSender, bus, settings.Service, oauthCreds)
	if err != nil {
		roleCleanup()
		return nil, nil, err
	}

	github := NewGitHubContainer(settings.Store)
	content := NewContentContainer(db, bus, rdb, github.Service)
	roadmap := NewRoadmapContainer(db, permissionChecker, bus)
	music := NewMusicContainer(db, cfg.Music)
	presence := NewPresenceContainer(db, bus)
	moderation := NewModerationContainer(ctx, db, rdb)
	comment := NewCommentContainer(db, rdb, emailSender, settings.Service, customEmoji.Service, bus)
	comment.CommentService.WithModeration(moderation.Service, moderation.Service)
	post := NewPostContainer(db, permissionChecker, settings.Store, bus, cfg.UploadPathPrefix)
	tag := NewTagContainer(db)
	releases := NewReleasesContainer(settings.Store, rdb)
	drawPreset := NewDrawPresetContainer(db)
	audit := NewAuditContainer(db)
	stats := NewStatsContainer(db, permissionChecker)
	userAdmin := NewUserAdminContainer(db, authcmd.NewBcryptHasher(), bus, auth.SessionStore)
	apiToken := NewAPITokenContainer(db, cfg, bus)
	ompUsage := NewOMPUsageContainer(db, apiToken.TokenLookup)
	subscription := NewSubscriptionContainer(db, post.PostService, bus, cfg.FeedProxyURL, permissionChecker)
	commentReaction := NewCommentReactionContainer(db)
	friendLink := NewFriendLinkContainer(db, rdb, emailSender, bus)
	notification := NewNotificationContainer(db, cfg, bus)
	system, err := NewSystemContainer(infra.DB, db, rdb, settings.Store, cfg, ctx)
	if err != nil {
		roleCleanup()
		return nil, nil, err
	}
	media := NewMediaContainer(db, rdb, cfg, policies, encoder)
	series := NewSeriesContainer(db, bus, settings.Store, media.UploadService)
	gallery := NewGalleryContainer(db, bus, permissionChecker)
	note := NewNoteContainer(db, post.PostService)
	journal := NewJournalContainer(db, note.Service, settings.Store)
	publication := NewPublicationContainer(db, []byte(cfg.ResourceSigningKey))
	persona := NewPersonaContainer(db)
	resume := NewResumeContainer(db, rdb, cfg, settings.Store, bus)
	mcp := NewMCPContainer(apiToken.TokenLookup, post.PostService, tag.TagService, subscription.SubscriptionService, comment.CommentService, series.SeriesService, note.Service, media.UploadService,
		roadmap.Service, roadmap.RelationService, content.ProjectService, newMCPOperatorResolver(gormrepo.NewUserRepository(db)), resume.Service, permissionChecker)
	codeRunner := NewCodeRunnerContainer(rdb, policies, cfg.CodeRunner)
	image := NewImageContainer(cfg.UploadDir, cfg.UploadPathPrefix, policies, encoder)
	policies.SetImageMaintenanceStatus(image.DiskCache.Status)
	linkPreview := NewLinkPreviewContainer(ctx, db, cfg, policies, encoder)
	tweet := NewTweetContainer(db, rdb, cfg, permissionChecker, customEmoji.Service, bus, policies, encoder, linkPreview, media.UploadService)
	publicProfile := profilehttp.NewHandler(appprofile.NewService(gormrepo.NewUserRepository(db), gormrepo.NewPublicProfileReader(db)))
	mofuBot, err := NewMofuBotContainer(cfg, rdb, gormrepo.NewUserRepository(db), settings.Store, permissionChecker)
	if err != nil {
		roleCleanup()
		return nil, nil, err
	}
	chat := NewChatContainer(db, cfg, customEmoji.Service, media.EmojiService, media.UploadService, media.ReferenceService, music.Service, bus)
	chat.ChatService.WithTweetReader(tweet.TweetService)
	if mofuBot.Service != nil {
		mofuBot.joinRooms(db, cfg, chat, tweet, post, media, permissionChecker, bus)
		auth.SessionStore.OnEnded(mofuBot.Service.SessionsEnded)
	}

	// 全站内容写入路径接入权威素材引用同步，与后台全站核对共享同一媒体引用模型。
	mediaRefs := media.ReferenceService
	settings.Service.WithMediaRefs(mediaRefs)
	auth.UpdateProfile.WithMediaRefs(mediaRefs)
	userAdmin.Service.WithMediaRefs(mediaRefs)
	post.PostService.WithMediaRefs(mediaRefs)
	post.MarkdownImporter.WithMediaRefs(mediaRefs)
	comment.CommentService.WithMediaRefs(mediaRefs)
	tweet.TweetService.WithMediaRefs(mediaRefs)
	series.SeriesService.WithMediaRefs(mediaRefs)
	gallery.Service.WithMediaRefs(mediaRefs)
	note.Service.WithMediaRefs(mediaRefs)
	persona.Service.WithMediaRefs(mediaRefs)
	resume.Service.WithMediaRefs(mediaRefs)
	friendLink.FriendLinkService.WithMediaRefs(mediaRefs)
	content.ProjectService.WithMediaRefs(mediaRefs)
	content.AnnouncementService.WithMediaRefs(mediaRefs)
	roadmap.Service.WithMediaRefs(mediaRefs)
	// 推文互动事件复用 bot 的聊天 SSE 流，须在 ChatContainer 装配后订阅。
	NewTweetBotEventSubscriber(
		tweet.TweetService, chat.BotRepository, gormrepo.NewUserRepository(db), chat.BotConnections, log.Logger,
	).Subscribe(bus)

	c := &Container{
		Music: music,
		Role:  role, Settings: settings, SiteIdentity: siteIdentity, SiteImpression: siteImpression, Auth: auth, Content: content, Roadmap: roadmap, Comment: comment,
		Post: post, Tag: tag, GitHub: github, Releases: releases, Audit: audit,
		Stats: stats, UserAdmin: userAdmin, CommentReaction: commentReaction, Moderation: moderation,
		APIToken: apiToken, Subscription: subscription, MCP: mcp, System: system,
		OMPUsage: ompUsage,
		Media:    media, CodeRunner: codeRunner, Image: image, Tweet: tweet, FriendLink: friendLink,
		PublicProfile: publicProfile,
		Series:        series, Gallery: gallery, Note: note, Journal: journal, Publication: publication, Persona: persona, Resume: resume, Notification: notification, Chat: chat, CustomEmoji: customEmoji,
		LinkPreview: linkPreview, Presence: presence, DrawPreset: drawPreset, MofuBot: mofuBot,
	}
	cleanup := func() {
		chat.ChatService.Close()
		roleCleanup()
	}
	return c, cleanup, nil
}
