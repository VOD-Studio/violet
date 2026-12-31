package gorm

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	apppost "violet-api/internal/application/post"
	"violet-api/internal/domain/post"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func TestPostRepository_FindPageOmitsLargeContent(t *testing.T) {
	db := setupPostTestDB(t)
	require.NoError(t, db.Create(&model.Tag{Name: "go", Slug: "go"}).Error)

	repo := NewPostRepository(db)
	ctx := context.Background()
	authorID := domainshared.NewID()

	p, err := post.NewPost(domainshared.NewID(), authorID, "列表裁剪验证", "projection-test")
	require.NoError(t, err)
	const bodyMD = "这是一段包含 hidden-body-token 的长 Markdown 正文"
	const bodyHTML = "<p>这是一段包含 hidden-body-token 的长 HTML 正文</p>"
	require.NoError(t, p.UpdateContent("列表裁剪验证", bodyMD, bodyHTML, "文章摘要", "/uploads/lake.jpg"))
	p.SetTags([]string{"go"})
	p.Publish()
	require.NoError(t, repo.Save(ctx, p))

	t.Run("默认列表分页跳过 content_md 与 content_html 且保留标签与正文筛选", func(t *testing.T) {
		page, err := repo.FindPage(ctx, post.ListFilter{
			Status:  post.StatusPublished,
			Keyword: "hidden-body-token",
			Sort:    post.SortPublished,
		}, domainshared.PageQuery{Page: 1, Limit: 20})
		require.NoError(t, err)
		require.Equal(t, int64(1), page.Total)
		require.Len(t, page.Items, 1)

		item := page.Items[0]
		assert.Equal(t, "projection-test", item.Slug())
		assert.Equal(t, "文章摘要", item.Excerpt())
		assert.Equal(t, []string{"go"}, item.Tags())
		assert.Empty(t, item.ContentMD())
		assert.Empty(t, item.ContentHTML())
	})

	t.Run("检索场景 IncludeContent=true 仅加载 content_md 并跳过 content_html", func(t *testing.T) {
		page, err := repo.FindPage(ctx, post.ListFilter{
			Status:         post.StatusPublished,
			Keyword:        "hidden-body-token",
			Sort:           post.SortUpdated,
			IncludeContent: true,
		}, domainshared.PageQuery{Page: 1, Limit: 20})
		require.NoError(t, err)
		require.Len(t, page.Items, 1)

		item := page.Items[0]
		assert.Equal(t, bodyMD, item.ContentMD())
		assert.Empty(t, item.ContentHTML())

		// 端到端验证 SearchPublished 能从 content_md 生成命中片段
		svc := apppost.NewService(repo, nil, nil, nil, nil, nil)
		searched, err := svc.SearchPublished(ctx, "hidden-body-token", domainshared.PageQuery{Page: 1, Limit: 20})
		require.NoError(t, err)
		require.Len(t, searched.Posts, 1)
		assert.Contains(t, searched.Posts[0].Snippet, "hidden-body-token")
		assert.Equal(t, "/uploads/lake.jpg", searched.Posts[0].CoverImage)
		assert.NotEmpty(t, searched.Posts[0].PublishedAt)
	})
}

func TestPostRepository_VersionListsOmitLargeContent(t *testing.T) {
	db := setupPostTestDB(t)
	// model.PostVersion 含 PostgreSQL 专有 default:gen_random_uuid()，SQLite 夹具手工建表。
	require.NoError(t, db.Exec(`
		CREATE TABLE post_versions (
			id TEXT PRIMARY KEY,
			post_id TEXT NOT NULL,
			title TEXT NOT NULL,
			content_md TEXT,
			content_html TEXT,
			excerpt TEXT,
			cover_image TEXT,
			tags TEXT,
			editor_id TEXT NOT NULL,
			summary TEXT,
			created_at DATETIME NOT NULL
		)
	`).Error)

	repo := NewPostRepository(db)
	ctx := context.Background()
	postID := domainshared.NewID()
	editorID := domainshared.NewID()
	base := time.Now().UTC().Truncate(time.Second)

	v1 := post.ReconstructPostVersion(
		domainshared.NewID(), postID, "标题 v1",
		"完整 Markdown v1", "<p>完整 HTML v1</p>",
		"摘要 v1", "", []string{"go"}, editorID, "首次修订", base.Add(-time.Hour),
	)
	v2 := post.ReconstructPostVersion(
		domainshared.NewID(), postID, "标题 v2",
		"完整 Markdown v2", "<p>完整 HTML v2</p>",
		"摘要 v2", "", []string{"go", "perf"}, editorID, "二次修订", base.Add(time.Hour),
	)
	require.NoError(t, repo.SaveVersion(ctx, v1))
	require.NoError(t, repo.SaveVersion(ctx, v2))

	all, err := repo.FindVersionsByPostID(ctx, postID)
	require.NoError(t, err)
	require.Len(t, all, 2)
	assert.Equal(t, v2.ID(), all[0].ID())
	assert.Equal(t, "二次修订", all[0].Summary())
	assert.Equal(t, []string{"go", "perf"}, all[0].Tags())
	assert.Empty(t, all[0].ContentMD())
	assert.Empty(t, all[0].ContentHTML())

	after, err := repo.FindVersionsAfter(ctx, postID, base)
	require.NoError(t, err)
	require.Len(t, after, 1)
	assert.Equal(t, v2.ID(), after[0].ID())
	assert.Empty(t, after[0].ContentMD())
	assert.Empty(t, after[0].ContentHTML())

	// 单版本详情仍完整加载正文
	detail, err := repo.GetVersionByID(ctx, v2.ID())
	require.NoError(t, err)
	assert.Equal(t, "完整 Markdown v2", detail.ContentMD())
	assert.Equal(t, "<p>完整 HTML v2</p>", detail.ContentHTML())
}

type sqlRecorderLogger struct {
	logger.Interface
	queries []string
}

func (l *sqlRecorderLogger) Trace(_ context.Context, _ time.Time, fc func() (string, int64), _ error) {
	sql, _ := fc()
	l.queries = append(l.queries, sql)
}

func TestPostRepository_FindPublishedByYearSQLOmitsLargeContent(t *testing.T) {
	db := setupPostTestDB(t)
	rec := &sqlRecorderLogger{Interface: logger.Default.LogMode(logger.Silent)}
	dryDB := db.Session(&gorm.Session{DryRun: true, Logger: rec})
	repo := NewPostRepository(dryDB)

	_, err := repo.FindPublishedByYear(context.Background(), 2026, post.BrowseFilter{})
	require.NoError(t, err)
	require.NotEmpty(t, rec.queries)

	selectSQL := strings.ToLower(rec.queries[0])
	assert.Contains(t, selectSQL, "select ")
	assert.NotContains(t, selectSQL, "content_md")
	assert.NotContains(t, selectSQL, "content_html")
}
