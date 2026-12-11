package app

import (
	"context"

	"github.com/google/uuid"
	"github.com/rs/zerolog/log"
	"gorm.io/gorm"

	"violet-api/config"
	appchat "violet-api/internal/application/chat"
	appnotification "violet-api/internal/application/notification"
	appshared "violet-api/internal/application/shared"
	domaincomment "violet-api/internal/domain/comment"
	domainshared "violet-api/internal/domain/shared"
	domainsubscription "violet-api/internal/domain/subscription"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	infrapush "violet-api/internal/infrastructure/webpush"
	notificationhttp "violet-api/internal/interfaces/http/handler/notification"
)

// NotificationContainer 通知模块容器。
type NotificationContainer struct {
	NotificationService *appnotification.Service
	PushService         *appnotification.PushService
	NotificationHandler *notificationhttp.Handler
	StreamHandler       *notificationhttp.StreamHandler
}

// NewNotificationContainer 装配通知模块（领域 + 仓储 + subscriber + handler）。
//
// subRepo / commentRepo 从 db 构造（GORM 仓储无状态，多实例安全）。
// subscriber 订阅 bus 消费领域事件 → 写通知，平行于审计 subscriber。
func NewNotificationContainer(db *gorm.DB, cfg *config.Config, bus appshared.EventBus) *NotificationContainer {
	repo := gormrepo.NewNotificationRepository(db)
	svc := appnotification.NewService(repo, nil)

	// 浏览器 Web Push：VAPID 三元组齐备才装发送器，否则只存订阅不投递
	var webPushSender appnotification.WebPushSender
	if cfg.WebPush.VAPIDPublicKey != "" && cfg.WebPush.VAPIDPrivateKey != "" && cfg.WebPush.VAPIDSubject != "" {
		webPushSender = infrapush.NewNotificationSender(
			infrapush.NewSender(cfg.WebPush.VAPIDPublicKey, cfg.WebPush.VAPIDPrivateKey, cfg.WebPush.VAPIDSubject),
		)
	}
	pushSvc := appnotification.NewPushService(
		gormrepo.NewNotificationPushRepository(db), webPushSender, cfg.WebPush.VAPIDPublicKey, nil, log.Logger,
	)
	handler := notificationhttp.NewHandler(svc, pushSvc)

	// SSE 连接管理器 + 推送 subscriber
	connMgr := appnotification.NewConnectionManager(log.Logger)
	streamH := notificationhttp.NewStreamHandler(connMgr, svc)

	// 接收者解析适配器（实现 application/notification 的 lookup 接口）
	lookups := appnotification.Lookups{
		SubscriptionOwner:   &subscriptionOwnerAdapter{repo: gormrepo.NewSubscriptionRepository(db)},
		CommentAuthor:       &commentAuthorAdapter{repo: gormrepo.NewCommentRepository(db)},
		AdminUsers:          &adminUserAdapter{db: db},
		FriendLinkApplicant: &friendlinkApplicantAdapter{db: db},
		CommentPostAuthor:   &commentPostAuthorAdapter{db: db},
		Actor:               &actorAdapter{db: db},
		CommentContext:      &commentContextAdapter{db: db},
		Announcement:        gormrepo.NewAnnouncementRepository(db),
		EnabledUsers:        &enabledUserAdapter{db: db},
	}

	// 通知 subscriber 订阅事件总线（SSE 推在线标签页 + Web Push 覆盖页面关闭场景）
	subscriber := appnotification.NewPushingSubscriber(repo, lookups, connMgr, pushSvc, log.Logger)
	subscriber.Subscribe(bus)

	return &NotificationContainer{
		NotificationService: svc,
		PushService:         pushSvc,
		NotificationHandler: handler,
		StreamHandler:       streamH,
	}
}

// actorAdapter 查行为人资料：展示名（display_name 空则回落 username）与头像 URL。
// 头像原样返回 users.avatar_url，与用户接口口径一致。
type actorAdapter struct {
	db *gorm.DB
}

func (a *actorAdapter) FindActor(ctx context.Context, userID domainshared.ID) appnotification.Actor {
	var row struct {
		Name         string
		AvatarURL    string
		FederationID string
	}
	err := a.db.WithContext(ctx).
		Table("users").
		Select("COALESCE(NULLIF(display_name, ''), username) AS name, COALESCE(avatar_url, '') AS avatar_url, COALESCE(federation_id, '') AS federation_id").
		Where("id = ?", userID.UUID()).
		Limit(1).
		Scan(&row).Error
	if err != nil {
		log.Warn().Err(err).Str("user_id", userID.String()).Msg("查询行为人资料失败")
		return appnotification.Actor{}
	}
	if row.FederationID != "" {
		row.AvatarURL = appchat.SanitizeFederatedAvatarURL(row.AvatarURL)
	}
	return appnotification.Actor{Name: row.Name, AvatarURL: row.AvatarURL}
}

// commentContextAdapter 查评论正文、评论者快照与所属文章标题。
// 文章 LEFT JOIN 且排除软删：文章已删时仍返回评论本身，标题为空。
type commentContextAdapter struct {
	db *gorm.DB
}

func (a *commentContextAdapter) FindCommentContext(ctx context.Context, commentID domainshared.ID) (appnotification.CommentContext, error) {
	var row struct {
		AuthorName      string
		AuthorAvatarURL string
		PostTitle       string
		Content         string
	}
	err := a.db.WithContext(ctx).
		Table("comments").
		Select("comments.author_name AS author_name, comments.avatar_url AS author_avatar_url, COALESCE(posts.title, '') AS post_title, comments.body AS content").
		Joins("LEFT JOIN posts ON posts.id = comments.post_id AND posts.deleted_at IS NULL").
		Where("comments.id = ?", commentID.UUID()).
		Limit(1).
		Scan(&row).Error
	if err != nil {
		return appnotification.CommentContext{}, domainshared.Internal("查询评论上下文失败", err)
	}
	return appnotification.CommentContext{
		AuthorName:      row.AuthorName,
		AuthorAvatarURL: row.AuthorAvatarURL,
		PostTitle:       row.PostTitle,
		Content:         row.Content,
	}, nil
}

// enabledUserAdapter 查询全部启用中的注册用户（is_active 且未注销）。
type enabledUserAdapter struct {
	db *gorm.DB
}

func (a *enabledUserAdapter) FindEnabledUserIDs(ctx context.Context) ([]domainshared.ID, error) {
	var ids []uuid.UUID
	err := a.db.WithContext(ctx).
		Table("users").
		Where("is_active = true AND deleted_at IS NULL").
		Pluck("id", &ids).Error
	if err != nil {
		return nil, domainshared.Internal("查询启用用户失败", err)
	}
	result := make([]domainshared.ID, 0, len(ids))
	for _, u := range ids {
		result = append(result, domainshared.IDFromUUID(u))
	}
	return result, nil
}

// --- lookup 适配器 ---

// subscriptionOwnerAdapter 用订阅仓储解析所有者。
type subscriptionOwnerAdapter struct {
	repo domainsubscription.SubscriptionRepository
}

func (a *subscriptionOwnerAdapter) FindOwnerID(ctx context.Context, subID domainshared.ID) (domainshared.ID, error) {
	sub, err := a.repo.FindByIDForSchedule(ctx, subID)
	if err != nil {
		return domainshared.ID{}, err
	}
	return sub.UserID(), nil
}

// commentAuthorAdapter 用评论仓储解析作者。
type commentAuthorAdapter struct {
	repo domaincomment.CommentRepository
}

func (a *commentAuthorAdapter) FindAuthorID(ctx context.Context, commentID domainshared.ID) (*domainshared.ID, error) {
	c, err := a.repo.FindByID(ctx, commentID)
	if err != nil {
		return nil, err
	}
	return c.UserID(), nil
}

// friendlinkApplicantAdapter 查询友链登录申请者（匿名申请 user_id 为 NULL）。
type friendlinkApplicantAdapter struct {
	db *gorm.DB
}

func (a *friendlinkApplicantAdapter) FindApplicantID(ctx context.Context, linkID domainshared.ID) (*domainshared.ID, error) {
	var uid *uuid.UUID
	err := a.db.WithContext(ctx).
		Table("friendlinks").
		Select("user_id").
		Where("id = ?", linkID.UUID()).
		Limit(1).
		Scan(&uid).Error
	if err != nil {
		return nil, domainshared.Internal("查询友链申请者失败", err)
	}
	if uid == nil {
		return nil, nil
	}
	id := domainshared.IDFromUUID(*uid)
	return &id, nil
}

// commentPostAuthorAdapter 通过 comments JOIN posts 解析文章作者。
// 排除软删文章：评论挂在已删文章下时不该再通知作者。
type commentPostAuthorAdapter struct {
	db *gorm.DB
}

func (a *commentPostAuthorAdapter) FindPostAuthorID(ctx context.Context, commentID domainshared.ID) (*domainshared.ID, error) {
	var uid *uuid.UUID
	err := a.db.WithContext(ctx).
		Table("comments").
		Select("posts.author_id").
		Joins("JOIN posts ON posts.id = comments.post_id AND posts.deleted_at IS NULL").
		Where("comments.id = ?", commentID.UUID()).
		Limit(1).
		Scan(&uid).Error
	if err != nil {
		return nil, domainshared.Internal("查询文章作者失败", err)
	}
	if uid == nil {
		return nil, nil
	}
	id := domainshared.IDFromUUID(*uid)
	return &id, nil
}

// adminUserAdapter 查询管理员用户（root 或 admin/superadmin 角色）。
type adminUserAdapter struct {
	db *gorm.DB
}

func (a *adminUserAdapter) FindAdminIDs(ctx context.Context) ([]domainshared.ID, error) {
	var ids []uuid.UUID
	err := a.db.WithContext(ctx).
		Table("users").
		Where("is_active = true AND (is_root = true OR role IN ('admin', 'superadmin'))").
		Pluck("id", &ids).Error
	if err != nil {
		return nil, domainshared.Internal("查询管理员用户失败", err)
	}
	result := make([]domainshared.ID, 0, len(ids))
	for _, u := range ids {
		result = append(result, domainshared.IDFromUUID(u))
	}
	return result, nil
}
