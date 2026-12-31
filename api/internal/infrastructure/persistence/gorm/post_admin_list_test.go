package gorm

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"violet-api/internal/domain/post"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func setupAdminListTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db := setupPostTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Series{}, &model.SeriesSection{}, &model.Comment{}))
	return db
}

func TestPostRepository_AdminCountsAndProjections(t *testing.T) {
	db := setupAdminListTestDB(t)
	repo := NewPostRepository(db)
	ctx := context.Background()
	authorID := domainshared.NewID()
	now := time.Now().UTC().Truncate(time.Second)

	// 创建系列（含 1 个卷）
	seriesID := uuid.New()
	sectionID := uuid.New()
	require.NoError(t, db.Create(&model.Series{
		ID: seriesID, AuthorID: authorID.UUID(), Title: "Rust 全栈笔记", Slug: "rust-fullstack", Status: "published",
	}).Error)
	require.NoError(t, db.Create(&model.SeriesSection{
		ID: sectionID, SeriesID: seriesID, Title: "第二卷", SortOrder: 0,
	}).Error)

	repostURL := "https://example.com/origin"
	scheduledAt := now.Add(24 * time.Hour)
	publishedAt := now.Add(-2 * time.Hour)

	pRoot, err := post.NewPost(domainshared.NewID(), authorID, "第一章 根章节", "chapter-1")
	require.NoError(t, err)
	pRoot.Publish()
	require.NoError(t, repo.Save(ctx, pRoot))
	require.NoError(t, db.Model(&model.Post{}).Where("id = ?", pRoot.ID().UUID()).Updates(map[string]any{
		"series_id":     seriesID,
		"chapter_order": 0,
		"view_count":    120,
		"published_at":  publishedAt,
		"updated_at":    now.Add(-3 * time.Hour),
	}).Error)

	pSec, err := post.NewPost(domainshared.NewID(), authorID, "第二章 卷内章节", "chapter-2")
	require.NoError(t, err)
	pSec.SetCanonicalURL(&repostURL)
	pSec.SetAllowComments(false)
	pSec.SetAllowAnnotations(false)
	require.NoError(t, repo.Save(ctx, pSec))
	require.NoError(t, db.Model(&model.Post{}).Where("id = ?", pSec.ID().UUID()).Updates(map[string]any{
		"series_id":         seriesID,
		"series_section_id": sectionID,
		"chapter_order":     0,
		"view_count":        500,
		"updated_at":        now.Add(-1 * time.Hour),
	}).Error)

	pSched, err := post.NewPost(domainshared.NewID(), authorID, "定时稿", "scheduled-post")
	require.NoError(t, err)
	require.NoError(t, pSched.Schedule(scheduledAt, now))
	require.NoError(t, repo.Save(ctx, pSched))

	pArchived, err := post.NewPost(domainshared.NewID(), authorID, "归档稿", "archived-post")
	require.NoError(t, err)
	pArchived.Archive()
	require.NoError(t, repo.Save(ctx, pArchived))

	pTrashed, err := post.NewPost(domainshared.NewID(), authorID, "回收站稿", "trashed-post")
	require.NoError(t, err)
	require.NoError(t, repo.Save(ctx, pTrashed))
	require.NoError(t, repo.Delete(ctx, pTrashed.ID()))

	// 评论：pRoot 2 条 approved + 1 条 pending + 1 条 spam；pSec 1 条 approved
	for _, st := range []string{"approved", "approved", "pending", "spam", "deleted"} {
		require.NoError(t, db.Create(&model.Comment{
			ID: uuid.New(), PostID: pRoot.ID().UUID(), AuthorName: "reader", Body: "hi", Status: st,
		}).Error)
	}
	require.NoError(t, db.Create(&model.Comment{
		ID: uuid.New(), PostID: pSec.ID().UUID(), AuthorName: "reader", Body: "hi", Status: "approved",
	}).Error)

	t.Run("互动开关 false 在创建时持久保留", func(t *testing.T) {
		reloaded, err := repo.FindByID(ctx, pSec.ID())
		require.NoError(t, err)
		assert.False(t, reloaded.AllowComments())
		assert.False(t, reloaded.AllowAnnotations())

		reloadedRoot, err := repo.FindByID(ctx, pRoot.ID())
		require.NoError(t, err)
		assert.True(t, reloadedRoot.AllowComments())
		assert.True(t, reloadedRoot.AllowAnnotations())
	})

	t.Run("CountByStatus 汇总各状态并分离回收站", func(t *testing.T) {
		counts, err := repo.CountByStatus(ctx)
		require.NoError(t, err)
		assert.Equal(t, int64(4), counts.All)
		assert.Equal(t, int64(1), counts.Published)
		assert.Equal(t, int64(1), counts.Draft)
		assert.Equal(t, int64(1), counts.Scheduled)
		assert.Equal(t, int64(1), counts.Archived)
		assert.Equal(t, int64(1), counts.Trashed)
	})

	t.Run("FindContentLengths 按字符计数", func(t *testing.T) {
		require.NoError(t, db.Model(&model.Post{}).Where("id = ?", pRoot.ID().UUID()).Update("content_md", "湖面 lake").Error)
		lengths, err := repo.FindContentLengths(ctx, []domainshared.ID{pRoot.ID(), domainshared.NewID()})
		require.NoError(t, err)
		assert.Equal(t, map[string]int{pRoot.ID().String(): 7}, lengths)
	})

	t.Run("FindCommentCountsByPostIDs 仅统计已通过评论", func(t *testing.T) {
		counts, err := repo.FindCommentCountsByPostIDs(ctx, []domainshared.ID{pRoot.ID(), pSec.ID(), pSched.ID()})
		require.NoError(t, err)
		assert.Equal(t, int64(2), counts[pRoot.ID().String()])
		assert.Equal(t, int64(1), counts[pSec.ID().String()])
		assert.Equal(t, int64(0), counts[pSched.ID().String()])
	})

	t.Run("FindSeriesByPostIDs 按全书目录连续编号", func(t *testing.T) {
		metas, err := repo.FindSeriesByPostIDs(ctx, []domainshared.ID{pRoot.ID(), pSec.ID(), pSched.ID()})
		require.NoError(t, err)
		assert.Equal(t, "Rust 全栈笔记", metas[pRoot.ID().String()].Title)
		assert.Equal(t, 1, metas[pRoot.ID().String()].ChapterNo)
		assert.Equal(t, "Rust 全栈笔记", metas[pSec.ID().String()].Title)
		assert.Equal(t, 2, metas[pSec.ID().String()].ChapterNo)
		_, hasSched := metas[pSched.ID().String()]
		assert.False(t, hasSched)
	})

	t.Run("按系列、来源过滤与按评论/浏览排序", func(t *testing.T) {
		sid := domainshared.IDFromUUID(seriesID)
		bySeries, err := repo.FindPage(ctx, post.ListFilter{SeriesID: &sid, Sort: post.SortViews, Order: "desc"}, domainshared.PageQuery{Page: 1, Limit: 20})
		require.NoError(t, err)
		require.Len(t, bySeries.Items, 2)
		assert.Equal(t, pSec.ID(), bySeries.Items[0].ID())
		assert.Equal(t, pRoot.ID(), bySeries.Items[1].ID())

		byComments, err := repo.FindPage(ctx, post.ListFilter{SeriesID: &sid, Sort: post.SortComments, Order: "desc"}, domainshared.PageQuery{Page: 1, Limit: 20})
		require.NoError(t, err)
		require.Len(t, byComments.Items, 2)
		assert.Equal(t, pRoot.ID(), byComments.Items[0].ID())
		assert.Equal(t, pSec.ID(), byComments.Items[1].ID())

		withoutSeries, err := repo.FindPage(ctx, post.ListFilter{WithoutSeries: true}, domainshared.PageQuery{Page: 1, Limit: 20})
		require.NoError(t, err)
		assert.Equal(t, int64(2), withoutSeries.Total)

		repostOnly, err := repo.FindPage(ctx, post.ListFilter{Source: "repost"}, domainshared.PageQuery{Page: 1, Limit: 20})
		require.NoError(t, err)
		require.Len(t, repostOnly.Items, 1)
		assert.Equal(t, pSec.ID(), repostOnly.Items[0].ID())
	})
}
