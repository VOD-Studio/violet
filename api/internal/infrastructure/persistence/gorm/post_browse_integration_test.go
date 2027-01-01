package gorm

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	apppost "violet-api/internal/application/post"
	appseries "violet-api/internal/application/series"
	"violet-api/internal/domain/post"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
	posthttp "violet-api/internal/interfaces/http/handler/post"
	serieshttp "violet-api/internal/interfaces/http/handler/series"
)

func TestPostRepositoryIntegration_PublicBrowse(t *testing.T) {
	db := setupIntegrationDB(t)
	seedPublicBrowsePosts(t, db, preseedAuthor(t, db))
	assertPublicPostBrowse(t, db)
	repo := NewPostRepository(db)
	ctx := context.Background()
	for _, tc := range []struct {
		name      string
		filter    post.BrowseFilter
		months    []post.ArchiveMonth
		posts2025 []string
	}{
		{name: "旧合同", months: []post.ArchiveMonth{{Year: 2025, Month: 4, Count: 2}, {Year: 2024, Month: 4, Count: 1}, {Year: 2023, Month: 4, Count: 1}}, posts2025: []string{"repost-go", "original-empty"}},
		{name: "显式全部", filter: post.BrowseFilter{Source: "all"}, months: []post.ArchiveMonth{{Year: 2025, Month: 4, Count: 2}, {Year: 2024, Month: 4, Count: 1}, {Year: 2023, Month: 4, Count: 1}}, posts2025: []string{"repost-go", "original-empty"}},
		{name: "原创标签", filter: post.BrowseFilter{Tag: "go", Source: "original"}, months: []post.ArchiveMonth{{Year: 2025, Month: 4, Count: 1}, {Year: 2024, Month: 4, Count: 1}}, posts2025: []string{"original-empty"}},
		{name: "转载标签", filter: post.BrowseFilter{Tag: "go", Source: "repost"}, months: []post.ArchiveMonth{{Year: 2025, Month: 4, Count: 1}}, posts2025: []string{"repost-go"}},
		{name: "单标签", filter: post.BrowseFilter{Tag: "web"}, months: []post.ArchiveMonth{{Year: 2025, Month: 4, Count: 1}, {Year: 2023, Month: 4, Count: 1}}, posts2025: []string{"repost-go"}},
		{name: "空交集", filter: post.BrowseFilter{Tag: "web", Source: "original"}, months: []post.ArchiveMonth{}, posts2025: []string{}},
		{name: "仅隐藏文章", filter: post.BrowseFilter{Tag: "hidden"}, months: []post.ArchiveMonth{}, posts2025: []string{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			months, err := repo.FindArchiveMonths(ctx, tc.filter)
			require.NoError(t, err)
			assert.Equal(t, tc.months, months)
			posts, err := repo.FindPublishedByYear(ctx, 2025, tc.filter)
			require.NoError(t, err)
			slugs := make([]string, 0, len(posts))
			for _, p := range posts {
				slugs = append(slugs, p.Slug())
			}
			assert.Equal(t, tc.posts2025, slugs)
		})
	}

	h := posthttp.NewHandler(apppost.NewService(repo, nil, nil, nil, nil, nil), nil, nil, nil)
	w := httptest.NewRecorder()
	h.ArchiveYears(w, httptest.NewRequest(http.MethodGet, "/posts/archive?tag=go&source=repost", nil))
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	assert.JSONEq(t, `{"data":{"years":[2025],"months":[{"year":2025,"month":4,"count":1}]}}`, w.Body.String())
	w = httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodGet, "/posts/archive/2025?tag=go&source=original", nil)
	r.SetPathValue("year", "2025")
	h.ArchiveByYear(w, r)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	var body struct {
		Data apppost.ArchiveYearDTO `json:"data"`
	}
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &body))
	assert.Equal(t, 2025, body.Data.Year)
	assert.Equal(t, 1, body.Data.Count)
	require.Len(t, body.Data.Items, 1)
	assert.Equal(t, "original-empty", body.Data.Items[0].Slug)
}

// 归档的年月按 UTC 分：数据库会话在别的时区时，年初的文章也不能被算到另一年。
func TestPostRepositoryIntegration_ArchiveUsesUTC(t *testing.T) {
	db := setupIntegrationDB(t)
	author := preseedAuthor(t, db)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	require.NoError(t, db.Exec("SET TIME ZONE 'Asia/Shanghai'").Error)

	last := time.Date(2024, time.December, 31, 23, 30, 0, 0, time.UTC)
	for slug, at := range map[string]time.Time{"last": last, "first": last.Add(time.Hour)} {
		require.NoError(t, db.Create(&model.Post{
			ID: uuid.New(), Title: slug, Slug: slug, AuthorID: author.UUID(),
			Status: "published", PublishedAt: &at,
		}).Error)
	}

	repo := NewPostRepository(db)
	months, err := repo.FindArchiveMonths(context.Background(), post.BrowseFilter{})
	require.NoError(t, err)
	assert.Equal(t, []post.ArchiveMonth{
		{Year: 2025, Month: 1, Count: 1},
		{Year: 2024, Month: 12, Count: 1},
	}, months)
	for year, slug := range map[int]string{2024: "last", 2025: "first"} {
		posts, err := repo.FindPublishedByYear(context.Background(), year, post.BrowseFilter{})
		require.NoError(t, err)
		require.Len(t, posts, 1)
		assert.Equal(t, slug, posts[0].Slug())
	}
}

func seedPublicBrowseSeries(t *testing.T, db *gorm.DB, authorID domainshared.ID, posts []model.Post) {
	t.Helper()
	created := time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)
	books := []model.Series{
		{Slug: "mixed", Status: "published"},
		{Slug: "original", Status: "published"},
		{Slug: "empty", Status: "published"},
		{Slug: "draft-book", Status: "draft"},
		{Slug: "hidden-chapters", Status: "published"},
		{Slug: "deleted-chapters", Status: "published"},
	}
	for i := range books {
		books[i].ID = uuid.MustParse(fmt.Sprintf("00000000-0000-4000-8000-%012d", 101+i))
		books[i].AuthorID = authorID.UUID()
		books[i].Title = books[i].Slug
		books[i].CreatedAt, books[i].UpdatedAt = created, created
		require.NoError(t, db.Create(&books[i]).Error)
	}
	for _, assignment := range []struct{ post, book, order int }{
		{post: 0, book: 0, order: 0},
		{post: 2, book: 0, order: 1},
		{post: 1, book: 1, order: 0},
		{post: 3, book: 3, order: 0},
		{post: 4, book: 4, order: 0},
		{post: 6, book: 4, order: 1},
		{post: 5, book: 5, order: 0},
	} {
		require.NoError(t, db.Unscoped().Model(&model.Post{}).Where("id = ?", posts[assignment.post].ID).
			Updates(map[string]any{"series_id": books[assignment.book].ID, "chapter_order": assignment.order}).Error)
	}
}

func TestSeriesRepositoryIntegration_PublicBrowse(t *testing.T) {
	db := setupIntegrationDB(t)
	authorID := preseedAuthor(t, db)
	posts := seedPublicBrowsePosts(t, db, authorID)
	seedPublicBrowseSeries(t, db, authorID, posts)
	repo := NewSeriesRepository(db)
	ctx := context.Background()
	for _, tc := range []struct {
		name   string
		filter post.BrowseFilter
		want   []string
	}{
		{name: "旧合同包含空书", want: []string{"deleted-chapters", "hidden-chapters", "empty", "original", "mixed"}},
		{name: "显式全部包含空书", filter: post.BrowseFilter{Source: "all"}, want: []string{"deleted-chapters", "hidden-chapters", "empty", "original", "mixed"}},
		{name: "最近有新章节的在前", filter: post.BrowseFilter{Sort: post.SortLatest}, want: []string{"original", "mixed", "deleted-chapters", "hidden-chapters", "empty"}},
		{name: "原创章节", filter: post.BrowseFilter{Source: "original"}, want: []string{"original", "mixed"}},
		{name: "原创和标签", filter: post.BrowseFilter{Tag: "go", Source: "original"}, want: []string{"original", "mixed"}},
		{name: "转载和标签", filter: post.BrowseFilter{Tag: "web", Source: "repost"}, want: []string{"mixed"}},
		{name: "仅标签", filter: post.BrowseFilter{Tag: "go"}, want: []string{"original", "mixed"}},
		{name: "仅隐藏章节不匹配", filter: post.BrowseFilter{Tag: "hidden"}, want: []string{}},
		{name: "两个条件必须命中同一章节", filter: post.BrowseFilter{Tag: "web", Source: "original"}, want: []string{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := make([]string, 0, len(tc.want))
			for page := 1; page <= len(tc.want)+1; page++ {
				result, err := repo.FindPublishedPage(ctx, tc.filter, domainshared.PageQuery{Page: page, Limit: 1})
				require.NoError(t, err)
				assert.Equal(t, int64(len(tc.want)), result.Total)
				if page > len(tc.want) {
					assert.Empty(t, result.Items)
					continue
				}
				require.Len(t, result.Items, 1)
				got = append(got, result.Items[0].Slug())
			}
			assert.Equal(t, tc.want, got)
		})
	}

	require.NoError(t, db.Model(&model.Post{}).Where("id = ?", posts[1].ID).
		Updates(map[string]any{"excerpt": "湖边的第一章", "content_md": strings.Repeat("湖", 401)}).Error)
	detail, err := appseries.NewService(repo, nil).GetBySlug(ctx, "original")
	require.NoError(t, err)
	require.Len(t, detail.RootChapters, 1)
	assert.Equal(t, "湖边的第一章", detail.RootChapters[0].Excerpt)
	assert.Equal(t, 2, detail.RootChapters[0].ReadingMinutes, "按字符而不是字节计")

	h := serieshttp.NewHandler(appseries.NewService(repo, nil))
	w := httptest.NewRecorder()
	h.ListPublished(w, httptest.NewRequest(http.MethodGet, "/series?tag=web&source=repost&limit=1", nil))
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	var body struct {
		Data []appseries.SeriesDTO `json:"data"`
		Meta struct {
			Pagination struct {
				Total int64 `json:"total"`
			} `json:"pagination"`
		} `json:"meta"`
	}
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &body))
	require.Len(t, body.Data, 1)
	assert.Equal(t, "mixed", body.Data[0].Slug)
	assert.Equal(t, int64(2), body.Data[0].ChapterCount, "匹配一章仍返回整书两篇公开章节")
	assert.Equal(t, int64(1), body.Meta.Pagination.Total)
}

func TestPostSeriesProjectionVisibility(t *testing.T) {
	db := setupIntegrationDB(t)
	owner := preseedAuthor(t, db)
	chapter := func(slug, status string, book model.Series, order int) domainshared.ID {
		id := seedSearchPost(t, db, owner, slug, slug, "正文", "", status)
		require.NoError(t, db.Exec("UPDATE posts SET series_id=?, chapter_order=? WHERE id=?", book.ID, order, id.UUID()).Error)
		return id
	}
	book := func(slug, status string) model.Series {
		s := model.Series{ID: uuid.New(), AuthorID: owner.UUID(), Title: slug, Slug: slug, Status: status}
		require.NoError(t, db.Create(&s).Error)
		return s
	}
	diary, guide := book("diary", "draft"), book("guide", "published")
	diaryPost := chapter("walk", post.StatusPublished, diary, 0)
	chapter("introduction", post.StatusDraft, guide, 0)
	guidePost := chapter("trails", post.StatusPublished, guide, 1)
	require.NoError(t, db.Create(&model.Comment{
		ID: uuid.New(), PostID: guidePost.UUID(), AuthorName: "reader", Body: "谢谢", Status: "approved",
	}).Error)

	ctx := t.Context()
	svc := apppost.NewService(NewPostRepository(db), nil, nil, nil, nil, nil)
	series := appseries.NewService(NewSeriesRepository(db), nil)
	published, err := svc.ListPublished(ctx, post.BrowseFilter{}, domainshared.PageQuery{})
	require.NoError(t, err)
	require.Len(t, published.Items, 2)
	admin, err := svc.ListAll(ctx, post.ListFilter{Status: post.StatusPublished}, domainshared.PageQuery{})
	require.NoError(t, err)
	require.Len(t, admin.Items, 2)
	adminSeries := make(map[string]*apppost.PostSeriesDTO)
	for _, item := range admin.Items {
		adminSeries[item.Slug] = item.Series
	}
	for _, item := range published.Items {
		assert.Nil(t, item.Series)
		if item.ID == guidePost.String() {
			assert.Equal(t, int64(1), item.CommentCount)
		}
	}
	for _, tc := range []struct {
		id   domainshared.ID
		slug string
		book model.Series
		no   int
	}{
		{diaryPost, "walk", diary, 1}, {guidePost, "trails", guide, 2},
	} {
		t.Run(tc.slug, func(t *testing.T) {
			public, err := svc.GetPublishedBySlug(ctx, tc.slug)
			require.NoError(t, err)
			assert.Nil(t, public.Series)
			public, err = svc.GetPublishedByID(ctx, tc.id.String())
			require.NoError(t, err)
			assert.Nil(t, public.Series)
			detail, err := svc.GetByID(ctx, tc.id.String())
			require.NoError(t, err)
			want := &apppost.PostSeriesDTO{ID: tc.book.ID.String(), Slug: tc.book.Slug, Title: tc.book.Title, ChapterNo: tc.no}
			assert.Equal(t, want, detail.Series)
			assert.Equal(t, want, adminSeries[tc.slug])
		})
	}
	hidden, err := series.GetChapterContextBySlug(ctx, "walk")
	require.NoError(t, err)
	assert.Nil(t, hidden)
	visible, err := series.GetChapterContextBySlug(ctx, "trails")
	require.NoError(t, err)
	require.NotNil(t, visible)
	assert.Equal(t, 1, visible.ChapterNo)
	assert.Equal(t, 1, visible.TotalChapters)
}
