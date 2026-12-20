package gorm

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainshared "violet-api/internal/domain/shared"
	domaintag "violet-api/internal/domain/tag"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// 用量只统计公开内容：草稿、归档、回收站文章与草稿手记不计，同名话题推文单列（被隐藏的不计）且不影响闲置判定。
func TestTagRepositoryIntegration_Usage(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	author := preseedAuthor(t, db)
	seedPublicBrowsePosts(t, db, author)

	var goTag, webTag, hiddenTag, unusedTag model.Tag
	require.NoError(t, db.Where("slug = ?", "go").First(&goTag).Error)
	require.NoError(t, db.Where("slug = ?", "web").First(&webTag).Error)
	require.NoError(t, db.Where("slug = ?", "hidden").First(&hiddenTag).Error)
	require.NoError(t, db.Where("slug = ?", "unused").First(&unusedTag).Error)

	noteAt := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	publishedNote, draftNote := uuid.New(), uuid.New()
	require.NoError(t, db.Exec(`INSERT INTO notes (id, author_id, title, content_md, content_html, status, published_at)
		VALUES (?, ?, '公开手记', 'x', '<p>x</p>', 'published', ?), (?, ?, '草稿手记', 'x', '<p>x</p>', 'draft', NULL)`,
		publishedNote, author.UUID(), noteAt, draftNote, author.UUID()).Error)
	require.NoError(t, db.Exec(`INSERT INTO note_tags (note_id, tag_id) VALUES (?, ?), (?, ?)`,
		publishedNote, webTag.ID, draftNote, unusedTag.ID).Error)

	at := time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC)
	tweets := []model.Tweet{
		{ID: uuid.New(), AuthorID: author.UUID(), Content: "#go 1", CreatedAt: at, UpdatedAt: at},
		{ID: uuid.New(), AuthorID: author.UUID(), Content: "#go 2", CreatedAt: at, UpdatedAt: at},
		{ID: uuid.New(), AuthorID: author.UUID(), Content: "#unused", CreatedAt: at, UpdatedAt: at},
		{ID: uuid.New(), AuthorID: author.UUID(), Content: "#go 已隐藏", CreatedAt: at, UpdatedAt: at},
	}
	require.NoError(t, db.Create(&tweets).Error)
	require.NoError(t, db.Exec(`UPDATE tweets SET hidden_at = ? WHERE id = ?`, at, tweets[3].ID).Error)
	require.NoError(t, db.Exec(`INSERT INTO tweet_hashtags (tweet_id, tag) VALUES (?, 'go'), (?, 'go'), (?, 'unused'), (?, 'go')`,
		tweets[0].ID, tweets[1].ID, tweets[2].ID, tweets[3].ID).Error)

	repo := NewTagRepository(db)
	page, err := repo.FindUsagePage(ctx, domaintag.UsageFilter{}, domainshared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	require.Equal(t, int64(4), page.Total)
	bySlug := map[string]domaintag.Usage{}
	for _, u := range page.Items {
		bySlug[u.Tag.Slug()] = u
	}

	goUsage := bySlug["go"]
	assert.Equal(t, int64(3), goUsage.PostCount, "回收站文章不计")
	assert.Zero(t, goUsage.NoteCount)
	assert.Equal(t, int64(2), goUsage.TopicTweetCount, "被隐藏的推文不计")
	require.NotNil(t, goUsage.LastPublishedAt)
	assert.True(t, goUsage.LastPublishedAt.Equal(time.Date(2025, 4, 5, 12, 0, 0, 0, time.UTC)))

	webUsage := bySlug["web"]
	assert.Equal(t, int64(2), webUsage.PostCount)
	assert.Equal(t, int64(1), webUsage.NoteCount)
	require.NotNil(t, webUsage.LastPublishedAt)
	assert.True(t, webUsage.LastPublishedAt.Equal(noteAt), "取文章与手记中较晚的发布时间")

	hiddenUsage := bySlug["hidden"]
	assert.False(t, hiddenUsage.InUse(), "只挂在草稿、归档与回收站文章上的标签算闲置")
	assert.Nil(t, hiddenUsage.LastPublishedAt)

	unusedUsage := bySlug["unused"]
	assert.False(t, unusedUsage.InUse(), "草稿手记与同名话题推文都不算使用")
	assert.Equal(t, int64(1), unusedUsage.TopicTweetCount)

	idle, err := repo.FindUsagePage(ctx, domaintag.UsageFilter{Usage: domaintag.UsageIdle}, domainshared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	require.Len(t, idle.Items, 2)
	assert.Equal(t, []string{"hidden", "unused"}, []string{idle.Items[0].Tag.Slug(), idle.Items[1].Tag.Slug()})

	inUse, err := repo.FindUsagePage(ctx, domaintag.UsageFilter{Usage: domaintag.UsageInUse, Keyword: "W"}, domainshared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	require.Len(t, inUse.Items, 1)
	assert.Equal(t, "web", inUse.Items[0].Tag.Slug())

	counts, err := repo.CountUsage(ctx, "")
	require.NoError(t, err)
	assert.Equal(t, domaintag.UsageCounts{All: 4, InUse: 2, Idle: 2}, counts)

	filtered, err := repo.CountUsage(ctx, "%")
	require.NoError(t, err)
	assert.Equal(t, domaintag.UsageCounts{}, filtered, "通配符按字面匹配")

	// 改名只动标签本身：保留的关联随新 slug 仍可统计，同名话题按新名重新匹配。
	_, err = repo.Save(ctx, domaintag.NewTag(goTag.ID, "Golang", "golang"))
	require.NoError(t, err)
	renamed, err := repo.FindUsagePage(ctx, domaintag.UsageFilter{Keyword: "golang"}, domainshared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	require.Len(t, renamed.Items, 1)
	assert.Equal(t, int64(3), renamed.Items[0].PostCount)
	assert.Zero(t, renamed.Items[0].TopicTweetCount)
	var hashtagCount int64
	require.NoError(t, db.Raw(`SELECT COUNT(*) FROM tweet_hashtags WHERE tag = 'go'`).Scan(&hashtagCount).Error)
	assert.Equal(t, int64(3), hashtagCount, "改名不改写历史推文话题")
}
