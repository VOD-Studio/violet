package audit

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/rs/zerolog"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	authcmd "violet-api/internal/application/auth/command"
	appshared "violet-api/internal/application/shared"

	domainannouncement "violet-api/internal/domain/announcement"
	domainapitoken "violet-api/internal/domain/api_token"
	domainaudit "violet-api/internal/domain/audit"
	domainchat "violet-api/internal/domain/chat"
	domaincomment "violet-api/internal/domain/comment"
	domaingallery "violet-api/internal/domain/gallery"
	domainpost "violet-api/internal/domain/post"
	domainpresence "violet-api/internal/domain/presence"
	domainrole "violet-api/internal/domain/role"
	domainsettings "violet-api/internal/domain/settings"
	"violet-api/internal/domain/shared"
	domainsubscription "violet-api/internal/domain/subscription"
	domaintweet "violet-api/internal/domain/tweet"
	domainuser "violet-api/internal/domain/user"
	"violet-api/internal/middleware"
)

// fakeStore EventStore 的内存 stub，捕获 Append 的 AuditEvent。
type fakeStore struct {
	appended []domainaudit.AuditEvent
	err      error
}

func (f *fakeStore) Append(_ context.Context, event domainaudit.AuditEvent) error {
	if f.err != nil {
		return f.err
	}
	f.appended = append(f.appended, event)
	return nil
}

func (f *fakeStore) FindPage(context.Context, domainaudit.ListFilter, shared.PageQuery) (shared.PageResult[domainaudit.AuditEvent], error) {
	return shared.PageResult[domainaudit.AuditEvent]{}, nil
}

func newTestSubscriber(store *fakeStore) *Subscriber {
	return NewSubscriber(store, zerolog.Nop())
}

// auditCtx 构造带审计上下文的 ctx（模拟 session 中间件注入）。
func auditCtx(t *testing.T, userID, email, ip, ua string) context.Context {
	t.Helper()
	ctx := context.Background()
	ctx = context.WithValue(ctx, middleware.UserIDKey, userID)
	ctx = context.WithValue(ctx, middleware.UserEmailKey, email)
	ctx = context.WithValue(ctx, middleware.ClientIPKey, ip)
	ctx = context.WithValue(ctx, middleware.UserAgentKey, ua)
	return ctx
}

func TestSubscriber_UserRegistered_RecordsCreateEvent(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "Go-http-client")

	userID := shared.NewID()
	email, _ := domainuser.ParseEmail("alice@example.com")
	err := sub.Handle(ctx, domainuser.NewUserRegistered(userID, email))
	require.NoError(t, err)

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionCreate, e.Action)
	assert.Equal(t, "user", e.Resource.Type)
	assert.Equal(t, userID.String(), e.Resource.ID)
	assert.Equal(t, "alice@example.com", e.Resource.Name)
	assert.Contains(t, e.Summary, "注册新用户")
	// Actor 从 ctx 提取
	assert.Equal(t, "actor-1", e.Actor.UserID)
	assert.Equal(t, "admin@blog.com", e.Actor.UserName)
	assert.Equal(t, "1.2.3.4", e.Actor.IPAddress)
	assert.Equal(t, "Go-http-client", e.Actor.UserAgent)
}

func TestSubscriber_UserPasswordChanged_RecordsUpdateWithChange(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	userID := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domainuser.NewUserPasswordChanged(userID)))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionChangePassword, e.Action)
	require.Len(t, e.Changes, 1)
	assert.Equal(t, "password", e.Changes[0].Field)
	assert.Equal(t, "修改用户密码", e.Summary)
}

func TestSubscriber_RoleCreated_RecordsCreateWithRoleName(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	name, err := domainrole.ParseRoleName("admin")
	require.NoError(t, err)
	require.NoError(t, sub.Handle(ctx, domainrole.NewRoleCreated(42, name)))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionCreate, e.Action)
	assert.Equal(t, "role", e.Resource.Type)
	assert.Equal(t, "42", e.Resource.ID)
	assert.Equal(t, "admin", e.Resource.Name)
	assert.Contains(t, e.Summary, "创建角色")
}

func TestSubscriber_UnknownEvent_Ignored(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := context.Background()

	// 任意未映射的领域事件（用 BaseEvent 构造）
	ev := shared.NewBaseEvent("unknown.event", shared.NewID())
	require.NoError(t, sub.Handle(ctx, ev))
	assert.Empty(t, store.appended, "未知事件不应写入审计")
}

func TestSubscriber_AppendFailure_ReturnsError(t *testing.T) {
	store := &fakeStore{err: errors.New("db down")}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	userID := shared.NewID()
	email, _ := domainuser.ParseEmail("alice@example.com")
	err := sub.Handle(ctx, domainuser.NewUserRegistered(userID, email))
	require.Error(t, err, "写库失败应返回 error（EventBus 记录处理失败）")
}

func TestSubscriber_UserLoggedIn_RecordsLoginWithProvider(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "Go-http-client")

	userID := shared.NewID()
	require.NoError(t, sub.Handle(ctx, authcmd.NewUserLoggedIn(userID, "password")))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionLogin, e.Action)
	assert.Equal(t, "auth", e.Resource.Type)
	assert.Equal(t, userID.String(), e.Resource.ID)
	assert.Equal(t, "password", e.Metadata["provider"])
	assert.Contains(t, e.Summary, "用户登录")
	// 登录发布在 session 创建前，Actor.UserID 从事件 payload 取（被登录用户）
	assert.Equal(t, userID.String(), e.Actor.UserID)
	assert.Equal(t, "1.2.3.4", e.Actor.IPAddress)
}

func TestSubscriber_UserLoggedOut_RecordsLogout(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	userID := shared.NewID()
	require.NoError(t, sub.Handle(ctx, authcmd.NewUserLoggedOut(userID)))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionLogout, e.Action)
	assert.Equal(t, "用户登出", e.Summary)
}

func TestSubscriber_UserLoginFailed_RecordsFailureWithReason(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "", "", "9.9.9.9", "ua")

	require.NoError(t, sub.Handle(ctx, authcmd.NewUserLoginFailed("密码错误")))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionLoginFailed, e.Action)
	assert.Equal(t, "密码错误", e.Metadata["reason"])
	assert.Contains(t, e.Summary, "登录失败")
}

func TestSubscriber_UserRoleChanged_RecordsUpdateRoleWithBeforeAfter(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	userID := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domainuser.NewUserRoleChanged(userID, domainuser.RoleUser, domainuser.RoleAdmin, "victim")))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionUpdateRole, e.Action)
	require.Len(t, e.Changes, 1)
	assert.Equal(t, "role", e.Changes[0].Field)
	assert.Equal(t, string(domainuser.RoleUser), e.Changes[0].From)
	assert.Equal(t, string(domainuser.RoleAdmin), e.Changes[0].To)
	assert.Contains(t, e.Summary, "修改用户")
}

func TestSubscriber_UserStatusChanged_RecordsUpdateStatus(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	userID := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domainuser.NewUserStatusChanged(userID, true, false, "victim")))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionUpdateStatus, e.Action)
	require.Len(t, e.Changes, 1)
	assert.Equal(t, "is_active", e.Changes[0].Field)
	assert.Equal(t, true, e.Changes[0].From)
	assert.Equal(t, false, e.Changes[0].To)
	assert.Contains(t, e.Summary, "禁用用户")
}

func TestSubscriber_UserDeleted_RecordsDelete(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	userID := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domainuser.NewUserDeleted(userID, "victim")))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionDelete, e.Action)
	assert.Equal(t, userID.String(), e.Resource.ID)
	assert.Contains(t, e.Summary, "删除用户")
}

func TestSubscriber_BatchUserStatusChanged_RecordsCount(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	require.NoError(t, sub.Handle(ctx, domainuser.NewBatchUserStatusChanged(5, false)))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionBatchUpdate, e.Action)
	assert.Equal(t, int64(5), e.Metadata["count"])
	assert.Equal(t, false, e.Metadata["is_active"])
	assert.Contains(t, e.Summary, "批量禁用 5")
}

func TestSubscriber_PostPublished_RecordsPublish(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	postID := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domainpost.NewPostPublished(postID, "测试文章")))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionPublish, e.Action)
	assert.Equal(t, "post", e.Resource.Type)
	assert.Equal(t, postID.String(), e.Resource.ID)
	assert.Contains(t, e.Summary, "发布文章")
}

func TestScheduledPostAuditDistinguishesOperatorActionsFromCatchup(t *testing.T) {
	owner := shared.NewID()
	p, err := domainpost.NewPost(shared.NewID(), owner, "新文章", "new-post")
	require.NoError(t, err)
	now := time.Date(2028, 3, 1, 9, 0, 0, 0, time.UTC)
	first, second := now.Add(time.Hour), now.Add(2*time.Hour)
	require.NoError(t, p.Schedule(first, now))
	require.NoError(t, p.Schedule(second, now))
	p.RevertToDraft()
	require.NoError(t, p.Schedule(second, now))
	p.Publish()
	p.RevertToDraft()
	require.NoError(t, p.Schedule(first, now))
	require.True(t, p.PublishIfDue(second))

	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, owner.String(), "author@example.com", "1.2.3.4", "ua")
	for _, event := range p.PullEvents() {
		require.NoError(t, sub.Handle(ctx, event))
	}
	entries := store.appended
	require.Len(t, entries, 8)
	assert.Contains(t, entries[0].Summary, "定时发布")
	assert.Equal(t, []domainaudit.FieldChange{{Field: "scheduled_at", To: "2028-03-01T10:00:00Z"}}, entries[0].Changes)
	assert.Contains(t, entries[1].Summary, "调整")
	assert.Equal(t, []domainaudit.FieldChange{{Field: "scheduled_at", From: "2028-03-01T10:00:00Z", To: "2028-03-01T11:00:00Z"}}, entries[1].Changes)
	assert.Contains(t, entries[2].Summary, "取消")
	assert.Contains(t, entries[4].Summary, "立即发布")
	assert.Equal(t, owner.String(), entries[4].Actor.UserID)
	assert.Contains(t, entries[7].Summary, "按计划发布")
	assert.Equal(t, domainaudit.ActorTypeSystem, entries[7].Actor.Type)
	assert.Empty(t, entries[7].Actor.UserID)
}

func TestSubscriber_PostArchived_RecordsArchive(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	require.NoError(t, sub.Handle(ctx, domainpost.NewPostArchived(shared.NewID(), "测试文章")))
	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionArchive, e.Action)
	assert.Contains(t, e.Summary, "归档文章")
}

func TestSubscriber_RoleUpdated_RecordsNameChange(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	require.NoError(t, sub.Handle(ctx, domainrole.NewRoleUpdated(7, "old-name", "new-name")))
	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionUpdate, e.Action)
	require.Len(t, e.Changes, 1)
	assert.Equal(t, "name", e.Changes[0].Field)
	assert.Equal(t, "old-name", e.Changes[0].From)
	assert.Equal(t, "new-name", e.Changes[0].To)
	assert.Contains(t, e.Summary, "更新角色名称")
}

func TestSubscriber_AnnouncementCreated_RecordsCreate(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	require.NoError(t, sub.Handle(ctx, domainannouncement.NewAnnouncementCreated(42)))
	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionCreate, e.Action)
	assert.Equal(t, "announcement", e.Resource.Type)
	assert.Equal(t, "42", e.Resource.ID)
	assert.Contains(t, e.Summary, "创建公告")
}

func TestSubscriber_AnnouncementDeleted_RecordsDelete(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	require.NoError(t, sub.Handle(ctx, domainannouncement.NewAnnouncementDeleted(9)))
	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionDelete, e.Action)
	assert.Contains(t, e.Summary, "删除公告")
}

func TestSubscriber_TweetCreated_RecordsCreate(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "alice@blog.com", "1.2.3.4", "ua")

	tw := newTweetForAudit(t, "推文内容快照")
	require.NoError(t, sub.Handle(ctx, domaintweet.NewTweetCreated(tw)))
	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionCreate, e.Action)
	assert.Equal(t, "tweet", e.Resource.Type)
	assert.Equal(t, tw.ID().String(), e.Resource.ID)
	assert.Equal(t, "推文内容快照", e.Resource.Name)
	assert.Equal(t, "发布推文", e.Summary)
}

func TestSubscriber_TweetDeleted_RecordsDeleteWithAuthor(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	tw := newTweetForAudit(t, "被删推文")
	require.NoError(t, sub.Handle(ctx, domaintweet.NewTweetDeleted(tw)))
	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionDelete, e.Action)
	assert.Equal(t, "tweet", e.Resource.Type)
	assert.Equal(t, "删除推文", e.Summary)
	// 原作者进 metadata：管理员删他人推文时可追溯归属
	assert.Equal(t, tw.AuthorID().String(), e.Metadata["author_id"])
}

// newTweetForAudit 构造审计测试用推文。
func newTweetForAudit(t *testing.T, content string) *domaintweet.Tweet {
	t.Helper()
	tw, err := domaintweet.NewTweet(shared.NewID(), content, nil, nil)
	require.NoError(t, err)
	tw.PullEvents() // 丢弃创建事件，测试只关心被 Handle 的那个
	return tw
}

func TestSubscriber_CommentApproved_RecordsApprove(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	commentID := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domaincomment.NewCommentApproved(commentID)))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionApprove, e.Action)
	assert.Equal(t, "comment", e.Resource.Type)
	assert.Equal(t, commentID.String(), e.Resource.ID)
	assert.Equal(t, "通过评论审核", e.Summary)
}

func TestSubscriber_CommentSpammed_RecordsReject(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	require.NoError(t, sub.Handle(ctx, domaincomment.NewCommentSpammed(shared.NewID())))
	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionReject, e.Action)
	assert.Equal(t, "标记评论为垃圾", e.Summary)
}

func TestSubscriber_PATCreated_RecordsCreateWithName(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	userID := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domainapitoken.NewPATCreated(userID, "ci-token")))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionCreate, e.Action)
	assert.Equal(t, "api_token", e.Resource.Type)
	assert.Equal(t, "ci-token", e.Resource.Name)
	assert.Contains(t, e.Summary, "创建访问令牌")
}

func TestSubscriber_PresenceDeviceLifecycle_RecordsNameSnapshot(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	device, _, err := domainpresence.NewDevice("MacBook Pro", time.Now())
	require.NoError(t, err)
	require.NoError(t, sub.Handle(ctx, domainpresence.NewDeviceAuthorized(device)))
	require.NoError(t, sub.Handle(ctx, domainpresence.NewDeviceRevoked(device)))
	require.NoError(t, sub.Handle(ctx, domainpresence.NewPublicReadChanged(shared.NewID(), true)))

	require.Len(t, store.appended, 3)
	assert.Equal(t, domainaudit.ActionCreate, store.appended[0].Action)
	assert.Equal(t, domainaudit.ResourceRef{Type: "presence_device", ID: device.ID().String(), Name: "MacBook Pro"}, store.appended[0].Resource)
	assert.Equal(t, domainaudit.ActionDelete, store.appended[1].Action)
	assert.Equal(t, "撤销实时状态设备「MacBook Pro」", store.appended[1].Summary)
	assert.Equal(t, domainaudit.ActionUpdateConfig, store.appended[2].Action)
	assert.Equal(t, "开启实时状态公开读取", store.appended[2].Summary)
}

func TestSubscriber_SettingsUpdated_RecordsChangedKeys(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	require.NoError(t, sub.Handle(ctx, domainsettings.NewSettingsUpdated([]string{"site_name", "bio"})))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionUpdateConfig, e.Action)
	assert.Equal(t, "settings", e.Resource.Type)
	changed, ok := e.Metadata["changed_keys"].([]string)
	require.True(t, ok)
	assert.ElementsMatch(t, []string{"site_name", "bio"}, changed)
	assert.Contains(t, e.Summary, "更新站点设置")
}

func TestSubscriber_Subscribe_UsesWildcard(t *testing.T) {
	// 通配订阅：空 eventName，保证未来新增事件无需改装配
	sub := &Subscriber{store: &fakeStore{}, log: zerolog.Nop()}

	// 用 InMemory bus 验证订阅后事件可达
	bus := &recordingBus{}
	sub.Subscribe(bus)
	require.Equal(t, "", bus.subscribedName, "应通配订阅全部事件")
}

// ---- subscription 事件 ----

func TestSubscriber_SubscriptionCreated_RecordsCreate(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	sid := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domainsubscription.NewSubscriptionCreated(sid, "https://feed.example.com/rss", "我的源")))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionCreate, e.Action)
	assert.Equal(t, "subscription", e.Resource.Type)
	assert.Equal(t, sid.String(), e.Resource.ID)
	assert.Equal(t, "我的源", e.Resource.Name)
	assert.Equal(t, domainaudit.ActorTypeUser, e.Actor.Type)
	assert.Contains(t, e.Summary, "创建订阅")
}

func TestSubscriber_SubscriptionFetched_SystemActor(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	sid := shared.NewID()
	ev := domainsubscription.NewSubscriptionFetched(sid, "源", true, 3, 0, "", "", true, false)
	require.NoError(t, sub.Handle(ctx, ev))
	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionFetchFeed, e.Action, "抓取应映射 fetch_feed 而非 create/update")
	assert.Contains(t, e.Summary, "成功", "成功抓取摘要应包含「成功」")
	assert.Equal(t, domainaudit.ActorTypeSystem, e.Actor.Type, "调度器抓取应为 system actor")
	assert.Equal(t, "subscription_job", e.Actor.UserName, "system actor 的 UserName 借用存作业名")
}

func TestSubscriber_SubscriptionFetched_UserActor(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	sid := shared.NewID()
	ev := domainsubscription.NewSubscriptionFetched(sid, "源", true, 3, 0, "", "", false, false)
	require.NoError(t, sub.Handle(ctx, ev))
	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionFetchFeed, e.Action, "手动抓取同样映射 fetch_feed")
	assert.Equal(t, domainaudit.ActorTypeUser, e.Actor.Type, "手动触发应为 user actor")
}

func TestSubscriber_SubscriptionFetched_FailureSummary(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	sid := shared.NewID()
	// feed 层 transient 错误：summary 应显示人类可读分类，不含 Go error 技术细节
	rawErr := `feed 拉取失败：feed transient 错误 (status=0): Get "https://rua.plus/feed.xml": EOF`
	ev := domainsubscription.NewSubscriptionFetched(sid, "源", false, 0, 0, rawErr, "transient", true, false)
	require.NoError(t, sub.Handle(ctx, ev))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionFetchFeed, e.Action, "失败抓取同样映射 fetch_feed")
	assert.Contains(t, e.Summary, "失败")
	assert.Contains(t, e.Summary, "源站连接失败", "transient 错误应映射为人类可读摘要")
	assert.NotContains(t, e.Summary, `Get "`, "摘要不应泄露 Go HTTP error 技术细节")
	assert.Contains(t, e.Metadata["error"], rawErr, "metadata 保留完整技术错误供 debug")
}

func TestSubscriber_SubscriptionFetched_EmptyTitleFallback(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	sid := shared.NewID()
	// 标题为空（首次抓取前未回填）：摘要应兜底「未命名订阅」而非「「」」
	ev := domainsubscription.NewSubscriptionFetched(sid, "", false, 0, 0, "boom", "", true, false)
	require.NoError(t, sub.Handle(ctx, ev))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Contains(t, e.Summary, "未命名订阅")
	assert.Equal(t, "未命名订阅", e.Resource.Name, "Resource.Name 也应兜底")
}

func TestSubscriber_SubscriptionFetched_FeedErrorKindMapping(t *testing.T) {
	tests := []struct {
		name string
		kind string
		want string
	}{
		{"transient 映射网络失败", "transient", "源站连接失败"},
		{"permanent 映射源站不可用", "permanent", "源站不可用"},
		{"rate_limited 映射限流", "rate_limited", "源站限流"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			store := &fakeStore{}
			sub := newTestSubscriber(store)
			ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")
			sid := shared.NewID()
			ev := domainsubscription.NewSubscriptionFetched(sid, "源", false, 0, 0, "技术细节", tt.kind, true, false)
			require.NoError(t, sub.Handle(ctx, ev))
			e := store.appended[0]
			assert.Contains(t, e.Summary, tt.want)
			assert.NotContains(t, e.Summary, "技术细节", "%s: 摘要不应包含原始技术错误", tt.name)
		})
	}
}

func TestSubscriber_SubscriptionFetched_EmptyErrorFallback(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	sid := shared.NewID()
	// 失败但 error 为空串：摘要应回退「未知错误」而非以「失败：」结尾
	ev := domainsubscription.NewSubscriptionFetched(sid, "源", false, 0, 0, "", "", true, false)
	require.NoError(t, sub.Handle(ctx, ev))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Contains(t, e.Summary, "未知错误")
	assert.False(t, strings.HasSuffix(e.Summary, "失败："), "空 error 不应以冒号结尾")
}

func TestSubscriber_UserEmailVerified_RecordsVerifyEmail(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	userID := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domainuser.NewUserEmailVerified(userID)))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionVerifyEmail, e.Action)
	assert.Equal(t, "验证用户邮箱", e.Summary)
}

func TestSubscriber_UserUsernameChanged_RecordsChangeUsername(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	userID := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domainuser.NewUserUsernameChanged(userID, "old-name", "new-name")))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionChangeUsername, e.Action)
	require.Len(t, e.Changes, 1)
	assert.Equal(t, "username", e.Changes[0].Field)
	assert.Equal(t, "old-name", e.Changes[0].From)
	assert.Equal(t, "new-name", e.Changes[0].To)
	assert.Contains(t, e.Summary, "修改用户名")
}

func TestSubscriber_SubscriptionPaused_RecordsPauseFeed(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	sid := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domainsubscription.NewSubscriptionPaused(sid)))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionPauseFeed, e.Action)
	assert.Equal(t, "暂停订阅", e.Summary)
}

func TestSubscriber_SubscriptionResumed_RecordsResumeFeed(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")

	sid := shared.NewID()
	require.NoError(t, sub.Handle(ctx, domainsubscription.NewSubscriptionResumed(sid)))

	require.Len(t, store.appended, 1)
	e := store.appended[0]
	assert.Equal(t, domainaudit.ActionResumeFeed, e.Action)
	assert.Equal(t, "恢复订阅", e.Summary)
}

// recordingBus 仅记录 Subscribe 参数。
type recordingBus struct {
	subscribedName string
}

func (b *recordingBus) Publish(context.Context, []shared.DomainEvent) error { return nil }
func (b *recordingBus) Subscribe(eventName string, _ appshared.EventHandler) {
	b.subscribedName = eventName
}

func TestSubscriber_GalleryLifecycle_RecordsOwnerActions(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	author := shared.NewID()
	ctx := auditCtx(t, author.String(), "author@blog.com", "1.2.3.4", "ua")
	id := shared.NewID()

	require.NoError(t, sub.Handle(ctx, domaingallery.NewGalleryCreated(id, author)))
	require.NoError(t, sub.Handle(ctx, domaingallery.NewGalleryPublished(id, "gallery-abc")))
	require.NoError(t, sub.Handle(ctx, domaingallery.NewGalleryUnpublished(id, author, "夏日微光")))
	require.NoError(t, sub.Handle(ctx, domaingallery.NewGalleryDeleted(id, author, "夏日微光")))

	require.Len(t, store.appended, 4)
	assert.Equal(t, domainaudit.ActionCreate, store.appended[0].Action)
	assert.Equal(t, "gallery", store.appended[0].Resource.Type)

	assert.Equal(t, domainaudit.ActionPublish, store.appended[1].Action)
	assert.Equal(t, "gallery-abc", store.appended[1].Resource.Name)

	// 作者本人撤回/删除 → 普通 unpublish/delete,不带 moderated 语义
	assert.Equal(t, domainaudit.ActionUnpublish, store.appended[2].Action)
	assert.Empty(t, store.appended[2].Metadata)
	assert.Equal(t, domainaudit.ActionDelete, store.appended[3].Action)
	assert.Empty(t, store.appended[3].Metadata)
}

func TestSubscriber_GalleryModerated_RecordsModerateWithAuthor(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	author := shared.NewID()
	moderator := shared.NewID()
	ctx := auditCtx(t, moderator.String(), "moderator@blog.com", "1.2.3.4", "ua")
	id := shared.NewID()

	require.NoError(t, sub.Handle(ctx, domaingallery.NewGalleryUnpublished(id, author, "他人作品")))
	require.NoError(t, sub.Handle(ctx, domaingallery.NewGalleryDeleted(id, author, "他人作品")))

	require.Len(t, store.appended, 2)
	for i, operation := range []string{"unpublish", "delete"} {
		e := store.appended[i]
		// 操作者与作者不同 → 审核处置,记 moderated 并保留原作者
		assert.Equal(t, domainaudit.ActionModerate, e.Action)
		assert.Equal(t, author.String(), e.Metadata["author_id"])
		assert.Equal(t, operation, e.Metadata["operation"])
		assert.Equal(t, "gallery", e.Resource.Type)
		assert.Equal(t, "他人作品", e.Resource.Name)
	}
}

// TestSubscriber_BotEvents 聊天 Bot 凭据生命周期的审计映射：
// 注册、改名、头像、启停、重置 token、吊销都要留痕，且摘要里不含凭据本身。
func TestSubscriber_BotEvents(t *testing.T) {
	ctx := auditCtx(t, "actor-1", "admin@blog.com", "1.2.3.4", "ua")
	botID := shared.NewID()
	userID := shared.NewID()
	avatarID := shared.NewID()

	cases := []struct {
		name       string
		event      shared.DomainEvent
		wantAction domainaudit.Action
		wantName   string
		wantIn     string
		wantChange string
	}{
		{
			name: "created", event: domainchat.NewBotCreated(botID, userID, "Saber"),
			wantAction: domainaudit.ActionCreate, wantName: "Saber", wantIn: "注册聊天 Bot",
		},
		{
			name: "renamed", event: domainchat.NewBotRenamed(botID, "Saber", "Lancer"),
			wantAction: domainaudit.ActionUpdate, wantName: "Lancer", wantIn: "重命名聊天 Bot「Saber」→「Lancer」", wantChange: "name",
		},
		{
			name: "avatar_set", event: domainchat.NewBotAvatarUpdated(botID, &avatarID),
			wantAction: domainaudit.ActionUpdate, wantIn: "更新聊天 Bot 头像", wantChange: "avatar_id",
		},
		{
			name: "avatar_cleared", event: domainchat.NewBotAvatarUpdated(botID, nil),
			wantAction: domainaudit.ActionUpdate, wantIn: "清除聊天 Bot 头像",
		},
		{
			name: "enabled", event: domainchat.NewBotEnabled(botID, "Saber"),
			wantAction: domainaudit.ActionUpdateStatus, wantName: "Saber", wantIn: "启用聊天 Bot", wantChange: "enabled",
		},
		{
			name: "disabled", event: domainchat.NewBotDisabled(botID, "Saber"),
			wantAction: domainaudit.ActionUpdateStatus, wantName: "Saber", wantIn: "禁用聊天 Bot", wantChange: "enabled",
		},
		{
			name: "token_regenerated", event: domainchat.NewBotTokenRegenerated(botID, "Saber"),
			wantAction: domainaudit.ActionUpdate, wantName: "Saber", wantIn: "重置聊天 Bot「Saber」的 token", wantChange: "token",
		},
		{
			name: "deleted", event: domainchat.NewBotDeleted(botID, userID, "Saber"),
			wantAction: domainaudit.ActionDelete, wantName: "Saber", wantIn: "吊销聊天 Bot",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			store := &fakeStore{}
			sub := newTestSubscriber(store)
			require.NoError(t, sub.Handle(ctx, tc.event))

			require.Len(t, store.appended, 1)
			e := store.appended[0]
			assert.Equal(t, tc.wantAction, e.Action)
			assert.Equal(t, "chat_bot", e.Resource.Type)
			assert.Equal(t, botID.String(), e.Resource.ID)
			if tc.wantName != "" {
				assert.Equal(t, tc.wantName, e.Resource.Name)
			}
			assert.Contains(t, e.Summary, tc.wantIn)
			assert.NotContains(t, e.Summary, "violet_bot_", "审计摘要不得出现凭据形态")
			if tc.wantChange != "" {
				require.NotEmpty(t, e.Changes)
				assert.Equal(t, tc.wantChange, e.Changes[0].Field)
			}
		})
	}
}

func TestSubscriber_PATUpdated_RecordsTokenIDAndSafeChanges(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor", "admin@blog.com", "1.2.3.4", "ua")
	tokenID := shared.NewID()
	changes := []domainapitoken.PATChange{
		{Field: "name", From: "旧名", To: "新名"},
		{Field: "scopes", From: []string{"posts:read"}, To: []string{"notes:write"}},
		{Field: "expires_at", From: "2026-10-20T23:59:59Z", To: nil},
		{Field: "interactive", From: true, To: false},
	}
	require.NoError(t, sub.Handle(ctx, domainapitoken.NewPATUpdated(tokenID, "新名", changes)))
	require.Len(t, store.appended, 1)
	event := store.appended[0]
	assert.Equal(t, domainaudit.ActionUpdate, event.Action)
	assert.Equal(t, domainaudit.ResourceRef{Type: "api_token", ID: tokenID.String(), Name: "新名"}, event.Resource)
	assert.Equal(t, "actor", event.Actor.UserID)
	assert.Equal(t, []domainaudit.FieldChange{
		{Field: "name", From: "旧名", To: "新名"},
		{Field: "scopes", From: []string{"posts:read"}, To: []string{"notes:write"}},
		{Field: "expires_at", From: "2026-10-20T23:59:59Z", To: nil},
		{Field: "interactive", From: true, To: false},
	}, event.Changes)
	assert.Empty(t, event.Metadata)
}

func TestSubscriber_PATViewed_RecordsViewSecretAction(t *testing.T) {
	store := &fakeStore{}
	sub := newTestSubscriber(store)
	ctx := auditCtx(t, "actor", "admin@blog.com", "1.2.3.4", "ua")
	tokenID := shared.NewID()

	require.NoError(t, sub.Handle(ctx, domainapitoken.NewPATViewed(tokenID, "resume")))
	require.Len(t, store.appended, 1)
	event := store.appended[0]
	assert.Equal(t, domainaudit.ActionViewSecret, event.Action)
	assert.Equal(t, domainaudit.ResourceRef{Type: "api_token", ID: tokenID.String(), Name: "resume"}, event.Resource)
	assert.Equal(t, "查看访问令牌「resume」", event.Summary)
	assert.Equal(t, "actor", event.Actor.UserID)
	assert.Empty(t, event.Changes)
	assert.Empty(t, event.Metadata)
}
