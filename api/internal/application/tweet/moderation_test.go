package tweet

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
	domaintweet "violet-api/internal/domain/tweet"
)

// moderationRepo 在推文替身上补齐运营状态端口。
type moderationRepo struct {
	*fakeTweetRepo
	pinned   *domaintweet.Tweet
	replaced *domaintweet.Tweet
	changed  []*domaintweet.Tweet
	hidden   map[string]bool
}

func (m *moderationRepo) FindPinned(context.Context) (*domaintweet.Tweet, error) {
	return m.pinned, nil
}
func (m *moderationRepo) Pin(context.Context, shared.ID, time.Time) (*domaintweet.Tweet, error) {
	return m.replaced, nil
}
func (m *moderationRepo) Unpin(context.Context, shared.ID) (bool, error) { return true, nil }
func (m *moderationRepo) SetHidden(context.Context, []shared.ID, bool, time.Time) ([]*domaintweet.Tweet, error) {
	return m.changed, nil
}
func (m *moderationRepo) FindHiddenIDs(context.Context, []shared.ID) (map[string]bool, error) {
	return m.hidden, nil
}
func (m *moderationRepo) FindByAuthorIncludingHidden(ctx context.Context, authorID shared.ID, cursor *domaintweet.Cursor, limit int) ([]*domaintweet.Tweet, error) {
	return m.FindByAuthor(ctx, authorID, cursor, limit)
}
func (m *moderationRepo) FindAdminPage(context.Context, domaintweet.AdminFilter, shared.PageQuery) (shared.PageResult[*domaintweet.Tweet], error) {
	return shared.PageResult[*domaintweet.Tweet]{}, nil
}
func (m *moderationRepo) CountAdmin(context.Context, domaintweet.AdminFilter) (domaintweet.AdminCounts, error) {
	return domaintweet.AdminCounts{}, nil
}

func moderatedTweet(t *testing.T, author shared.ID, hidden bool) *domaintweet.Tweet {
	t.Helper()
	now := time.Now()
	var hiddenAt *time.Time
	if hidden {
		hiddenAt = &now
	}
	return domaintweet.ReconstructTweet(shared.NewID(), author, "正文", nil, nil, 0, 0, now, now).
		WithModeration(hiddenAt, nil)
}

func newModerationService(repo *moderationRepo, perm TweetPermissionChecker, bus *captureBus) *Service {
	return NewService(repo, nil, &fakeUserRepo{}, nil, nil, nil, perm, nil, bus)
}

func TestPinReplacesPreviousAndAudits(t *testing.T) {
	author := shared.NewID()
	target := moderatedTweet(t, author, false)
	old := moderatedTweet(t, author, false)
	repo := &moderationRepo{
		fakeTweetRepo: &fakeTweetRepo{findByIDData: map[string]*domaintweet.Tweet{target.ID().String(): target}},
		replaced:      old,
	}
	bus := &captureBus{}
	require.NoError(t, newModerationService(repo, nil, bus).Pin(context.Background(), target.ID().String()))

	require.Len(t, bus.events, 2)
	first := bus.events[0].(domaintweet.TweetModerated)
	second := bus.events[1].(domaintweet.TweetModerated)
	assert.Equal(t, domaintweet.ActionUnpin, first.Action)
	assert.Equal(t, old.ID(), first.AggregateID())
	assert.Equal(t, domaintweet.ActionPin, second.Action)
	assert.Equal(t, target.ID(), second.AggregateID())
}

func TestSetHiddenAuditsOnlyChangedTweets(t *testing.T) {
	a := moderatedTweet(t, shared.NewID(), false)
	repo := &moderationRepo{fakeTweetRepo: &fakeTweetRepo{}, changed: []*domaintweet.Tweet{a}}
	bus := &captureBus{}
	n, err := newModerationService(repo, nil, bus).
		SetHidden(context.Background(), []string{a.ID().String(), shared.NewID().String(), a.ID().String()}, true)
	require.NoError(t, err)
	assert.Equal(t, 1, n)
	require.Len(t, bus.events, 1)
	assert.Equal(t, domaintweet.ActionHide, bus.events[0].(domaintweet.TweetModerated).Action)
}

func TestBulkIDsValidation(t *testing.T) {
	_, err := parseBulkIDs(nil)
	assert.Error(t, err)
	_, err = parseBulkIDs([]string{"not-a-uuid"})
	assert.Error(t, err)
	many := make([]string, maxBulkTweets+1)
	for i := range many {
		many[i] = shared.NewID().String()
	}
	_, err = parseBulkIDs(many)
	assert.Error(t, err)
}

func TestHiddenTweetVisibleOnlyToAuthorAndModerator(t *testing.T) {
	author := shared.NewID()
	tw := moderatedTweet(t, author, true)
	// FindByIDs 只读公开推文，隐藏的那条只在 FindByID 里能读到。
	repo := &moderationRepo{fakeTweetRepo: &fakeTweetRepo{findByIDData: map[string]*domaintweet.Tweet{}}}
	byID := &hiddenOnlyRepo{moderationRepo: repo, tweet: tw}

	svc := NewService(byID, nil, &fakeUserRepo{}, nil, nil, nil,
		adminOnlyPerm{}, nil, &captureBus{})

	_, err := svc.GetByID(ctxWithUser(shared.NewID().String(), "user", false), tw.ID().String())
	assert.ErrorIs(t, err, domaintweet.ErrNotFound)

	dto, err := svc.GetByID(ctxWithUser(author.String(), "user", false), tw.ID().String())
	require.NoError(t, err)
	assert.True(t, dto.Hidden)

	dto, err = svc.GetByID(ctxWithUser(shared.NewID().String(), "admin", false), tw.ID().String())
	require.NoError(t, err)
	assert.True(t, dto.Hidden)
}

func TestQuoteOfHiddenTweetIsMarked(t *testing.T) {
	quoted := shared.NewID()
	now := time.Now()
	quote := domaintweet.ReconstructTweet(shared.NewID(), shared.NewID(), "引用", nil, &quoted, 0, 0, now, now)
	repo := &moderationRepo{
		fakeTweetRepo: &fakeTweetRepo{findByIDData: map[string]*domaintweet.Tweet{}},
		hidden:        map[string]bool{quoted.String(): true},
	}
	dtos := newModerationService(repo, nil, &captureBus{}).toDTOs(context.Background(), []*domaintweet.Tweet{quote})
	require.Len(t, dtos, 1)
	assert.Nil(t, dtos[0].QuotedTweet)
	assert.True(t, dtos[0].QuotedHidden)
}

// hiddenOnlyRepo 让 FindByID 返回隐藏推文，FindByIDs 按公开口径读不到它。
type hiddenOnlyRepo struct {
	*moderationRepo
	tweet *domaintweet.Tweet
}

func (h *hiddenOnlyRepo) FindByID(_ context.Context, id shared.ID) (*domaintweet.Tweet, error) {
	if id == h.tweet.ID() {
		return h.tweet, nil
	}
	return nil, domaintweet.ErrNotFound
}

// adminOnlyPerm 只有 admin 角色拥有权限。
type adminOnlyPerm struct{}

func (adminOnlyPerm) HasPermission(role string, _ bool, _ ...string) bool { return role == "admin" }

func TestHiddenTweetCommentsClosedToOthers(t *testing.T) {
	author := shared.NewID()
	tw := moderatedTweet(t, author, true)
	repo := &hiddenOnlyRepo{
		moderationRepo: &moderationRepo{fakeTweetRepo: &fakeTweetRepo{findByIDData: map[string]*domaintweet.Tweet{}}},
		tweet:          tw,
	}
	comments := &fakeCommentRepo{}
	svc := NewService(repo, comments, &fakeUserRepo{}, nil, nil, nil, adminOnlyPerm{}, nil, &captureBus{})
	stranger := ctxWithUser(shared.NewID().String(), "user", false)

	_, _, err := svc.ListComments(stranger, tw.ID().String(), "", 1, 20)
	assert.ErrorIs(t, err, domaintweet.ErrNotFound)
	_, _, err = svc.ListReplies(stranger, tw.ID().String(), shared.NewID().String(), 1, 20)
	assert.ErrorIs(t, err, domaintweet.ErrNotFound)
	_, err = svc.CreateComment(stranger, CreateCommentInput{TweetID: tw.ID().String(), AuthorID: shared.NewID().String(), Body: "看得到吗"})
	assert.ErrorIs(t, err, domaintweet.ErrNotFound)

	_, _, err = svc.ListComments(ctxWithUser(author.String(), "user", false), tw.ID().String(), "", 1, 20)
	assert.NoError(t, err)
	_, _, err = svc.ListComments(ctxWithUser(shared.NewID().String(), "admin", false), tw.ID().String(), "", 1, 20)
	assert.NoError(t, err)

	// 点赞与取消点赞同样对他人关闭，作者本人照常。
	strangerID := shared.NewID().String()
	strangerCtx := ctxWithUser(strangerID, "user", false)
	assert.ErrorIs(t, svc.Like(strangerCtx, strangerID, tw.ID().String()), domaintweet.ErrNotFound)
	assert.ErrorIs(t, svc.Unlike(strangerCtx, strangerID, tw.ID().String()), domaintweet.ErrNotFound)
	authorCtx := ctxWithUser(author.String(), "user", false)
	assert.NoError(t, svc.Like(authorCtx, author.String(), tw.ID().String()))

	// 评论回应等相邻用例经 FindVisibleByID 读取，规则一致。
	_, err = svc.FindVisibleByID(strangerCtx, tw.ID())
	assert.ErrorIs(t, err, domaintweet.ErrNotFound)
	got, err := svc.FindVisibleByID(ctxWithUser(shared.NewID().String(), "admin", false), tw.ID())
	require.NoError(t, err)
	assert.Equal(t, tw.ID(), got.ID())
}

// failingLookupRepo 推文查询本身出错（非不存在）。
type failingLookupRepo struct{ *moderationRepo }

func (failingLookupRepo) FindByID(context.Context, shared.ID) (*domaintweet.Tweet, error) {
	return nil, shared.Internal("查询推文失败", errors.New("connection reset"))
}

func TestHiddenTweetGateFailsClosedOnLookupError(t *testing.T) {
	repo := failingLookupRepo{&moderationRepo{fakeTweetRepo: &fakeTweetRepo{findByIDData: map[string]*domaintweet.Tweet{}}}}
	svc := NewService(repo, &fakeCommentRepo{}, &fakeUserRepo{}, nil, nil, nil, adminOnlyPerm{}, nil, &captureBus{})
	ctx := ctxWithUser(shared.NewID().String(), "user", false)

	_, _, err := svc.ListComments(ctx, shared.NewID().String(), "", 1, 20)
	require.Error(t, err)
	assert.NotErrorIs(t, err, domaintweet.ErrNotFound)
	_, _, err = svc.ListReplies(ctx, shared.NewID().String(), shared.NewID().String(), 1, 20)
	require.Error(t, err)
}
