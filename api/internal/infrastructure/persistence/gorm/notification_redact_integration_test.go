package gorm

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainnotification "violet-api/internal/domain/notification"
	domainshared "violet-api/internal/domain/shared"
)

// 推文隐藏后，别人通知里的推文摘录被抹掉；作者本人的通知与其他推文的通知不受影响。
func TestNotificationIntegration_RedactTweetExcerpts(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	author, replier, other := preseedAuthor(t, db), preseedAuthor(t, db), preseedAuthor(t, db)
	repo := NewNotificationRepository(db)
	hidden, kept := domainshared.NewID(), domainshared.NewID()

	save := func(user domainshared.ID, payload map[string]any) *domainnotification.Notification {
		n, err := domainnotification.NewNotification(user, domainshared.NewID(),
			domainnotification.SourceTweetCommentReplied, domainshared.NewID(), "回复了你的评论", "评论正文", payload)
		require.NoError(t, err)
		require.NoError(t, repo.Save(ctx, n))
		return n
	}
	toReplier := save(replier, map[string]any{"tweet_id": hidden.String(), "object_title": "隐藏推文正文", "quote": "评论正文"})
	toAuthor := save(author, map[string]any{"tweet_id": hidden.String(), "object_title": "隐藏推文正文"})
	quoted := save(other, map[string]any{"tweet_id": kept.String(), "quote_tweet_id": hidden.String(), "object_title": "原推文", "quote": "隐藏推文的引用语"})
	untouched := save(other, map[string]any{"tweet_id": kept.String(), "object_title": "另一条推文"})

	require.NoError(t, repo.RedactTweetExcerpts(ctx, hidden, author))

	payload := func(n *domainnotification.Notification) map[string]any {
		got, err := repo.FindByID(ctx, n.GetID(), n.UserID())
		require.NoError(t, err)
		return got.Payload()
	}
	p := payload(toReplier)
	assert.NotContains(t, p, "object_title", "别人通知里的隐藏推文正文被抹掉")
	assert.Equal(t, "评论正文", p["quote"], "评论自己的文字保留")
	assert.Equal(t, "隐藏推文正文", payload(toAuthor)["object_title"], "作者本人的通知保留")
	q := payload(quoted)
	assert.NotContains(t, q, "quote", "隐藏的引用推文摘录被抹掉")
	assert.Equal(t, "原推文", q["object_title"])
	assert.Equal(t, "另一条推文", payload(untouched)["object_title"])
}
