package gorm

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	domainshared "violet-api/internal/domain/shared"
)

func TestSubscriptionImportStatsCountsByPostStatus(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := t.Context()
	owner := preseedAuthor(t, db)
	subA, subB := uuid.New(), uuid.New()
	t.Cleanup(func() {
		_ = db.Exec("DELETE FROM subscriptions WHERE id IN ?", []uuid.UUID{subA, subB}).Error
		_ = db.Exec("DELETE FROM posts WHERE author_id = ?", owner.UUID()).Error
		_ = db.Exec("DELETE FROM users WHERE id = ?", owner.UUID()).Error
	})
	require.NoError(t, db.Exec(`INSERT INTO subscriptions (id,user_id,feed_url) VALUES (?,?,?),(?,?,?)`,
		subA, owner.UUID(), "https://a.example/feed", subB, owner.UUID(), "https://b.example/feed").Error)
	require.NoError(t, db.Exec(`INSERT INTO posts (title,slug,status,author_id,content_md,content_html,created_at,deleted_at)
		SELECT title, title, status, ?, '', '',
			CASE title WHEN 'stats-old-draft' THEN CURRENT_TIMESTAMP - interval '2 day' ELSE CURRENT_TIMESTAMP END,
			CASE WHEN title = 'stats-trashed' THEN CURRENT_TIMESTAMP END
		FROM (VALUES ('stats-old-draft','draft'),('stats-new-draft','draft'),('stats-live','published'),('stats-trashed','draft')) AS p(title,status)`,
		owner.UUID()).Error)
	// stats-new-draft 的条目三天前就登记了，重试后今天才导入成文章；最新草稿应按导入时间认它。
	require.NoError(t, db.Exec(`INSERT INTO subscription_entries (subscription_id,guid,title,post_id,status,created_at)
		SELECT ?, p.slug, p.title, p.id, 'imported',
			CASE p.slug WHEN 'stats-old-draft' THEN CURRENT_TIMESTAMP - interval '2 day'
				WHEN 'stats-new-draft' THEN CURRENT_TIMESTAMP - interval '3 day' ELSE CURRENT_TIMESTAMP END
		FROM posts p WHERE p.author_id = ?`, subA, owner.UUID()).Error)
	require.NoError(t, db.Exec(`INSERT INTO subscription_entries (subscription_id,guid,title,status) VALUES (?, 'not-imported', '还没导入', 'pending')`, subB).Error)

	stats, err := NewSubscriptionImportStats(db).ImportStats(ctx, []domainshared.ID{domainshared.IDFromUUID(subA), domainshared.IDFromUUID(subB)})
	require.NoError(t, err)
	a := stats[domainshared.IDFromUUID(subA)]
	require.Equal(t, 2, a.Drafts, "已删除的草稿不计")
	require.Equal(t, 1, a.Published)
	require.Equal(t, "stats-new-draft", a.LatestDraftTitle, "按文章导入时间取最新，而不是条目登记时间")
	require.NotEmpty(t, a.LatestDraftID)
	b := stats[domainshared.IDFromUUID(subB)]
	require.Zero(t, b.Drafts, "Feed 条目没有导入成文章就不算新内容")
	require.Empty(t, b.LatestDraftID)
}
