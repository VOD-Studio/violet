package gorm

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	apppost "violet-api/internal/application/post"
	"violet-api/internal/domain/post"
	"violet-api/internal/domain/publication"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/eventbus"
	"violet-api/internal/middleware"
)

func TestScheduledPostsIntegrationWindowAndClaim(t *testing.T) {
	db := setupIntegrationDB(t)
	author := preseedAuthor(t, db)
	ctx := context.Background()
	repo, uow := NewPostRepository(db), NewPostPublicationUnitOfWork(db)
	now := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	from, before := now.Add(10*time.Hour), now.Add(12*time.Hour)
	hours := [...]int{11, 10, 10, 9, 12}
	var ids [len(hours)]shared.ID
	for i, hour := range hours {
		id := shared.MustParseID(fmt.Sprintf("00000000-0000-4000-8000-%012d", i+1))
		p, err := post.NewPost(id, author, "测试排期", fmt.Sprintf("plan-%d", i+1))
		require.NoError(t, err)
		require.NoError(t, p.Schedule(now.Add(time.Duration(hour)*time.Hour), now))
		require.NoError(t, repo.Save(ctx, p))
		ids[i] = id
	}

	filter := post.ListFilter{Status: post.StatusScheduled, ScheduledFrom: &from, ScheduledBefore: &before, Sort: post.SortManual}
	for i, want := range []shared.ID{ids[1], ids[2], ids[0]} {
		page, err := repo.FindPage(ctx, filter, shared.PageQuery{Page: i + 1, Limit: 1})
		require.NoError(t, err)
		require.EqualValues(t, 3, page.Total, "总数覆盖整个半开窗口，不是当前页或所有定时稿")
		require.Len(t, page.Items, 1)
		assert.Equal(t, want, page.Items[0].ID())
	}
	afterFrom, afterBefore := from.Add(time.Nanosecond), before.Add(time.Nanosecond)
	filter.ScheduledFrom, filter.ScheduledBefore = &afterFrom, &afterBefore
	page, err := repo.FindPage(ctx, filter, shared.PageQuery{})
	require.NoError(t, err)
	require.Len(t, page.Items, 2)
	assert.Equal(t, ids[0], page.Items[0].ID())
	assert.Equal(t, ids[4], page.Items[1].ID())

	stale, err := repo.FindActiveByID(ctx, ids[3])
	require.NoError(t, err)
	require.NoError(t, repo.Delete(ctx, ids[3]))
	require.Error(t, repo.Save(ctx, stale), "旧正文保存不能从回收站复活定时稿")
	require.ErrorIs(t, uow.Do(ctx, func(tx apppost.PublicationTransaction) error {
		_, err := tx.LockActivePost(ctx, ids[3])
		return err
	}), post.ErrNotFound)
	require.NoError(t, repo.Restore(ctx, ids[3]))
	restored, err := repo.FindActiveByID(ctx, ids[3])
	require.NoError(t, err)
	assert.Equal(t, post.StatusDraft, restored.Status())
	assert.Nil(t, restored.ScheduledAt())
	require.Error(t, repo.Save(ctx, stale), "恢复也不重新接受删除前的版本")

	// 两个独立数据库事务；若第二个事务等待首个锁（而非跳过），用例有界失败。
	scanAt := from.Add(time.Hour)
	require.NoError(t, uow.Do(ctx, func(first apppost.PublicationTransaction) error {
		claimed, err := first.LockDuePosts(ctx, scanAt, 1)
		require.NoError(t, err)
		require.Len(t, claimed, 1)
		assert.Equal(t, ids[1], claimed[0].ID())
		other, cancel := context.WithTimeout(ctx, 3*time.Second)
		defer cancel()
		return uow.Do(other, func(second apppost.PublicationTransaction) error {
			claimed, err := second.LockDuePosts(other, scanAt, 10)
			require.NoError(t, err)
			require.Len(t, claimed, 2, "排除已领、未来及已取消的计划")
			assert.Equal(t, ids[2], claimed[0].ID())
			assert.Equal(t, ids[0], claimed[1].ID())
			return nil
		})
	}))
}

func TestScheduledPostsIntegrationDelayedPublishSurvivesRollbackAndRestart(t *testing.T) {
	db := setupPublicationIntegrationDB(t)
	author := preseedPublicationAuthor(t, db)
	id := preseedPublicationPost(t, db, author)
	ctx := context.WithValue(context.Background(), middleware.UserIDKey, author.String())
	bus := eventbus.NewInMemory()
	publishedEvents := 0
	bus.Subscribe("post.published", func(_ context.Context, event shared.DomainEvent) error {
		publishedEvents++
		assert.Equal(t, id, event.AggregateID())
		assertPublicationEntry(t, db, publication.KindArticle, id, "article-sync", "Article sync", false)
		return nil
	})
	newService := func() *apppost.Service {
		return apppost.NewService(NewPostRepository(db), nil, nil, nil, bus, NewPostPublicationUnitOfWork(db))
	}
	service := newService()
	at := time.Now().UTC().Add(time.Hour).Truncate(time.Second)
	require.NoError(t, db.Exec("INSERT INTO tags(name,slug) VALUES ('排期', 'scheduled')").Error)
	require.NoError(t, db.Exec("INSERT INTO post_tags(post_id,tag_id) SELECT ?,id FROM tags WHERE slug = 'scheduled'", id.UUID()).Error)
	_, err := service.UpdateStatus(ctx, id.String(), post.StatusScheduled, &at)
	require.NoError(t, err)
	count, err := service.PublishDue(ctx, at.Add(-time.Microsecond), 10)
	require.NoError(t, err)
	assert.Zero(t, count)
	assertNoPublicationEntry(t, db, publication.KindArticle, id)
	// 普通编辑已锁定的文章，不能同时被到期任务领取。
	require.NoError(t, NewPostPublicationUnitOfWork(db).Do(ctx, func(editor apppost.PublicationTransaction) error {
		_, err := editor.LockActivePost(ctx, id)
		require.NoError(t, err)
		other, cancel := context.WithTimeout(ctx, 3*time.Second)
		defer cancel()
		count, err := service.PublishDue(other, at, 10)
		require.NoError(t, err)
		assert.Zero(t, count)
		return nil
	}))

	installPublicationWriteFailure(t, db, "INSERT OR UPDATE")
	count, err = service.PublishDue(ctx, at, 10)
	require.ErrorContains(t, err, "forced publication failure")
	assert.Zero(t, count)
	assert.Zero(t, publishedEvents)
	repo := NewPostRepository(db)
	queued, err := repo.FindActiveByID(ctx, id)
	require.NoError(t, err)
	assert.Equal(t, post.StatusScheduled, queued.Status())
	assert.Nil(t, queued.PublishedAt())
	assertNoPublicationEntry(t, db, publication.KindArticle, id)

	require.NoError(t, db.Exec("DROP TRIGGER publication_test_reject_write ON publication_entries").Error)
	restarted := newService()
	count, err = restarted.PublishDue(ctx, at.Add(3*time.Hour), 10)
	require.NoError(t, err)
	assert.Equal(t, 1, count)
	assert.Equal(t, 1, publishedEvents)
	published, err := repo.FindActiveByID(ctx, id)
	require.NoError(t, err)
	require.NotNil(t, published.PublishedAt())
	assert.True(t, published.PublishedAt().Equal(at))
	assert.Nil(t, published.ScheduledAt())
	assert.Equal(t, []string{"排期"}, published.Tags())
	assert.Equal(t, "body", published.ContentMD())
	assertPublicationEntry(t, db, publication.KindArticle, id, "article-sync", "Article sync", false)
	assertPublicationConsistencyClean(t, db)
	count, err = restarted.PublishDue(ctx, at.Add(4*time.Hour), 10)
	require.NoError(t, err)
	assert.Zero(t, count, "成功的发布不再认领")
	assert.Equal(t, 1, publishedEvents)
}

func TestScheduledPostsMigrationRoundTrip(t *testing.T) {
	db, migration := setupRoadmapMigrationTest(t, 167)
	author := preseedPublicationAuthor(t, db)
	id := preseedPublicationPost(t, db, author)
	require.NoError(t, migration.Steps(1))
	assert.Error(t, db.Exec("UPDATE posts SET status = 'scheduled' WHERE id = ?", id.UUID()).Error)
	assert.Error(t, db.Exec("UPDATE posts SET scheduled_at = NOW() WHERE id = ?", id.UUID()).Error)
	assert.Error(t, db.Exec("UPDATE posts SET status = 'scheduled', scheduled_at = NOW(), published_at = NOW() WHERE id = ?", id.UUID()).Error)
	require.NoError(t, db.Exec("UPDATE posts SET status = 'scheduled', scheduled_at = NOW() WHERE id = ?", id.UUID()).Error)
	require.NoError(t, migration.Steps(-1))
	assert.False(t, db.Migrator().HasColumn("posts", "scheduled_at"))
	var row struct{ Status, ContentMD string }
	require.NoError(t, db.Table("posts").Select("status, content_md").Where("id = ?", id.UUID()).Take(&row).Error)
	assert.Equal(t, post.StatusDraft, row.Status)
	assert.Equal(t, "body", row.ContentMD)
	require.NoError(t, migration.Steps(1))
	p, err := NewPostRepository(db).FindActiveByID(context.Background(), id)
	require.NoError(t, err)
	assert.Nil(t, p.ScheduledAt())
	assert.Nil(t, p.PublishedAt())
}
