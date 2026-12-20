package gorm

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/application/publicprofile"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// 关闭评论或批注展示后，动态、计数与收到的回应立即同步排除，重新打开即恢复。
func TestPublicProfileIntegration_ActivityVisibilitySwitches(t *testing.T) {
	db := setupIntegrationDB(t)
	owner := preseedAuthor(t, db)
	require.NoError(t, db.Model(&model.User{}).Where("id = ?", owner.UUID()).Update("username", "profile_vis").Error)
	at := time.Now().UTC().Add(-time.Hour).Truncate(time.Microsecond)
	post := model.Post{ID: uuid.New(), AuthorID: owner.UUID(), Slug: "vis-post", Title: "Post", Status: "published", PublishedAt: &at, CreatedAt: at, UpdatedAt: at}
	require.NoError(t, db.Create(&post).Error)
	tweet := model.Tweet{ID: uuid.New(), AuthorID: owner.UUID(), Content: "tweet", CreatedAt: at, UpdatedAt: at}
	require.NoError(t, db.Create(&tweet).Error)
	comment := model.Comment{ID: uuid.New(), PostID: post.ID, CreatedBy: new(owner.UUID()), AuthorName: "profile_vis", AuthorEmail: "x@example.com", Body: "comment", Status: "approved", CreatedAt: at, UpdatedAt: at}
	require.NoError(t, db.Create(&comment).Error)
	annotation := comment
	annotation.ID, annotation.Body = uuid.New(), "annotation"
	annotation.AnchorBlockID, annotation.AnchorSelectedText, annotation.AnchorBlockTextHash = new("b1"), new("text"), new("h1")
	annotation.AnchorStartOffset, annotation.AnchorEndOffset = new(0), new(4)
	require.NoError(t, db.Create(&annotation).Error)
	require.NoError(t, db.Create(&model.TweetComment{ID: uuid.New(), TweetID: tweet.ID, AuthorID: owner.UUID(), Body: "reply", CreatedAt: at, UpdatedAt: at}).Error)

	svc := publicprofile.NewService(NewUserRepository(db), NewPublicProfileReader(db))
	ctx := context.Background()
	stats := func() publicprofile.Stats {
		p, err := svc.Get(ctx, "profile_vis")
		require.NoError(t, err)
		return p.Stats
	}
	types := func(tab string) []string {
		items, _, err := svc.List(ctx, "profile_vis", tab, "", 20)
		require.NoError(t, err)
		out := make([]string, 0, len(items))
		for _, it := range items {
			out = append(out, it.Type)
		}
		return out
	}
	assert.Equal(t, publicprofile.Stats{Posts: 1, Tweets: 1, Comments: 2, Annotations: 1}, stats())

	users := NewUserRepository(db)
	setVisibility := func(showComments, showAnnotations bool) {
		u, err := users.FindByID(ctx, owner)
		require.NoError(t, err)
		u.UpdateActivityVisibility(&showComments, &showAnnotations)
		require.NoError(t, users.Save(ctx, u))
	}

	setVisibility(false, true)
	assert.Equal(t, publicprofile.Stats{Posts: 1, Tweets: 1, Annotations: 1}, stats(), "评论与推文评论都不计")
	assert.Empty(t, types("comments"))
	assert.ElementsMatch(t, []string{"annotation", "tweet", "post"}, types("all"))
	profile, err := svc.Get(ctx, "profile_vis")
	require.NoError(t, err)
	assert.False(t, profile.ShowComments)
	assert.True(t, profile.ShowAnnotations)

	setVisibility(true, false)
	assert.Equal(t, publicprofile.Stats{Posts: 1, Tweets: 1, Comments: 2}, stats())
	assert.Empty(t, types("annotations"))

	setVisibility(true, true)
	assert.Equal(t, publicprofile.Stats{Posts: 1, Tweets: 1, Comments: 2, Annotations: 1}, stats(), "重新打开后恢复")
}
