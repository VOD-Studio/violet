package notification

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/rs/zerolog"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainapitoken "violet-api/internal/domain/api_token"
	domainchat "violet-api/internal/domain/chat"
	domaincomment "violet-api/internal/domain/comment"
	domainfriendlink "violet-api/internal/domain/friendlink"
	domainnotification "violet-api/internal/domain/notification"
	domainshared "violet-api/internal/domain/shared"
	domainsubscription "violet-api/internal/domain/subscription"
	domaintweet "violet-api/internal/domain/tweet"
	domainuser "violet-api/internal/domain/user"
	domainwindow "violet-api/internal/domain/window"
)

// --- fakes ---

// fakeStoreCorrect 实现完整的 NotificationRepository 接口（只关心 Save）。
type fakeStoreCorrect struct {
	saved []*domainnotification.Notification
	err   error
}

func (f *fakeStoreCorrect) Save(_ context.Context, n *domainnotification.Notification) error {
	if f.err != nil {
		return f.err
	}
	f.saved = append(f.saved, n)
	return nil
}
func (f *fakeStoreCorrect) FindByID(context.Context, domainshared.ID, domainshared.ID) (*domainnotification.Notification, error) {
	return nil, nil
}
func (f *fakeStoreCorrect) FindPage(context.Context, domainnotification.ListFilter, domainshared.PageQuery) (domainshared.PageResult[*domainnotification.Notification], error) {
	return domainshared.PageResult[*domainnotification.Notification]{}, nil
}
func (f *fakeStoreCorrect) CountUnread(context.Context, domainshared.ID) (int64, error) {
	return 0, nil
}
func (f *fakeStoreCorrect) MarkAsRead(context.Context, domainshared.ID, domainshared.ID, time.Time) error {
	return nil
}
func (f *fakeStoreCorrect) MarkAllAsRead(context.Context, domainshared.ID, time.Time) error {
	return nil
}
func (f *fakeStoreCorrect) FindAfterID(context.Context, domainshared.ID, domainshared.ID, int) ([]*domainnotification.Notification, error) {
	return nil, nil
}

type fakeSubLookup struct {
	ownerID domainshared.ID
	err     error
}

func (f *fakeSubLookup) FindOwnerID(context.Context, domainshared.ID) (domainshared.ID, error) {
	return f.ownerID, f.err
}

type fakeCommentLookup struct {
	authorID *domainshared.ID
	err      error
}

func (f *fakeCommentLookup) FindAuthorID(context.Context, domainshared.ID) (*domainshared.ID, error) {
	return f.authorID, f.err
}

type fakeAdminLookup struct {
	ids []domainshared.ID
	err error
}

func (f *fakeAdminLookup) FindAdminIDs(context.Context) ([]domainshared.ID, error) {
	return f.ids, f.err
}

type fakePostAuthorLookup struct {
	authorID *domainshared.ID
	err      error
}

func (f *fakePostAuthorLookup) FindPostAuthorID(context.Context, domainshared.ID) (*domainshared.ID, error) {
	return f.authorID, f.err
}

type fakeFriendlinkLookup struct {
	applicantID *domainshared.ID
	err         error
}

func (f *fakeFriendlinkLookup) FindApplicantID(context.Context, domainshared.ID) (*domainshared.ID, error) {
	return f.applicantID, f.err
}

// --- test helpers ---

func newTestSubscriber(store *fakeStoreCorrect, subLookup SubscriptionOwnerLookup, commentLookup CommentAuthorLookup, adminLookup AdminUserLookup, friendlinkLookup FriendLinkApplicantLookup, postAuthorLookup CommentPostAuthorLookup) *Subscriber {
	return NewSubscriber(store, Lookups{
		SubscriptionOwner:   subLookup,
		CommentAuthor:       commentLookup,
		AdminUsers:          adminLookup,
		FriendLinkApplicant: friendlinkLookup,
		CommentPostAuthor:   postAuthorLookup,
		Actor:               stubActorLookup{},
	}, zerolog.Nop())
}

// stubLookups 返回全部端口为空实现的 Lookups，供只关心个别端口的测试按需覆盖。
func stubLookups() Lookups {
	return Lookups{
		SubscriptionOwner:   &fakeSubLookup{},
		CommentAuthor:       &fakeCommentLookup{},
		AdminUsers:          &fakeAdminLookup{},
		FriendLinkApplicant: &fakeFriendlinkLookup{},
		CommentPostAuthor:   &fakePostAuthorLookup{},
		Actor:               stubActorLookup{},
	}
}

// stubActorLookup 固定返回互动发起者资料，让推文通知标题与结构化行为人可断言。
type stubActorLookup struct{}

func (stubActorLookup) FindActor(context.Context, domainshared.ID) Actor {
	return Actor{Name: "Alice", AvatarURL: "https://cdn.example/alice.png"}
}

func newID() domainshared.ID { return domainshared.NewID() }

// --- tests ---

func TestSubscriber_SubscriptionFetched_Failure_WritesNotification(t *testing.T) {
	store := &fakeStoreCorrect{}
	subID := newID()
	ownerID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{ownerID: ownerID},
		&fakeCommentLookup{},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{},
	)

	err := sub.Handle(context.Background(), domainsubscription.NewSubscriptionFetched(
		subID, "rua.plus", false, 0, 1, "源站连接失败", "transient", true, false,
	))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)

	n := store.saved[0]
	assert.Equal(t, ownerID, n.UserID())
	assert.Equal(t, domainnotification.SourceSubscriptionFailed, n.SourceType())
	assert.Equal(t, subID, n.SourceID())
	assert.Contains(t, n.Title(), "rua.plus")
	assert.Contains(t, n.Title(), "抓取失败")
	assert.Equal(t, "源站连接失败", n.Body())
}

func TestSubscriber_SubscriptionFetched_Success_NoNotification(t *testing.T) {
	store := &fakeStoreCorrect{}
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	err := sub.Handle(context.Background(), domainsubscription.NewSubscriptionFetched(
		newID(), "test", true, 5, 0, "", "", true, false,
	))
	require.NoError(t, err)
	assert.Empty(t, store.saved)
}

func TestSubscriber_SubscriptionFetched_ManualSuccess_WritesNotification(t *testing.T) {
	store := &fakeStoreCorrect{}
	ownerID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{ownerID: ownerID},
		&fakeCommentLookup{},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{},
	)

	// 手动触发（isSystem=false）+ 成功 → 应通知
	err := sub.Handle(context.Background(), domainsubscription.NewSubscriptionFetched(
		newID(), "rua.plus", true, 3, 0, "", "", false, false,
	))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, domainnotification.SourceSubscriptionSucceeded, store.saved[0].SourceType())
	assert.Contains(t, store.saved[0].Title(), "抓取完成")
	assert.Contains(t, store.saved[0].Body(), "3 篇")
}

func TestSubscriber_FriendLinkCreated_NotifiesAdmins(t *testing.T) {
	store := &fakeStoreCorrect{}
	admin1, admin2 := newID(), newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{},
		&fakeAdminLookup{ids: []domainshared.ID{admin1, admin2}},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{},
	)

	err := sub.Handle(context.Background(), domainfriendlink.NewFriendLinkCreated(
		newID(), "测试站", "https://example.com", "一个测试站点",
	))
	require.NoError(t, err)
	require.Len(t, store.saved, 2)
	assert.Equal(t, admin1, store.saved[0].UserID())
	assert.Equal(t, admin2, store.saved[1].UserID())
	assert.Equal(t, domainnotification.SourceFriendLinkApplied, store.saved[0].SourceType())
	assert.Contains(t, store.saved[0].Title(), "测试站")
}

func TestSubscriber_CommentApproved_NotifiesAuthor(t *testing.T) {
	store := &fakeStoreCorrect{}
	commentID := newID()
	authorID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{authorID: &authorID},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{},
	)

	err := sub.Handle(context.Background(), domaincomment.NewCommentApproved(commentID))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, authorID, store.saved[0].UserID())
	assert.Equal(t, domainnotification.SourceCommentApproved, store.saved[0].SourceType())
	assert.Equal(t, commentID, store.saved[0].SourceID())
}

func TestSubscriber_CommentApproved_Anonymous_NoNotification(t *testing.T) {
	store := &fakeStoreCorrect{}
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{authorID: nil},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{},
	)

	err := sub.Handle(context.Background(), domaincomment.NewCommentApproved(newID()))
	require.NoError(t, err)
	assert.Empty(t, store.saved)
}

func TestSubscriber_UnknownEvent_NoNotification(t *testing.T) {
	store := &fakeStoreCorrect{}
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	// 用未映射的事件类型
	err := sub.Handle(context.Background(), domainsubscription.NewSubscriptionPaused(newID()))
	require.NoError(t, err)
	assert.Empty(t, store.saved)
}

func TestSubscriber_FriendLinkApproved_NotifiesApplicant(t *testing.T) {
	store := &fakeStoreCorrect{}
	applicantID := newID()
	linkID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{applicantID: &applicantID},
		&fakePostAuthorLookup{},
	)

	err := sub.Handle(context.Background(), domainfriendlink.NewFriendLinkApproved(linkID, "测试站", "pending", "一个测试站点"))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, applicantID, store.saved[0].UserID())
	assert.Equal(t, domainnotification.SourceFriendLinkReviewed, store.saved[0].SourceType())
	assert.Contains(t, store.saved[0].Title(), "已通过")
}

func TestSubscriber_FriendLinkRejected_NotifiesApplicant(t *testing.T) {
	store := &fakeStoreCorrect{}
	applicantID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{applicantID: &applicantID},
		&fakePostAuthorLookup{},
	)

	err := sub.Handle(context.Background(), domainfriendlink.NewFriendLinkRejected(newID(), "测试站", "pending", "一个测试站点"))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, domainnotification.SourceFriendLinkReviewed, store.saved[0].SourceType())
	assert.Contains(t, store.saved[0].Title(), "未通过")
}

func TestSubscriber_FriendLinkReviewed_Anonymous_NoNotification(t *testing.T) {
	store := &fakeStoreCorrect{}
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{applicantID: nil},
		&fakePostAuthorLookup{},
	)

	err := sub.Handle(context.Background(), domainfriendlink.NewFriendLinkApproved(newID(), "测试站", "pending", "一个测试站点"))
	require.NoError(t, err)
	assert.Empty(t, store.saved)
}

func TestSubscriber_StoreError_FailSafeReturnsNil(t *testing.T) {
	store := &fakeStoreCorrect{err: errors.New("db down")}
	sub := newTestSubscriber(store,
		&fakeSubLookup{ownerID: newID()},
		&fakeCommentLookup{},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{},
	)

	// 写入失败应降级（fail-safe）：记日志后返回 nil，不阻断 EventBus
	err := sub.Handle(context.Background(), domainsubscription.NewSubscriptionFetched(
		newID(), "test", false, 0, 1, "err", "transient", true, false,
	))
	assert.NoError(t, err)
}

// fakeNotifier 记录 Push 调用，验证 PushingSubscriber 仅在 Save 成功时才推送。
type fakeNotifier struct {
	pushed []domainshared.ID
	events []SSEEvent
}

func (f *fakeNotifier) Push(id domainshared.ID, e SSEEvent) {
	f.pushed = append(f.pushed, id)
	f.events = append(f.events, e)
}

func TestPushingSubscriber_StoreError_FailSafeNoPush(t *testing.T) {
	store := &fakeStoreCorrect{err: errors.New("db down")}
	notif := &fakeNotifier{}
	lookups := stubLookups()
	lookups.SubscriptionOwner = &fakeSubLookup{ownerID: newID()}
	sub := NewPushingSubscriber(store, lookups, notif, nil, zerolog.Nop())

	err := sub.Handle(context.Background(), domainsubscription.NewSubscriptionFetched(
		newID(), "test", false, 0, 1, "err", "transient", true, false,
	))
	assert.NoError(t, err)
	assert.Empty(t, notif.pushed) // Save 失败不应推送
}

// --- 账号安全通知 ---

func TestSubscriber_PasswordChanged_NotifiesSelf(t *testing.T) {
	store := &fakeStoreCorrect{}
	userID := newID()
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	err := sub.Handle(context.Background(), domainuser.NewUserPasswordChanged(userID))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, userID, store.saved[0].UserID())
	assert.Equal(t, domainnotification.SourceAccountSecurity, store.saved[0].SourceType())
}

func TestSubscriber_PATCreated_NotifiesSelf(t *testing.T) {
	store := &fakeStoreCorrect{}
	userID := newID()
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	err := sub.Handle(context.Background(), domainapitoken.NewPATCreated(userID, "ci-deploy"))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, userID, store.saved[0].UserID())
	assert.Contains(t, store.saved[0].Title(), "ci-deploy")
}

func TestSubscriber_RoleChanged_NotifiesSelf(t *testing.T) {
	store := &fakeStoreCorrect{}
	userID := newID()
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	err := sub.Handle(context.Background(), domainuser.NewUserRoleChanged(userID, domainuser.RoleUser, domainuser.RoleAuthor, "rua"))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, domainnotification.SourceAccountSecurity, store.saved[0].SourceType())
	assert.Contains(t, store.saved[0].Title(), "author")
}

func TestSubscriber_StatusDisabled_NotifiesSelf(t *testing.T) {
	store := &fakeStoreCorrect{}
	userID := newID()
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	err := sub.Handle(context.Background(), domainuser.NewUserStatusChanged(userID, true, false, "rua"))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Contains(t, store.saved[0].Title(), "停用")
}

func TestSubscriber_UserRegistered_NotifiesAdmins(t *testing.T) {
	store := &fakeStoreCorrect{}
	adminID := newID()
	newUser := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{},
		&fakeAdminLookup{ids: []domainshared.ID{adminID}},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{},
	)

	err := sub.Handle(context.Background(), domainuser.NewUserRegistered(newUser, mustEmail(t, "new@example.com")))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, adminID, store.saved[0].UserID())
	assert.Equal(t, domainnotification.SourceUserRegistered, store.saved[0].SourceType())
	assert.Equal(t, "new@example.com", store.saved[0].Body())
}

func TestSubscriber_WindowKnocked_NotifiesAdmins(t *testing.T) {
	store := &fakeStoreCorrect{}
	a, b := newID(), newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{},
		&fakeAdminLookup{ids: []domainshared.ID{a, b}},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{},
	)

	require.NoError(t, sub.Handle(context.Background(), domainwindow.NewKnocked("/")))
	require.NoError(t, sub.Handle(context.Background(), domainwindow.NewKnocked("/posts/saber")))
	require.Len(t, store.saved, 4)
	assert.Equal(t, domainnotification.SourceWindowKnocked, store.saved[0].SourceType())
	assert.Equal(t, "有人敲了敲窗", store.saved[0].Title())
	assert.Equal(t, "在首页", store.saved[0].Body())
	assert.Equal(t, "在 /posts/saber", store.saved[2].Body())
}

func mustEmail(t *testing.T, raw string) domainuser.Email {
	t.Helper()
	e, err := domainuser.ParseEmail(raw)
	require.NoError(t, err)
	return e
}

// --- 文章新评论通知（comment.approved 双接收者）---

func TestSubscriber_CommentApproved_NotifiesAuthorAndPostAuthor(t *testing.T) {
	store := &fakeStoreCorrect{}
	commenterID := newID()
	postAuthorID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{authorID: &commenterID},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{authorID: &postAuthorID},
	)

	err := sub.Handle(context.Background(), domaincomment.NewCommentApproved(newID()))
	require.NoError(t, err)
	require.Len(t, store.saved, 2)
	assert.Equal(t, domainnotification.SourceCommentApproved, store.saved[0].SourceType())
	assert.Equal(t, commenterID, store.saved[0].UserID())
	assert.Equal(t, domainnotification.SourceCommentCreated, store.saved[1].SourceType())
	assert.Equal(t, postAuthorID, store.saved[1].UserID())
}

func TestSubscriber_CommentApproved_SelfComment_SkipsPostAuthor(t *testing.T) {
	store := &fakeStoreCorrect{}
	sameID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{authorID: &sameID},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{authorID: &sameID},
	)

	err := sub.Handle(context.Background(), domaincomment.NewCommentApproved(newID()))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, domainnotification.SourceCommentApproved, store.saved[0].SourceType())
}

func TestSubscriber_CommentApproved_Anonymous_NotifiesPostAuthor(t *testing.T) {
	store := &fakeStoreCorrect{}
	postAuthorID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{authorID: nil},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{authorID: &postAuthorID},
	)

	err := sub.Handle(context.Background(), domaincomment.NewCommentApproved(newID()))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, domainnotification.SourceCommentCreated, store.saved[0].SourceType())
	assert.Equal(t, postAuthorID, store.saved[0].UserID())
}

func TestSubscriber_CommentSpammed_NotifiesAuthor(t *testing.T) {
	store := &fakeStoreCorrect{}
	authorID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{authorID: &authorID},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{},
	)

	err := sub.Handle(context.Background(), domaincomment.NewCommentSpammed(newID()))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, domainnotification.SourceCommentRejected, store.saved[0].SourceType())
	assert.Equal(t, authorID, store.saved[0].UserID())
}

func TestSubscriber_SubscriptionFetched_AutoPaused_AppendsHint(t *testing.T) {
	store := &fakeStoreCorrect{}
	ownerID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{ownerID: ownerID},
		&fakeCommentLookup{},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{},
	)

	err := sub.Handle(context.Background(), domainsubscription.NewSubscriptionFetched(
		newID(), "rua.plus", false, 0, 1, "源站连接失败", "transient", true, true,
	))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Contains(t, store.saved[0].Body(), "自动暂停")
	assert.Contains(t, store.saved[0].Body(), "源站连接失败")
}

func TestSubscriber_CommentSubmitted_NotifiesAdmins(t *testing.T) {
	store := &fakeStoreCorrect{}
	adminID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{},
		&fakeAdminLookup{ids: []domainshared.ID{adminID}},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{},
	)

	err := sub.Handle(context.Background(), domaincomment.NewCommentSubmitted(newID()))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, adminID, store.saved[0].UserID())
	assert.Equal(t, domainnotification.SourceCommentPending, store.saved[0].SourceType())
}

func TestSubscriber_CommentAutoApproved_SkipsCommenterNotifiesPostAuthor(t *testing.T) {
	store := &fakeStoreCorrect{}
	commenterID := newID()
	postAuthorID := newID()
	sub := newTestSubscriber(store,
		&fakeSubLookup{},
		&fakeCommentLookup{authorID: &commenterID},
		&fakeAdminLookup{},
		&fakeFriendlinkLookup{},
		&fakePostAuthorLookup{authorID: &postAuthorID},
	)

	err := sub.Handle(context.Background(), domaincomment.NewCommentAutoApproved(newID()))
	require.NoError(t, err)
	require.Len(t, store.saved, 1)
	assert.Equal(t, domainnotification.SourceCommentCreated, store.saved[0].SourceType())
	assert.Equal(t, postAuthorID, store.saved[0].UserID())
}

// --- 推文互动通知 ---

func newTweet(t *testing.T, authorID domainshared.ID, content string) *domaintweet.Tweet {
	t.Helper()
	tw, err := domaintweet.NewTweet(authorID, content, nil, nil)
	require.NoError(t, err)
	return tw
}

func TestSubscriber_TweetLiked_NotifiesAuthor(t *testing.T) {
	store := &fakeStoreCorrect{}
	authorID, actorID := newID(), newID()
	tw := newTweet(t, authorID, "今天写了点代码")
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetLiked(tw, actorID)))

	require.Len(t, store.saved, 1)
	saved := store.saved[0]
	assert.Equal(t, authorID, saved.UserID())
	assert.Equal(t, domainnotification.SourceTweetLiked, saved.SourceType())
	assert.Equal(t, tw.ID(), saved.SourceID(), "通知指向被点赞的推文")
	assert.Equal(t, "Alice 赞了你的推文", saved.Title())
	assert.Equal(t, "今天写了点代码", saved.Body())
	assert.Equal(t, actorID.String(), saved.Payload()["actor_id"])
}

func TestSubscriber_TweetLiked_SelfLikeSkipped(t *testing.T) {
	store := &fakeStoreCorrect{}
	authorID := newID()
	tw := newTweet(t, authorID, "自赞不通知")
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetLiked(tw, authorID)))
	assert.Empty(t, store.saved)
}

func TestSubscriber_TweetQuoted_NotifiesQuotedAuthor(t *testing.T) {
	store := &fakeStoreCorrect{}
	quotedAuthorID, actorID := newID(), newID()
	quoted := newTweet(t, quotedAuthorID, "原推文")
	quote := newTweet(t, actorID, "转发说两句")
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetQuoted(quoted, quote)))

	require.Len(t, store.saved, 1)
	saved := store.saved[0]
	assert.Equal(t, quotedAuthorID, saved.UserID())
	assert.Equal(t, domainnotification.SourceTweetQuoted, saved.SourceType())
	assert.Equal(t, quoted.ID(), saved.SourceID(), "通知落回原推文而非引用推文")
	assert.Equal(t, "Alice 转发了你的推文", saved.Title())
	assert.Equal(t, quote.ID().String(), saved.Payload()["quote_tweet_id"])
}

func TestSubscriber_TweetQuoted_SelfQuoteSkipped(t *testing.T) {
	store := &fakeStoreCorrect{}
	authorID := newID()
	quoted := newTweet(t, authorID, "原推文")
	quote := newTweet(t, authorID, "自我转发")
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetQuoted(quoted, quote)))
	assert.Empty(t, store.saved)
}

func TestSubscriber_TweetCommented_TopLevelNotifiesTweetAuthor(t *testing.T) {
	store := &fakeStoreCorrect{}
	tweetAuthorID, actorID := newID(), newID()
	tw := newTweet(t, tweetAuthorID, "被评论的推文")
	c, err := domaintweet.NewComment(tw.ID(), actorID, "说得好")
	require.NoError(t, err)
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetCommented(c, tw, nil)))

	require.Len(t, store.saved, 1)
	saved := store.saved[0]
	assert.Equal(t, tweetAuthorID, saved.UserID())
	assert.Equal(t, domainnotification.SourceTweetCommented, saved.SourceType())
	assert.Equal(t, "Alice 评论了你的推文", saved.Title())
	assert.Equal(t, c.ID().String(), saved.Payload()["comment_id"])
}

// 回复别人推文下的评论 → 评论作者与推文作者各收一条，来源类型不同。
func TestSubscriber_TweetCommented_ReplyNotifiesBothParties(t *testing.T) {
	store := &fakeStoreCorrect{}
	tweetAuthorID, repliedAuthorID, actorID := newID(), newID(), newID()
	tw := newTweet(t, tweetAuthorID, "被评论的推文")
	c, err := domaintweet.NewComment(tw.ID(), actorID, "我也觉得")
	require.NoError(t, err)
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetCommented(c, tw, &repliedAuthorID)))

	require.Len(t, store.saved, 2)
	assert.Equal(t, repliedAuthorID, store.saved[0].UserID())
	assert.Equal(t, domainnotification.SourceTweetCommentReplied, store.saved[0].SourceType())
	assert.Equal(t, "Alice 回复了你的评论", store.saved[0].Title())
	assert.Equal(t, tweetAuthorID, store.saved[1].UserID())
	assert.Equal(t, domainnotification.SourceTweetCommented, store.saved[1].SourceType())
}

// 推文作者就是被回复的评论作者时只发一条，避免同一条评论两次打扰。
func TestSubscriber_TweetCommented_SameRecipientDeduped(t *testing.T) {
	store := &fakeStoreCorrect{}
	authorID, actorID := newID(), newID()
	tw := newTweet(t, authorID, "楼主的推文")
	c, err := domaintweet.NewComment(tw.ID(), actorID, "回复楼主")
	require.NoError(t, err)
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetCommented(c, tw, &authorID)))

	require.Len(t, store.saved, 1)
	assert.Equal(t, domainnotification.SourceTweetCommentReplied, store.saved[0].SourceType())
}

// 自评自己的推文不通知（唯一接收者就是操作者本人）。
func TestSubscriber_TweetCommented_SelfCommentSkipped(t *testing.T) {
	store := &fakeStoreCorrect{}
	authorID := newID()
	tw := newTweet(t, authorID, "自己的推文")
	c, err := domaintweet.NewComment(tw.ID(), authorID, "补充一句")
	require.NoError(t, err)
	sub := newTestSubscriber(store, &fakeSubLookup{}, &fakeCommentLookup{}, &fakeAdminLookup{}, &fakeFriendlinkLookup{}, &fakePostAuthorLookup{})

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetCommented(c, tw, nil)))
	assert.Empty(t, store.saved)
}

// actorLookup 查不到展示名时标题用「有人」兜底，不出现空引号。
func TestSubscriber_TweetLiked_UnknownActorFallsBack(t *testing.T) {
	store := &fakeStoreCorrect{}
	authorID := newID()
	tw := newTweet(t, authorID, "内容")
	lookups := stubLookups()
	lookups.Actor = emptyActorLookup{}
	sub := NewSubscriber(store, lookups, zerolog.Nop())

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetLiked(tw, newID())))

	require.Len(t, store.saved, 1)
	assert.Equal(t, "有人 赞了你的推文", store.saved[0].Title())
}

// emptyActorLookup 模拟用户已注销等查不到展示名的场景。
type emptyActorLookup struct{}

func (emptyActorLookup) FindActor(context.Context, domainshared.ID) Actor { return Actor{} }

// fakeBrowserPusher 记录浏览器推送调用，验证 SSE 与 Web Push 双通道并行。
type fakeBrowserPusher struct {
	pushed []BrowserNotification
}

func (f *fakeBrowserPusher) PushBrowser(_ context.Context, _ domainshared.ID, n BrowserNotification) {
	f.pushed = append(f.pushed, n)
}

// 写通知成功后 SSE 与浏览器推送都触发，且浏览器通知带落地路径。
func TestPushingSubscriber_TweetLiked_PushesSSEAndBrowser(t *testing.T) {
	store := &fakeStoreCorrect{}
	notif := &fakeNotifier{}
	browser := &fakeBrowserPusher{}
	authorID := newID()
	tw := newTweet(t, authorID, "推文正文")
	sub := NewPushingSubscriber(store, stubLookups(), notif, browser, zerolog.Nop())

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetLiked(tw, newID())))

	require.Len(t, store.saved, 1)
	assert.Equal(t, []domainshared.ID{authorID}, notif.pushed)
	require.Len(t, browser.pushed, 1)
	assert.Equal(t, "Alice 赞了你的推文", browser.pushed[0].Title)
	assert.Equal(t, "/tweets/"+tw.ID().String(), browser.pushed[0].URL)
	assert.Equal(t, domainnotification.SourceTweetLiked, browser.pushed[0].SourceType)
}

// 频道点名提及：铃铛与 SSE 照常，浏览器系统通知交给聊天推送，避免一条提及弹两次。
func TestPushingSubscriber_ChannelMentioned_SkipsBrowserPush(t *testing.T) {
	store := &fakeStoreCorrect{}
	notif := &fakeNotifier{}
	browser := &fakeBrowserPusher{}
	mentionedID := newID()
	sub := NewPushingSubscriber(store, stubLookups(), notif, browser, zerolog.Nop())

	event := domainchat.NewChannelMentioned(newID(), newID(), newID(), mentionedID, "大厅", "@站长 来看看")
	require.NoError(t, sub.Handle(context.Background(), event))

	require.Len(t, store.saved, 1)
	assert.Equal(t, []domainshared.ID{mentionedID}, notif.pushed)
	assert.Empty(t, browser.pushed)
}

// Save 失败时两个推送通道都不触发（fail-safe 一致性）。
func TestPushingSubscriber_StoreError_NoBrowserPush(t *testing.T) {
	store := &fakeStoreCorrect{err: errors.New("db down")}
	browser := &fakeBrowserPusher{}
	tw := newTweet(t, newID(), "推文正文")
	sub := NewPushingSubscriber(store, stubLookups(), &fakeNotifier{}, browser, zerolog.Nop())

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetLiked(tw, newID())))
	assert.Empty(t, browser.pushed)
}

type redactingStore struct {
	fakeStoreCorrect
	redacted []domainshared.ID
}

func (s *redactingStore) RedactTweetExcerpts(_ context.Context, tweetID, _ domainshared.ID) error {
	s.redacted = append(s.redacted, tweetID)
	return nil
}

func TestSubscriber_HideTweetRedactsNotificationExcerpts(t *testing.T) {
	store := &redactingStore{}
	sub := NewSubscriber(store, Lookups{}, zerolog.Nop())
	tw, err := domaintweet.NewTweet(domainshared.NewID(), "要隐藏的推文", nil, nil)
	require.NoError(t, err)

	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetModerated(tw, domaintweet.ActionHide)))
	require.NoError(t, sub.Handle(context.Background(), domaintweet.NewTweetModerated(tw, domaintweet.ActionRestore)))

	assert.Equal(t, []domainshared.ID{tw.ID()}, store.redacted, "只在隐藏时抹掉，恢复不动")
	assert.Empty(t, store.saved, "运营事件本身不产生通知")
}
