package gorm

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	domainshared "violet-api/internal/domain/shared"
	domaintweet "violet-api/internal/domain/tweet"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func seedModerationTweet(t *testing.T, db *gorm.DB, author domainshared.ID, content string, at time.Time) domainshared.ID {
	t.Helper()
	po := model.Tweet{ID: uuid.New(), AuthorID: author.UUID(), Content: content, CreatedAt: at, UpdatedAt: at}
	require.NoError(t, db.Create(&po).Error)
	return domainshared.IDFromUUID(po.ID)
}

// 置顶全站唯一并可替换；隐藏后从公开读取路径消失、作者本人仍能读到，恢复后重新出现。
func TestTweetModerationIntegration_PinAndHide(t *testing.T) {
	db := setupIntegrationDB(t)
	repo := NewTweetRepository(db)
	ctx := context.Background()
	owner := preseedAuthor(t, db)
	reader := preseedAuthor(t, db)
	base := time.Now().UTC().Add(-time.Hour).Truncate(time.Microsecond)
	a := seedModerationTweet(t, db, owner, "站长的第一条 #日常#", base)
	b := seedModerationTweet(t, db, owner, "站长的第二条", base.Add(time.Minute))
	spam := seedModerationTweet(t, db, reader, "优质外链代发 #日常#", base.Add(2*time.Minute))
	quote := model.Tweet{ID: uuid.New(), AuthorID: owner.UUID(), QuoteOf: new(spam.UUID()), CreatedAt: base.Add(3 * time.Minute), UpdatedAt: base.Add(3 * time.Minute)}
	require.NoError(t, db.Create(&quote).Error)
	require.NoError(t, db.Create(&model.TweetHashtag{TweetID: a.UUID(), Tag: "日常", CreatedAt: base}).Error)
	require.NoError(t, db.Create(&model.TweetHashtag{TweetID: spam.UUID(), Tag: "日常", CreatedAt: base}).Error)

	replaced, err := repo.Pin(ctx, a, time.Now())
	require.NoError(t, err)
	assert.Nil(t, replaced)
	replaced, err = repo.Pin(ctx, b, time.Now())
	require.NoError(t, err)
	require.NotNil(t, replaced)
	assert.Equal(t, a, replaced.ID())
	pinned, err := repo.FindPinned(ctx)
	require.NoError(t, err)
	require.NotNil(t, pinned)
	assert.Equal(t, b, pinned.ID())
	var pinCount int64
	require.NoError(t, db.Model(&model.Tweet{}).Where("pinned_at IS NOT NULL").Count(&pinCount).Error)
	assert.EqualValues(t, 1, pinCount)

	// 点赞计数回写走 Save，不能把运营状态覆盖掉。
	tw, err := repo.FindByID(ctx, b)
	require.NoError(t, err)
	require.NoError(t, repo.Save(ctx, tw))
	tw, err = repo.FindByID(ctx, b)
	require.NoError(t, err)
	assert.True(t, tw.IsPinned())

	changed, err := repo.SetHidden(ctx, []domainshared.ID{spam, b}, true, time.Now())
	require.NoError(t, err)
	assert.Len(t, changed, 2)
	again, err := repo.SetHidden(ctx, []domainshared.ID{spam}, true, time.Now())
	require.NoError(t, err)
	assert.Empty(t, again, "已隐藏的不再算作改变")
	pinned, err = repo.FindPinned(ctx)
	require.NoError(t, err)
	assert.Nil(t, pinned, "隐藏同时取消置顶")
	_, err = repo.Pin(ctx, spam, time.Now())
	assert.ErrorIs(t, err, domaintweet.ErrPinHidden)

	timeline, err := repo.FindTimeline(ctx, nil, 10)
	require.NoError(t, err)
	assert.ElementsMatch(t, []domainshared.ID{a, domainshared.IDFromUUID(quote.ID)}, ids(timeline))
	topic, err := repo.FindByTopic(ctx, "日常", nil, 10)
	require.NoError(t, err)
	assert.Equal(t, []domainshared.ID{a}, ids(topic))
	quoted, err := repo.FindByIDs(ctx, []domainshared.ID{spam})
	require.NoError(t, err)
	assert.Empty(t, quoted)
	hidden, err := repo.FindHiddenIDs(ctx, []domainshared.ID{spam, a})
	require.NoError(t, err)
	assert.Equal(t, map[string]bool{spam.String(): true}, hidden)
	_, err = repo.IncrementViewCount(ctx, spam)
	assert.ErrorIs(t, err, domaintweet.ErrNotFound, "隐藏的推文不计浏览，也不回传浏览数")
	var spamViews int64
	require.NoError(t, db.Model(&model.Tweet{}).Select("view_count").Where("id = ?", spam.UUID()).Scan(&spamViews).Error)
	assert.Zero(t, spamViews)
	views, err := repo.IncrementViewCount(ctx, a)
	require.NoError(t, err)
	assert.EqualValues(t, 1, views, "可见推文照常计数")
	counts, err := repo.CountQuotesByTweetIDs(ctx, []domainshared.ID{spam})
	require.NoError(t, err)
	assert.EqualValues(t, 1, counts[spam.String()], "可见的引用照常计数")

	own, err := repo.FindByAuthorIncludingHidden(ctx, reader, nil, 10)
	require.NoError(t, err)
	assert.Equal(t, []domainshared.ID{spam}, ids(own))
	public, err := repo.FindByAuthor(ctx, reader, nil, 10)
	require.NoError(t, err)
	assert.Empty(t, public)

	filter := domaintweet.AdminFilter{Tab: domaintweet.TabAll, ViewerID: owner}
	adminCounts, err := repo.CountAdmin(ctx, filter)
	require.NoError(t, err)
	assert.Equal(t, domaintweet.AdminCounts{All: 2, Mine: 2, Others: 0, Hidden: 2, External: 0}, adminCounts)
	filter.Tab = domaintweet.TabHidden
	page, err := repo.FindAdminPage(ctx, filter, domainshared.PageQuery{Page: 1, Limit: 10})
	require.NoError(t, err)
	assert.EqualValues(t, 2, page.Total)
	filter.Tab, filter.Keyword = domaintweet.TabHidden, "外链"
	page, err = repo.FindAdminPage(ctx, filter, domainshared.PageQuery{Page: 1, Limit: 10})
	require.NoError(t, err)
	assert.Equal(t, []domainshared.ID{spam}, ids(page.Items))

	restored, err := repo.SetHidden(ctx, []domainshared.ID{spam}, false, time.Now())
	require.NoError(t, err)
	assert.Len(t, restored, 1)
	topic, err = repo.FindByTopic(ctx, "日常", nil, 10)
	require.NoError(t, err)
	assert.ElementsMatch(t, []domainshared.ID{a, spam}, ids(topic))
	_, err = repo.Pin(ctx, a, time.Now())
	require.NoError(t, err)
	filter = domaintweet.AdminFilter{Tab: domaintweet.TabAll, ViewerID: owner}
	page, err = repo.FindAdminPage(ctx, filter, domainshared.PageQuery{Page: 1, Limit: 10})
	require.NoError(t, err)
	require.NotEmpty(t, page.Items)
	assert.Equal(t, a, page.Items[0].ID(), "置顶的排在最前")
}

func ids(tweets []*domaintweet.Tweet) []domainshared.ID {
	out := make([]domainshared.ID, len(tweets))
	for i, tw := range tweets {
		out[i] = tw.ID()
	}
	return out
}
