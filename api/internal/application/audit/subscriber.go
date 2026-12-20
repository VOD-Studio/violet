// Package audit 提供操作日志的应用层订阅者。
//
// 审计订阅者消费领域事件，转换为 AuditEvent 写入 append-only 存储。
// 覆盖面由聚合根 RecordEvent 决定——新增业务发事件即自动审计，
// 不依赖各 service 手工注入审计接口。
package audit

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/rs/zerolog"

	authcmd "violet-api/internal/application/auth/command"
	appshared "violet-api/internal/application/shared"
	domainannouncement "violet-api/internal/domain/announcement"
	domainapitoken "violet-api/internal/domain/api_token"
	domainaudit "violet-api/internal/domain/audit"
	domainchat "violet-api/internal/domain/chat"
	domaincomment "violet-api/internal/domain/comment"
	domainfriendlink "violet-api/internal/domain/friendlink"
	domaingallery "violet-api/internal/domain/gallery"
	domaininvite "violet-api/internal/domain/invite"
	domainpost "violet-api/internal/domain/post"
	domainpresence "violet-api/internal/domain/presence"
	domainresume "violet-api/internal/domain/resume"
	domainrole "violet-api/internal/domain/role"
	domainsettings "violet-api/internal/domain/settings"
	"violet-api/internal/domain/shared"
	domainsubscription "violet-api/internal/domain/subscription"
	domaintweet "violet-api/internal/domain/tweet"
	domainuser "violet-api/internal/domain/user"
	"violet-api/internal/middleware"
)

// Subscriber 审计订阅者：消费领域事件 → AuditEvent → 写库。
//
// Actor 信息（UserID/Email/IP/UA）从 ctx 提取（session 中间件注入），
// 事件 payload 提供资源信息。写库失败记降级日志（fail-safe），
// 不阻断其他订阅者（EventBus 容错隔离）。
type Subscriber struct {
	store domainaudit.EventStore
	log   zerolog.Logger
}

// NewSubscriber 构造审计订阅者
func NewSubscriber(store domainaudit.EventStore, log zerolog.Logger) *Subscriber {
	return &Subscriber{store: store, log: log}
}

// Subscribe 注册订阅者到事件总线（订阅全部事件，按类型分发）。
//
// 通配订阅（空 eventName）保证未来新增领域事件无需改装配。
func (s *Subscriber) Subscribe(bus appshared.EventBus) {
	bus.Subscribe("", s.Handle)
}

// Handle 处理单个领域事件。
//
// 事件 → 构造 AuditEvent → store.Append。写库失败记降级日志并返回 error
// （EventBus 会记录处理失败，但不会阻断其他订阅者）。
func (s *Subscriber) Handle(ctx context.Context, event shared.DomainEvent) error {
	auditEvent, ok := s.mapEvent(ctx, event)
	if !ok {
		// 未知事件类型：不记审计（未来扩展事件时在此补映射）
		return nil
	}
	if err := s.store.Append(ctx, auditEvent); err != nil {
		// fail-safe：降级日志含完整事件快照，丢失记录仍可人工追回
		s.log.Error().
			Err(err).
			Str("event", event.EventName()).
			Str("event_id", event.EventID().String()).
			Str("aggregate_id", event.AggregateID().String()).
			Str("action", auditEvent.Action.String()).
			Str("resource_type", auditEvent.Resource.Type).
			Str("resource_id", auditEvent.Resource.ID).
			Str("resource_name", auditEvent.Resource.Name).
			Str("actor_user_id", auditEvent.Actor.UserID).
			Str("actor_user_name", auditEvent.Actor.UserName).
			Str("ip_address", auditEvent.Actor.IPAddress).
			Msg("审计事件写入失败")
		return err
	}
	return nil
}

// mapEvent 把领域事件映射为 AuditEvent。
//
// 返回 ok=false 表示该事件类型不审计（静默跳过）。
// 事件名是发布即冻结的契约（受控枚举），switch 分支一旦发布不改名。
func (s *Subscriber) mapEvent(ctx context.Context, event shared.DomainEvent) (domainaudit.AuditEvent, bool) {
	actor := domainaudit.Actor{
		Type:      domainaudit.ActorTypeUser,
		UserID:    middleware.GetUserID(ctx),
		UserName:  middleware.GetUserEmail(ctx), // 审计上下文无 username key，用 email 作为可读标识
		IPAddress: middleware.GetClientIPFromContext(ctx),
		UserAgent: middleware.GetUserAgentFromContext(ctx),
	}

	if entry, ok := mapRoadmapEvent(actor, event); ok {
		return entry, true
	}

	switch e := event.(type) {
	case domainuser.UserRegistered:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionCreate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String(), Name: e.Email.String()},
			Summary:    fmt.Sprintf("注册新用户 %s", e.Email.String()),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainuser.UserPasswordChanged:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionChangePassword,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String()},
			Summary:    "修改用户密码",
			Changes:    []domainaudit.FieldChange{{Field: "password", From: nil, To: "changed"}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainuser.UserEmailChanged:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionChangeEmail,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String()},
			Summary:    fmt.Sprintf("修改用户邮箱：%s → %s", e.From, e.To),
			Changes:    []domainaudit.FieldChange{{Field: "email", From: e.From, To: e.To}},
			OccurredAt: e.OccurredAt(),
		}, true

	case authcmd.ProviderBound:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionBindProvider,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String()},
			Summary:    fmt.Sprintf("绑定 %s 登录", e.Provider),
			Changes:    []domainaudit.FieldChange{{Field: "provider", From: nil, To: e.Provider}},
			OccurredAt: e.OccurredAt(),
		}, true

	case authcmd.ProviderUnbound:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUnbindProvider,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String()},
			Summary:    fmt.Sprintf("解绑 %s 登录", e.Provider),
			Changes:    []domainaudit.FieldChange{{Field: "provider", From: e.Provider, To: nil}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainuser.UserSoftDeleted:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String(), Name: e.UserName},
			Summary:    fmt.Sprintf("注销用户「%s」（内容保留，身份释放）", e.UserName),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainuser.UserRestored:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String(), Name: e.UserName},
			Summary:    fmt.Sprintf("恢复注销用户「%s」", e.UserName),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainuser.UserEmailVerified:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionVerifyEmail,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String()},
			Summary:    "验证用户邮箱",
			Changes:    []domainaudit.FieldChange{{Field: "email_verified", From: false, To: true}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainuser.UserRoleChanged:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdateRole,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String(), Name: e.UserName},
			Summary:    fmt.Sprintf("修改用户「%s」角色：%s → %s", e.UserName, e.From, e.To),
			Changes:    []domainaudit.FieldChange{{Field: "role", From: string(e.From), To: string(e.To)}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainuser.UserStatusChanged:
		verb := "禁用"
		if e.To {
			verb = "启用"
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdateStatus,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String(), Name: e.UserName},
			Summary:    fmt.Sprintf("%s用户「%s」", verb, e.UserName),
			Changes:    []domainaudit.FieldChange{{Field: "is_active", From: e.From, To: e.To}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainuser.UserUsernameChanged:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionChangeUsername,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String()},
			Summary:    fmt.Sprintf("修改用户名：%s → %s", e.From, e.To),
			Changes:    []domainaudit.FieldChange{{Field: "username", From: e.From, To: e.To}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainuser.UserDeleted:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user", ID: e.AggregateID().String(), Name: e.UserName},
			Summary:    fmt.Sprintf("删除用户「%s」", e.UserName),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainuser.BatchUserStatusChanged:
		verb := "禁用"
		if e.IsActive {
			verb = "启用"
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionBatchUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user"},
			Summary:    fmt.Sprintf("批量%s %d 个用户", verb, e.Affected),
			Metadata:   map[string]any{"count": e.Affected, "is_active": e.IsActive},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainuser.BatchUserRoleChanged:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionBatchUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "user"},
			Summary:    fmt.Sprintf("批量修改 %d 个用户角色为 %s", e.Affected, e.Role),
			Metadata:   map[string]any{"count": e.Affected, "role": e.Role},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainrole.RoleCreated:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionCreate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "role", ID: idToString(e.RoleID), Name: e.RoleName.String()},
			Summary:    fmt.Sprintf("创建角色「%s」", e.RoleName.String()),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainrole.RolePermissionsChanged:
		changes := make([]domainaudit.FieldChange, 0, 2)
		if len(e.Added) > 0 {
			changes = append(changes, domainaudit.FieldChange{Field: "permissions_added", From: nil, To: e.Added})
		}
		if len(e.Removed) > 0 {
			changes = append(changes, domainaudit.FieldChange{Field: "permissions_removed", From: e.Removed, To: nil})
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdatePerms,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "role", ID: idToString(e.RoleID)},
			Summary:    "修改角色权限",
			Changes:    changes,
			OccurredAt: e.OccurredAt(),
		}, true

	case domainrole.RoleUpdated:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "role", ID: idToString(e.RoleID)},
			Summary:    fmt.Sprintf("更新角色名称：%s → %s", e.FromName, e.ToName),
			Changes:    []domainaudit.FieldChange{{Field: "name", From: e.FromName, To: e.ToName}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainrole.RoleDeleted:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "role", ID: idToString(e.RoleID), Name: e.RoleName},
			Summary:    fmt.Sprintf("删除角色「%s」", e.RoleName),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainpost.PostScheduled:
		at := e.ScheduledAt.UTC().Format(time.RFC3339Nano)
		change := domainaudit.FieldChange{Field: "scheduled_at", To: at}
		summary := fmt.Sprintf("定时发布文章「%s」：%s", e.Title, at)
		if e.PreviousScheduledAt != nil {
			old := e.PreviousScheduledAt.UTC().Format(time.RFC3339Nano)
			change.From = old
			summary = fmt.Sprintf("调整文章「%s」的发布时间：%s → %s", e.Title, old, at)
		}
		return domainaudit.AuditEvent{
			EventID: e.EventID(), Action: domainaudit.ActionUpdate, Actor: actor,
			Resource: domainaudit.ResourceRef{Type: "post", ID: e.AggregateID().String(), Name: e.Title},
			Summary:  summary, Changes: []domainaudit.FieldChange{change}, OccurredAt: e.OccurredAt(),
		}, true

	case domainpost.PostPublished:
		summary := fmt.Sprintf("发布文章「%s」", e.Title)
		if e.PreviousScheduledAt != nil {
			at := e.PreviousScheduledAt.UTC().Format(time.RFC3339Nano)
			if e.Automatic {
				actor = domainaudit.Actor{Type: domainaudit.ActorTypeSystem, UserName: "scheduled_posts_job"}
				summary = fmt.Sprintf("按计划发布文章「%s」：%s", e.Title, at)
			} else {
				summary = fmt.Sprintf("立即发布文章「%s」（原定 %s）", e.Title, at)
			}
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionPublish,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "post", ID: e.AggregateID().String(), Name: e.Title},
			Summary:    summary,
			OccurredAt: e.OccurredAt(),
		}, true

	case domainpost.PostArchived:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionArchive,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "post", ID: e.AggregateID().String(), Name: e.Title},
			Summary:    fmt.Sprintf("归档文章「%s」", e.Title),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainpost.PostRevertedToDraft:
		summary := fmt.Sprintf("将文章「%s」撤回为草稿", e.Title)
		if e.PreviousScheduledAt != nil {
			summary = fmt.Sprintf("取消文章「%s」的定时发布（原定 %s）", e.Title, e.PreviousScheduledAt.UTC().Format(time.RFC3339Nano))
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUnpublish,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "post", ID: e.AggregateID().String(), Name: e.Title},
			Summary:    summary,
			OccurredAt: e.OccurredAt(),
		}, true

	case domainannouncement.AnnouncementCreated:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionCreate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "announcement", ID: idToString(e.ID)},
			Summary:    "创建公告",
			OccurredAt: e.OccurredAt(),
		}, true

	case domainannouncement.AnnouncementUpdated:
		changes := make([]domainaudit.FieldChange, 0, len(e.Changes))
		for _, c := range e.Changes {
			changes = append(changes, domainaudit.FieldChange{Field: c.Field, From: c.From, To: c.To})
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "announcement", ID: idToString(e.ID), Name: e.Title},
			Summary:    fmt.Sprintf("更新公告「%s」", e.Title),
			Changes:    changes,
			OccurredAt: e.OccurredAt(),
		}, true

	case domainannouncement.AnnouncementDeleted:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "announcement", ID: idToString(e.ID)},
			Summary:    "删除公告",
			OccurredAt: e.OccurredAt(),
		}, true

	case domaininvite.InviteCreated:
		meta := map[string]any{"role": string(e.Role), "expires_at": e.Expires.UTC().Format(time.RFC3339)}
		if e.MaxUses != nil {
			meta["max_uses"] = *e.MaxUses
		}
		return domainaudit.AuditEvent{
			EventID: e.EventID(), Action: domainaudit.ActionCreate, Actor: actor,
			Resource: domainaudit.ResourceRef{Type: "invite", ID: e.AggregateID().String()},
			Summary:  "生成邀请链接", Metadata: meta, OccurredAt: e.OccurredAt(),
		}, true

	case domaininvite.InviteRevoked:
		return domainaudit.AuditEvent{
			EventID: e.EventID(), Action: domainaudit.ActionUpdate, Actor: actor,
			Resource: domainaudit.ResourceRef{Type: "invite", ID: e.AggregateID().String()},
			Summary:  "撤销邀请链接", OccurredAt: e.OccurredAt(),
		}, true

	case domaininvite.InviteRedeemed:
		return domainaudit.AuditEvent{
			EventID: e.EventID(), Action: domainaudit.ActionCreate, Actor: actor,
			Resource:   domainaudit.ResourceRef{Type: "invite", ID: e.AggregateID().String()},
			Summary:    "通过邀请链接注册",
			Metadata:   map[string]any{"user_id": e.UserID.String(), "role": string(e.Role)},
			OccurredAt: e.OccurredAt(),
		}, true

	case domaininvite.InviteRedemptionReleased:
		return domainaudit.AuditEvent{
			EventID: e.EventID(), Action: domainaudit.ActionUpdate, Actor: actor,
			Resource:   domainaudit.ResourceRef{Type: "invite", ID: e.AggregateID().String()},
			Summary:    "撤回邀请注册",
			Metadata:   map[string]any{"user_id": e.UserID.String()},
			OccurredAt: e.OccurredAt(),
		}, true

	case domaintweet.TweetCreated:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionCreate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "tweet", ID: e.AggregateID().String(), Name: e.Excerpt},
			Summary:    "发布推文",
			OccurredAt: e.OccurredAt(),
		}, true

	case domaintweet.TweetDeleted:
		// Metadata 记原作者：管理员删他人推文时与操作者（Actor）不同，审计可追溯
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "tweet", ID: e.AggregateID().String(), Name: e.Excerpt},
			Summary:    "删除推文",
			Metadata:   map[string]any{"author_id": e.AuthorID.String()},
			OccurredAt: e.OccurredAt(),
		}, true

	case domaintweet.TweetModerated:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "tweet", ID: e.AggregateID().String(), Name: e.Excerpt},
			Summary:    tweetModerationSummary[e.Action],
			Metadata:   map[string]any{"author_id": e.AuthorID.String(), "action": string(e.Action)},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainfriendlink.FriendLinkCreated:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionCreate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "friendlink", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("创建友链「%s」", e.Name),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainfriendlink.FriendLinkApproved:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionApprove,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "friendlink", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("通过友链申请「%s」", e.Name),
			Changes:    []domainaudit.FieldChange{{Field: "status", From: e.From, To: e.To}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainfriendlink.FriendLinkRejected:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionReject,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "friendlink", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("拒绝友链申请「%s」", e.Name),
			Changes:    []domainaudit.FieldChange{{Field: "status", From: e.From, To: e.To}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainfriendlink.FriendLinkDisabled:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdateStatus,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "friendlink", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("下柜友链「%s」", e.Name),
			Changes:    []domainaudit.FieldChange{{Field: "status", From: e.From, To: e.To}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainfriendlink.FriendLinkRestored:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdateStatus,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "friendlink", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("恢复友链「%s」", e.Name),
			Changes:    []domainaudit.FieldChange{{Field: "status", From: e.From, To: e.To}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainfriendlink.FriendLinkUpdated:
		changes := make([]domainaudit.FieldChange, 0, len(e.Changes))
		for _, c := range e.Changes {
			changes = append(changes, domainaudit.FieldChange{Field: c.Field, From: c.From, To: c.To})
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "friendlink", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("更新友链「%s」", e.Name),
			Changes:    changes,
			OccurredAt: e.OccurredAt(),
		}, true

	case domainfriendlink.FriendLinkDeleted:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "friendlink", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("删除友链「%s」", e.Name),
			OccurredAt: e.OccurredAt(),
		}, true

	case domaincomment.CommentApproved:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionApprove,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "comment", ID: e.AggregateID().String()},
			Summary:    "通过评论审核",
			OccurredAt: e.OccurredAt(),
		}, true

	case domaincomment.CommentSpammed:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionReject,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "comment", ID: e.AggregateID().String()},
			Summary:    "标记评论为垃圾",
			OccurredAt: e.OccurredAt(),
		}, true

	case domaincomment.CommentDeleted:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "comment", ID: e.AggregateID().String()},
			Summary:    "删除评论",
			OccurredAt: e.OccurredAt(),
		}, true

	case domainapitoken.PATCreated:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionCreate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "api_token", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("创建访问令牌「%s」", e.Name),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainapitoken.PATUpdated:
		changes := make([]domainaudit.FieldChange, 0, len(e.Changes))
		for _, change := range e.Changes {
			changes = append(changes, domainaudit.FieldChange{Field: change.Field, From: change.From, To: change.To})
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "api_token", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("编辑访问令牌「%s」", e.Name),
			Changes:    changes,
			OccurredAt: e.OccurredAt(),
		}, true

	case domainapitoken.PATViewed:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionViewSecret,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "api_token", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("查看访问令牌「%s」", e.Name),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainapitoken.PATDeleted:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "api_token", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("删除访问令牌「%s」", e.Name),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainpresence.DeviceAuthorized:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionCreate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "presence_device", ID: e.AggregateID().String(), Name: e.DisplayName},
			Summary:    fmt.Sprintf("签发实时状态设备凭证「%s」", e.DisplayName),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainpresence.DeviceRevoked:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "presence_device", ID: e.AggregateID().String(), Name: e.DisplayName},
			Summary:    fmt.Sprintf("撤销实时状态设备「%s」", e.DisplayName),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainpresence.PublicReadChanged:
		summary := "关闭实时状态公开读取"
		if e.Enabled {
			summary = "开启实时状态公开读取"
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdateConfig,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "presence_settings"},
			Summary:    summary,
			OccurredAt: e.OccurredAt(),
		}, true

	case domainchat.BotCreated:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionCreate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "chat_bot", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("注册聊天 Bot「%s」", e.Name),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainchat.BotRenamed:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "chat_bot", ID: e.AggregateID().String(), Name: e.To},
			Summary:    fmt.Sprintf("重命名聊天 Bot「%s」→「%s」", e.From, e.To),
			Changes:    []domainaudit.FieldChange{{Field: "name", From: e.From, To: e.To}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainchat.BotAvatarUpdated:
		action := "更新"
		if e.AvatarID == "" {
			action = "清除"
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "chat_bot", ID: e.AggregateID().String()},
			Summary:    fmt.Sprintf("%s聊天 Bot 头像", action),
			Changes:    []domainaudit.FieldChange{{Field: "avatar_id", To: e.AvatarID}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainchat.BotEnabled:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdateStatus,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "chat_bot", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("启用聊天 Bot「%s」", e.Name),
			Changes:    []domainaudit.FieldChange{{Field: "enabled", From: false, To: true}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainchat.BotDisabled:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdateStatus,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "chat_bot", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("禁用聊天 Bot「%s」", e.Name),
			Changes:    []domainaudit.FieldChange{{Field: "enabled", From: true, To: false}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainchat.BotTokenRegenerated:
		// 只记「重置过」，绝不含新旧 token 本身：哈希同样是泄露面。
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "chat_bot", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("重置聊天 Bot「%s」的 token", e.Name),
			Changes:    []domainaudit.FieldChange{{Field: "token", From: nil, To: "regenerated"}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainchat.BotTokenViewed:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionViewSecret,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "chat_bot", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("查看聊天 Bot「%s」的 token", e.Name),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainchat.BotDeleted:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "chat_bot", ID: e.AggregateID().String(), Name: e.Name},
			Summary:    fmt.Sprintf("吊销聊天 Bot「%s」", e.Name),
			Metadata:   map[string]any{"user_id": e.UserID.String()},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainsettings.SettingsUpdated:
		summary := "更新站点设置"
		if len(e.ChangedKeys) > 0 {
			summary = fmt.Sprintf("更新站点设置（%s）", strings.Join(e.ChangedKeys, ", "))
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdateConfig,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "settings"},
			Summary:    summary,
			Metadata:   map[string]any{"changed_keys": e.ChangedKeys},
			OccurredAt: e.OccurredAt(),
		}, true

	case authcmd.UserLoggedIn:
		// 登录发布发生在 session 创建前，ctx 无 UserID——Actor 从事件 payload 取，
		// 保证 /admin/logs/user/{id} 能按操作人查到登录记录（与 logout 行为一致）
		actor.UserID = e.AggregateID().String()
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionLogin,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "auth", ID: e.AggregateID().String()},
			Summary:    fmt.Sprintf("用户登录（%s）", e.Provider),
			Metadata:   map[string]any{"provider": e.Provider},
			OccurredAt: e.OccurredAt(),
		}, true

	case authcmd.UserLoggedOut:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionLogout,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "auth", ID: e.AggregateID().String()},
			Summary:    "用户登出",
			OccurredAt: e.OccurredAt(),
		}, true

	case authcmd.UserLoginFailed:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionLoginFailed,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "auth"},
			Summary:    fmt.Sprintf("登录失败：%s", e.Reason),
			Metadata:   map[string]any{"reason": e.Reason},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainsubscription.SubscriptionCreated:
		return domainaudit.AuditEvent{
			EventID: e.EventID(),
			Action:  domainaudit.ActionCreate,
			Actor:   actor,
			Resource: domainaudit.ResourceRef{
				Type: "subscription", ID: e.AggregateID().String(), Name: e.Title,
			},
			Summary:    fmt.Sprintf("创建订阅「%s」", e.Title),
			Metadata:   map[string]any{"feed_url": e.FeedURL},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainsubscription.SubscriptionUpdated:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "subscription", ID: e.AggregateID().String(), Name: e.Title},
			Summary:    fmt.Sprintf("更新订阅「%s」配置", e.Title),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainsubscription.SubscriptionPaused:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionPauseFeed,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "subscription", ID: e.AggregateID().String()},
			Summary:    "暂停订阅",
			Changes:    []domainaudit.FieldChange{{Field: "status", From: "active", To: "paused"}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainsubscription.SubscriptionResumed:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionResumeFeed,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "subscription", ID: e.AggregateID().String()},
			Summary:    "恢复订阅",
			Changes:    []domainaudit.FieldChange{{Field: "status", From: "paused", To: "active"}},
			OccurredAt: e.OccurredAt(),
		}, true

	case domainsubscription.SubscriptionDeleted:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "subscription", ID: e.AggregateID().String(), Name: e.Title},
			Summary:    fmt.Sprintf("删除订阅「%s」", e.Title),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainsubscription.SubscriptionFetched:
		// 调度器自动抓取：actor_type=system，UserName 借用存作业名
		if e.IsSystem {
			actor.Type = domainaudit.ActorTypeSystem
			actor.UserName = "subscription_job"
		}
		// 标题为空时（首次抓取失败，title 尚未从 feed 回填）用兜底文案
		title := e.Title
		if title == "" {
			title = "未命名订阅"
		}
		var summary string
		if e.Success {
			summary = fmt.Sprintf("拉取订阅源「%s」成功，导入 %d 篇", title, e.Imported)
			if e.Failed > 0 {
				summary += fmt.Sprintf("，失败 %d 篇", e.Failed)
			}
		} else {
			summary = fmt.Sprintf("拉取订阅源「%s」失败：%s", title, humanizeFeedError(e))
		}
		return domainaudit.AuditEvent{
			EventID:  e.EventID(),
			Action:   domainaudit.ActionFetchFeed,
			Actor:    actor,
			Resource: domainaudit.ResourceRef{Type: "subscription", ID: e.AggregateID().String(), Name: title},
			Summary:  summary,
			Metadata: map[string]any{
				"imported": e.Imported, "failed": e.Failed, "success": e.Success,
				"error": e.Error,
			},
			OccurredAt: e.OccurredAt(),
		}, true

	case domaingallery.GalleryCreated:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionCreate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "gallery", ID: e.AggregateID().String()},
			Summary:    "创建图集工作稿",
			OccurredAt: e.OccurredAt(),
		}, true

	case domaingallery.GalleryPublished:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionPublish,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "gallery", ID: e.AggregateID().String(), Name: e.Slug},
			Summary:    fmt.Sprintf("发布图集「%s」", e.Slug),
			OccurredAt: e.OccurredAt(),
		}, true

	case domaingallery.GalleryUnpublished:
		// 操作者与作者不同 → 审核员撤回他人作品，记 moderated 并保留原作者
		if actor.UserID != "" && actor.UserID != e.AuthorID.String() {
			return domainaudit.AuditEvent{
				EventID:    e.EventID(),
				Action:     domainaudit.ActionModerate,
				Actor:      actor,
				Resource:   domainaudit.ResourceRef{Type: "gallery", ID: e.AggregateID().String(), Name: e.Title},
				Summary:    fmt.Sprintf("审核撤回他人图集「%s」", e.Title),
				Metadata:   map[string]any{"author_id": e.AuthorID.String(), "operation": "unpublish"},
				OccurredAt: e.OccurredAt(),
			}, true
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUnpublish,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "gallery", ID: e.AggregateID().String(), Name: e.Title},
			Summary:    fmt.Sprintf("撤回公开图集「%s」", e.Title),
			OccurredAt: e.OccurredAt(),
		}, true

	case domaingallery.GalleryDeleted:
		// 操作者与作者不同 → 审核员删除他人作品，记 moderated 并保留原作者
		if actor.UserID != "" && actor.UserID != e.AuthorID.String() {
			return domainaudit.AuditEvent{
				EventID:    e.EventID(),
				Action:     domainaudit.ActionModerate,
				Actor:      actor,
				Resource:   domainaudit.ResourceRef{Type: "gallery", ID: e.AggregateID().String(), Name: e.Title},
				Summary:    fmt.Sprintf("审核删除他人图集「%s」", e.Title),
				Metadata:   map[string]any{"author_id": e.AuthorID.String(), "operation": "delete"},
				OccurredAt: e.OccurredAt(),
			}, true
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionDelete,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "gallery", ID: e.AggregateID().String(), Name: e.Title},
			Summary:    fmt.Sprintf("删除图集「%s」", e.Title),
			OccurredAt: e.OccurredAt(),
		}, true

	case domainresume.ResumeUnpublishedByAdmin:
		meta := map[string]any{"owner_id": e.OwnerID.String()}
		if e.Reason != "" {
			meta["reason"] = e.Reason
		}
		summary := fmt.Sprintf("下架公开简历「%s」", e.Title)
		if e.Reason != "" {
			summary = fmt.Sprintf("下架公开简历「%s」（原因：%s）", e.Title, e.Reason)
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUnpublish,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "resume", ID: e.AggregateID().String(), Name: e.Title},
			Summary:    summary,
			Metadata:   meta,
			OccurredAt: e.OccurredAt(),
		}, true

	case domainresume.ResumeSettingsUpdated:
		changes := make([]domainaudit.FieldChange, 0, 2)
		parts := make([]string, 0, 2)
		if e.OldDefaultUsername != e.NewDefaultUsername {
			changes = append(changes, domainaudit.FieldChange{
				Field: "default_username",
				From:  e.OldDefaultUsername,
				To:    e.NewDefaultUsername,
			})
			if e.NewDefaultUsername == "" {
				parts = append(parts, "取消站点 /resume 默认绑定")
			} else {
				parts = append(parts, fmt.Sprintf("将站点 /resume 入口绑定至 @%s", e.NewDefaultUsername))
			}
		}
		if e.OldMaxPerUser != e.NewMaxPerUser {
			changes = append(changes, domainaudit.FieldChange{
				Field: "max_per_user",
				From:  e.OldMaxPerUser,
				To:    e.NewMaxPerUser,
			})
			parts = append(parts, fmt.Sprintf("调整单用户简历上限为 %d 份", e.NewMaxPerUser))
		}
		summary := "更新简历治理配置"
		if len(parts) > 0 {
			summary = strings.Join(parts, "，")
		}
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdateConfig,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "resume", ID: "settings", Name: "站点简历治理配置"},
			Summary:    summary,
			Changes:    changes,
			OccurredAt: e.OccurredAt(),
		}, true

	case domainresume.ResumeRendererRestarted:
		return domainaudit.AuditEvent{
			EventID:    e.EventID(),
			Action:     domainaudit.ActionUpdate,
			Actor:      actor,
			Resource:   domainaudit.ResourceRef{Type: "resume", ID: "renderer", Name: "PDF 渲染服务"},
			Summary:    "手动触发 PDF 渲染服务平滑重启",
			Metadata:   map[string]any{"kind": "renderer_restart", "renderer_version": e.RendererVersion},
			OccurredAt: e.OccurredAt(),
		}, true

	default:
		return domainaudit.AuditEvent{}, false
	}
}

// humanizeFeedError 把 feed 抓取错误映射为人类可读摘要。
// 完整技术错误保留在 AuditEvent.Metadata["error"] 供 debug。
func humanizeFeedError(e domainsubscription.SubscriptionFetched) string {
	switch e.FeedErrorKind {
	case domainsubscription.FeedErrKindTransient:
		return "源站连接失败"
	case domainsubscription.FeedErrKindPermanent:
		return "源站不可用"
	case domainsubscription.FeedErrKindRateLimited:
		return "源站限流，已自动推迟"
	default:
		// 非 feed 层错误（如查订阅失败）或条目失败，直接用原始描述
		if e.Error == "" {
			return "未知错误"
		}
		return e.Error
	}
}

// idToString 把 int32 资源 ID 转为字符串（role 聚合用 int32 ID）
func idToString(id int32) string {
	return strconv.FormatInt(int64(id), 10)
}

// tweetModerationSummary 推文运营操作的审计摘要。
var tweetModerationSummary = map[domaintweet.ModerationAction]string{
	domaintweet.ActionPin:     "置顶推文",
	domaintweet.ActionUnpin:   "取消置顶推文",
	domaintweet.ActionHide:    "隐藏推文",
	domaintweet.ActionRestore: "恢复显示推文",
}
