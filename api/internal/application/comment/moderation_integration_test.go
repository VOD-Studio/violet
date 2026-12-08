package comment

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	domain "violet-api/internal/domain/comment"
	domainmod "violet-api/internal/domain/moderation"
	"violet-api/internal/domain/shared"
)

type stubGuard struct {
	decision domainmod.Decision
	lastIn   domainmod.CheckInput
}

func (g *stubGuard) Check(_ context.Context, in domainmod.CheckInput) (domainmod.Decision, error) {
	g.lastIn = in
	return g.decision, nil
}

type stubBlacklistWriter struct {
	kind   domainmod.BlacklistKind
	value  string
	reason string
}

func (w *stubBlacklistWriter) UpsertBlacklistEntry(_ context.Context, kind domainmod.BlacklistKind, value, reason string) (domainmod.BlacklistEntry, error) {
	w.kind, w.value, w.reason = kind, value, reason
	return domainmod.BlacklistEntry{ID: shared.NewID(), Kind: kind, Value: value, Reason: reason, Enabled: true}, nil
}

func TestCreate_ModerationActionsAndTrustBypass(t *testing.T) {
	ctx := context.Background()
	postID := shared.NewID()
	uid := shared.NewID()

	t.Run("block 拦截且不落库", func(t *testing.T) {
		svc, repo, _, _ := newServiceWithMocks(&fakeSitePolicy{enabled: true, moderation: false})
		guard := &stubGuard{decision: domainmod.Decision{Action: domainmod.ActionBlock}}
		svc.WithModeration(guard, nil)
		repo.On("CountApprovedByUser", mock.Anything, uid).Return(int64(0), nil).Once()

		_, err := svc.Create(ctx, CreateInput{
			PostID: postID.String(), UserID: uid.String(), AuthorName: "bob", Body: "严禁内容",
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "不允许发布")
		repo.AssertNotCalled(t, "Save")
	})

	t.Run("mask 替换正文并保留真实命中", func(t *testing.T) {
		svc, repo, _, _ := newServiceWithMocks(&fakeSitePolicy{enabled: true, moderation: false})
		guard := &stubGuard{decision: domainmod.Decision{
			Action:    domainmod.ActionMask,
			Sanitized: map[string]string{"body": "别骂人***"},
			Hits:      []domainmod.RuleHit{{Source: "local", RuleType: "word", Category: "abuse", Field: "body", Label: "辱骂词库命中", Action: domainmod.ActionMask}},
		}}
		svc.WithModeration(guard, nil)
		repo.On("CountApprovedByUser", mock.Anything, uid).Return(int64(0), nil).Once()
		repo.On("Save", mock.Anything, mock.MatchedBy(func(c *domain.Comment) bool {
			return c.Body() == "别骂人***" && c.Status() == domain.StatusApproved && len(c.ModerationHits()) == 1
		})).Return(nil).Once()

		dto, err := svc.Create(ctx, CreateInput{
			PostID: postID.String(), UserID: uid.String(), AuthorName: "bob", Body: "别骂人笨蛋",
		})
		require.NoError(t, err)
		assert.Equal(t, "别骂人***", dto.Body)
		repo.AssertExpectations(t)
	})

	t.Run("spam 自动归垃圾并落库命中摘要", func(t *testing.T) {
		svc, repo, _, _ := newServiceWithMocks(&fakeSitePolicy{enabled: true, moderation: false})
		guard := &stubGuard{decision: domainmod.Decision{
			Action: domainmod.ActionSpam,
			Hits:   []domainmod.RuleHit{{Source: "local", RuleType: "link_limit", Category: "ad", Label: "包含 3 条链接（超过上限 2）", Action: domainmod.ActionSpam}},
		}}
		svc.WithModeration(guard, nil)
		repo.On("CountApprovedByUser", mock.Anything, uid).Return(int64(0), nil).Once()
		repo.On("Save", mock.Anything, mock.MatchedBy(func(c *domain.Comment) bool {
			return c.Status() == domain.StatusSpam && len(c.ModerationHits()) == 1 && c.ModerationHits()[0].RuleType == "link_limit"
		})).Return(nil).Once()

		dto, err := svc.Create(ctx, CreateInput{
			PostID: postID.String(), UserID: uid.String(), AuthorName: "bob", Body: "spam links",
		})
		require.NoError(t, err)
		assert.Equal(t, domain.StatusSpam, dto.Status)
		repo.AssertExpectations(t)
	})

	t.Run("review 即使站点免审也强制待审", func(t *testing.T) {
		svc, repo, _, _ := newServiceWithMocks(&fakeSitePolicy{enabled: true, moderation: false})
		guard := &stubGuard{decision: domainmod.Decision{
			Action: domainmod.ActionReview,
			Hits:   []domainmod.RuleHit{{Source: "local", RuleType: "word", Category: "ad", Label: "广告词库命中", Action: domainmod.ActionReview}},
		}}
		svc.WithModeration(guard, nil)
		repo.On("CountApprovedByUser", mock.Anything, uid).Return(int64(5), nil).Once()
		repo.On("Save", mock.Anything, mock.MatchedBy(func(c *domain.Comment) bool {
			return c.Status() == domain.StatusPending && len(c.ModerationHits()) == 1
		})).Return(nil).Once()

		dto, err := svc.Create(ctx, CreateInput{
			PostID: postID.String(), UserID: uid.String(), AuthorName: "bob", Body: "待复核",
		})
		require.NoError(t, err)
		assert.Equal(t, domain.StatusPending, dto.Status)
		repo.AssertExpectations(t)
	})

	t.Run("信任老用户即使开启人工审核也自动放行", func(t *testing.T) {
		svc, repo, _, _ := newServiceWithMocks(&fakeSitePolicy{enabled: true, moderation: true})
		guard := &stubGuard{decision: domainmod.Decision{Action: domainmod.ActionAllow, Trusted: true}}
		svc.WithModeration(guard, nil)
		repo.On("CountApprovedByUser", mock.Anything, uid).Return(int64(4), nil).Once()
		repo.On("Save", mock.Anything, mock.MatchedBy(func(c *domain.Comment) bool {
			return c.Status() == domain.StatusApproved
		})).Return(nil).Once()

		dto, err := svc.Create(ctx, CreateInput{
			PostID: postID.String(), UserID: uid.String(), AuthorName: "bob", Body: "老读者正常评论",
		})
		require.NoError(t, err)
		assert.Equal(t, domain.StatusApproved, dto.Status)
		assert.Equal(t, int64(4), guard.lastIn.Actor.ApprovedCount)
		repo.AssertExpectations(t)
	})
}

func TestBlacklistAuthor_WritesMatchingIdentity(t *testing.T) {
	ctx := context.Background()
	svc, repo, _, _ := newServiceWithMocks(nil)
	bl := &stubBlacklistWriter{}
	svc.WithModeration(nil, bl)

	cid := shared.NewID()
	c := domain.ReconstructComment(cid, shared.NewID(), nil, nil, cid.String()+"/", 0, nil,
		"spammer", "bot@spam.example", "", "", "买广告", nil, domain.StatusSpam, "abcdef1234567890", "", false, time.Now(), time.Now())
	repo.On("FindByID", mock.Anything, cid).Return(c, nil).Times(3)

	_, err := svc.BlacklistAuthor(ctx, cid.String(), domainmod.BlacklistIPHash, "")
	require.NoError(t, err)
	assert.Equal(t, domainmod.BlacklistIPHash, bl.kind)
	assert.Equal(t, "abcdef1234567890", bl.value)

	_, err = svc.BlacklistAuthor(ctx, cid.String(), domainmod.BlacklistEmail, "垃圾广告")
	require.NoError(t, err)
	assert.Equal(t, domainmod.BlacklistEmail, bl.kind)
	assert.Equal(t, "bot@spam.example", bl.value)

	_, err = svc.BlacklistAuthor(ctx, cid.String(), domainmod.BlacklistEmailDomain, "封禁域名")
	require.NoError(t, err)
	assert.Equal(t, domainmod.BlacklistEmailDomain, bl.kind)
	assert.Equal(t, "spam.example", bl.value)
}
