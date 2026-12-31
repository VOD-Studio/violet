package post

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domain "violet-api/internal/domain/post"
	"violet-api/internal/domain/shared"
)

type fakeAdminReadRepo struct {
	fakeSearchRepo
	counts        domain.StatusCounts
	commentCounts map[string]int64
	seriesMeta    map[string]domain.PostSeriesMeta
	lengths       map[string]int
}

func (f *fakeAdminReadRepo) FindContentLengths(context.Context, []shared.ID) (map[string]int, error) {
	return f.lengths, nil
}

func (f *fakeAdminReadRepo) CountByStatus(context.Context) (domain.StatusCounts, error) {
	return f.counts, nil
}

func (f *fakeAdminReadRepo) FindCommentCountsByPostIDs(_ context.Context, _ []shared.ID) (map[string]int64, error) {
	return f.commentCounts, nil
}

func (f *fakeAdminReadRepo) FindSeriesByPostIDs(_ context.Context, _ []shared.ID) (map[string]domain.PostSeriesMeta, error) {
	return f.seriesMeta, nil
}

func TestService_ListAllValidationAndEnrichment(t *testing.T) {
	p := mustReconstructPost(t, "hello", "Hello", "body", "excerpt")
	sid := shared.NewID()
	repo := &fakeAdminReadRepo{
		fakeSearchRepo: fakeSearchRepo{posts: []*domain.Post{p}, total: 1},
		counts:         domain.StatusCounts{All: 5, Published: 3, Draft: 1, Scheduled: 1, Archived: 0, Trashed: 2},
		commentCounts:  map[string]int64{p.ID().String(): 7},
		lengths:        map[string]int{p.ID().String(): 2100},
		seriesMeta: map[string]domain.PostSeriesMeta{
			p.ID().String(): {ID: sid, Slug: "rust-book", Title: "Rust 全栈笔记", ChapterNo: 3},
		},
	}
	svc := &Service{repo: repo}

	t.Run("非法 source 返回 400", func(t *testing.T) {
		_, err := svc.ListAll(context.Background(), domain.ListFilter{Source: "unknown"}, shared.PageQuery{Page: 1, Limit: 20})
		require.Error(t, err)
	})

	t.Run("非法 sort 或 order 返回 400", func(t *testing.T) {
		_, err := svc.ListAll(context.Background(), domain.ListFilter{Sort: "title"}, shared.PageQuery{Page: 1, Limit: 20})
		require.Error(t, err)
		_, err = svc.ListAll(context.Background(), domain.ListFilter{Sort: domain.SortUpdated, Order: "sideways"}, shared.PageQuery{Page: 1, Limit: 20})
		require.Error(t, err)
	})

	t.Run("列表项自动补齐更新时间、评论数与真实系列章序", func(t *testing.T) {
		res, err := svc.ListAll(context.Background(), domain.ListFilter{Source: "original", Sort: domain.SortComments, Order: "desc"}, shared.PageQuery{Page: 1, Limit: 20})
		require.NoError(t, err)
		require.Len(t, res.Items, 1)
		assert.Equal(t, int64(7), res.Items[0].CommentCount)
		assert.Equal(t, 6, res.Items[0].ReadingMinutes)
		assert.NotEmpty(t, res.Items[0].UpdatedAt)
		require.NotNil(t, res.Items[0].Series)
		assert.Equal(t, "Rust 全栈笔记", res.Items[0].Series.Title)
		assert.Equal(t, 3, res.Items[0].Series.ChapterNo)
	})

	t.Run("CountByStatus 透传状态聚合计数", func(t *testing.T) {
		counts, err := svc.CountByStatus(context.Background())
		require.NoError(t, err)
		assert.Equal(t, int64(5), counts.All)
		assert.Equal(t, int64(2), counts.Trashed)
	})

	t.Run("Create 拒绝非法 canonical_url", func(t *testing.T) {
		bad := "ftp://invalid.example.com/post"
		_, err := svc.Create(context.Background(), CreateInput{
			AuthorID: shared.NewID().String(), Title: "t", Slug: "s", CanonicalURL: &bad,
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "http(s) URL")
	})
}
