package note

import (
	"context"
	"sort"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainnote "violet-api/internal/domain/note"
	domainpublication "violet-api/internal/domain/publication"
	"violet-api/internal/domain/shared"
)

// fakeNoteRepo 记录调用参数并按内存数据应答，覆盖 service 用例所需行为。
type fakeNoteRepo struct {
	notes map[shared.ID]*domainnote.Note

	lastBrowseFilter domainnote.BrowseFilter
	lastBrowseLimit  int
}

func newFakeRepo() *fakeNoteRepo {
	return &fakeNoteRepo{notes: map[shared.ID]*domainnote.Note{}}
}

func (f *fakeNoteRepo) Create(_ context.Context, n *domainnote.Note) error {
	f.notes[n.ID()] = n
	return nil
}

func (f *fakeNoteRepo) FindByID(_ context.Context, id shared.ID) (*domainnote.Note, error) {
	n, ok := f.notes[id]
	if !ok {
		return nil, domainnote.ErrNotFound
	}
	return n, nil
}

func (f *fakeNoteRepo) Save(_ context.Context, n *domainnote.Note) error {
	f.notes[n.ID()] = n
	return nil
}

func (f *fakeNoteRepo) Delete(_ context.Context, id shared.ID) error {
	delete(f.notes, id)
	return nil
}

type fakePublicationWriter struct{}

func (fakePublicationWriter) Upsert(context.Context, domainpublication.Entry) error { return nil }
func (fakePublicationWriter) Delete(context.Context, domainpublication.Kind, shared.ID) error {
	return nil
}

type fakePublicationTransaction struct{ repo domainnote.Repository }

func (t fakePublicationTransaction) Notes() domainnote.Repository { return t.repo }
func (fakePublicationTransaction) Publications() domainpublication.Writer {
	return fakePublicationWriter{}
}

type fakePublicationUnitOfWork struct{ repo domainnote.Repository }

func (u fakePublicationUnitOfWork) Do(ctx context.Context, fn func(PublicationTransaction) error) error {
	return fn(fakePublicationTransaction(u))
}

func (f *fakeNoteRepo) CountByType(_ context.Context, filter domainnote.ListFilter) (domainnote.TypeCounts, error) {
	var counts domainnote.TypeCounts
	for _, n := range f.notes {
		if filter.Status != "" && n.Status() != filter.Status {
			continue
		}
		counts.All++
		switch n.Journal().Type {
		case domainnote.TypeUnclassified:
			counts.Unclassified++
		case domainnote.TypePitfall:
			counts.Pitfall++
		case domainnote.TypeIdea:
			counts.Idea++
		case domainnote.TypeExcerpt:
			counts.Excerpt++
		}
	}
	return counts, nil
}

func (f *fakeNoteRepo) FindPage(_ context.Context, filter domainnote.ListFilter, q shared.PageQuery) (shared.PageResult[*domainnote.Note], error) {
	items := make([]*domainnote.Note, 0)
	for _, n := range f.notes {
		if filter.Status != "" && n.Status() != filter.Status {
			continue
		}
		if filter.Type != "" && n.Journal().Type != filter.Type {
			continue
		}
		items = append(items, n)
	}
	sort.Slice(items, func(i, j int) bool {
		a, b := items[i], items[j]
		if !a.CreatedAt().Equal(b.CreatedAt()) {
			return a.CreatedAt().After(b.CreatedAt())
		}
		return a.ID().String() > b.ID().String()
	})
	total := int64(len(items))
	start := q.Offset()
	if start >= len(items) {
		return shared.NewPageResult(q, []*domainnote.Note{}, total), nil
	}
	end := start + q.Limit
	if end > len(items) {
		end = len(items)
	}
	return shared.NewPageResult(q, items[start:end], total), nil
}

func (f *fakeNoteRepo) FindPublishedPage(_ context.Context, cursor *domainnote.PublishedCursor, filter domainnote.BrowseFilter, limit int) ([]domainnote.PublishedNote, error) {
	f.lastBrowseFilter = filter
	f.lastBrowseLimit = limit
	rows := make([]domainnote.PublishedNote, 0)
	for _, n := range f.notes {
		if !n.IsPublished() || n.PublishedAt() == nil {
			continue
		}
		if filter.TagSlug != "" && !hasTagSlug(n.Tags(), filter.TagSlug) {
			continue
		}
		rows = append(rows, domainnote.PublishedNote{
			ID: n.ID(), Title: n.Title(), ContentHTML: n.ContentHTML(),
			Tags: n.Tags(), PublishedAt: *n.PublishedAt(),
		})
	}
	sort.Slice(rows, func(i, j int) bool {
		if !rows[i].PublishedAt.Equal(rows[j].PublishedAt) {
			return rows[i].PublishedAt.After(rows[j].PublishedAt)
		}
		return rows[i].ID.String() > rows[j].ID.String()
	})
	if cursor != nil {
		filtered := make([]domainnote.PublishedNote, 0, len(rows))
		for _, r := range rows {
			if r.PublishedAt.Before(cursor.PublishedAt) ||
				(r.PublishedAt.Equal(cursor.PublishedAt) && r.ID.String() < cursor.ID.String()) {
				filtered = append(filtered, r)
			}
		}
		rows = filtered
	}
	if limit >= 0 && len(rows) > limit {
		rows = rows[:limit]
	}
	return rows, nil
}

func (f *fakeNoteRepo) FindPublishedByID(_ context.Context, id shared.ID) (domainnote.PublishedNote, error) {
	n, ok := f.notes[id]
	if !ok || !n.IsPublished() || n.PublishedAt() == nil {
		return domainnote.PublishedNote{}, domainnote.ErrNotFound
	}
	return domainnote.PublishedNote{
		ID: n.ID(), Title: n.Title(), ContentHTML: n.ContentHTML(),
		Tags: n.Tags(), PublishedAt: *n.PublishedAt(), UpdatedAt: n.UpdatedAt(), Type: n.Journal().Type,
	}, nil
}

func (f *fakeNoteRepo) FindPublishedByNotebook(_ context.Context, notebookID shared.ID) ([]domainnote.PublishedNote, error) {
	out := make([]domainnote.PublishedNote, 0)
	for _, n := range f.notes {
		if !n.IsPublished() || n.PublishedAt() == nil || n.Journal().NotebookID == nil || !n.Journal().NotebookID.Equal(notebookID) {
			continue
		}
		out = append(out, domainnote.PublishedNote{
			ID: n.ID(), Title: n.Title(), ContentHTML: n.ContentHTML(),
			Tags: n.Tags(), PublishedAt: *n.PublishedAt(), UpdatedAt: n.UpdatedAt(),
			Type: n.Journal().Type, NotebookOrder: n.Journal().NotebookOrder,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].NotebookOrder != out[j].NotebookOrder {
			return out[i].NotebookOrder < out[j].NotebookOrder
		}
		return out[i].PublishedAt.Before(out[j].PublishedAt)
	})
	return out, nil
}

func (f *fakeNoteRepo) SidebarSummary(_ context.Context) (domainnote.SidebarSummary, error) {
	var summary domainnote.SidebarSummary
	for _, n := range f.notes {
		if !n.IsPublished() {
			continue
		}
		summary.Total++
		switch {
		case n.Journal().Type == domainnote.TypeTopic:
			summary.Topic++
		case n.Journal().Type == domainnote.TypePitfall:
			summary.Pitfall++
		default:
			summary.Quick++
		}
	}
	return summary, nil
}

// hasTagSlug fake 简化：标签名与 slug 视为同名匹配。
func hasTagSlug(tags []string, slug string) bool {
	for _, t := range tags {
		if t == slug {
			return true
		}
	}
	return false
}

func newService(t *testing.T) (*Service, *fakeNoteRepo) {
	t.Helper()
	repo := newFakeRepo()
	return NewService(repo, fakePublicationUnitOfWork{repo: repo}), repo
}

func seedAuthor(t *testing.T) string {
	t.Helper()
	return shared.NewID().String()
}

func TestCreate_GeneratesHTMLAndDraft(t *testing.T) {
	svc, _ := newService(t)
	dto, err := svc.Create(context.Background(), CreateInput{
		UserID: seedAuthor(t), Title: "标题", ContentMD: "# 现象\n\n正文", Tags: []string{"redis", "redis", " "},
	})
	require.NoError(t, err)
	assert.Equal(t, domainnote.StatusDraft, dto.Status)
	assert.Contains(t, dto.ContentHTML, "<h1", "content_html 应由 markdown 管线生成")
	assert.Equal(t, []string{"redis"}, dto.Tags)
	assert.Nil(t, dto.PublishedAt)
}

func TestCreate_BlankContentRejected(t *testing.T) {
	svc, _ := newService(t)
	_, err := svc.Create(context.Background(), CreateInput{UserID: seedAuthor(t), ContentMD: "  "})
	require.Error(t, err)
}

func TestUpdate_EditsContentKeepsPublishedAt(t *testing.T) {
	svc, repo := newService(t)
	created, err := svc.Create(context.Background(), CreateInput{UserID: seedAuthor(t), ContentMD: "旧正文"})
	require.NoError(t, err)
	_, err = svc.Publish(context.Background(), created.ID)
	require.NoError(t, err)
	first, err := svc.Get(context.Background(), created.ID)
	require.NoError(t, err)
	require.NotNil(t, first.PublishedAt)

	updated, err := svc.Update(context.Background(), UpdateInput{NoteID: created.ID, ContentMD: "新正文"})
	require.NoError(t, err)
	assert.Equal(t, "新正文", updated.ContentMD)
	assert.Contains(t, updated.ContentHTML, "新正文")
	assert.Equal(t, domainnote.StatusPublished, updated.Status, "编辑不改变状态")
	require.NotNil(t, updated.PublishedAt)
	assert.Equal(t, *first.PublishedAt, *updated.PublishedAt, "编辑不刷新发布时间")

	got, err := repo.FindByID(context.Background(), mustID(t, created.ID))
	require.NoError(t, err)
	assert.Equal(t, "新正文", got.ContentMD(), "保存应写回仓储")
}

func TestUpdate_NotFound(t *testing.T) {
	svc, _ := newService(t)
	_, err := svc.Update(context.Background(), UpdateInput{NoteID: shared.NewID().String(), ContentMD: "x"})
	require.ErrorIs(t, err, domainnote.ErrNotFound)
}

func TestGetPublished_DraftHidden(t *testing.T) {
	svc, _ := newService(t)
	created, err := svc.Create(context.Background(), CreateInput{UserID: seedAuthor(t), ContentMD: "草稿"})
	require.NoError(t, err)
	_, err = svc.GetPublished(context.Background(), created.ID)
	require.ErrorIs(t, err, domainnote.ErrNotFound, "草稿在公开侧按不存在处理")
}

func TestBrowsePublished_CursorFlow(t *testing.T) {
	svc, _ := newService(t)
	author := seedAuthor(t)
	base := time.Now().UTC()
	ids := make([]string, 0, 3)
	for i := 0; i < 3; i++ {
		dto, err := svc.Create(context.Background(), CreateInput{UserID: author, ContentMD: "正文"})
		require.NoError(t, err)
		n, err := svc.repo.FindByID(context.Background(), mustID(t, dto.ID))
		require.NoError(t, err)
		n.Publish(base.Add(time.Duration(i) * time.Minute))
		require.NoError(t, svc.repo.Save(context.Background(), n))
		ids = append(ids, dto.ID)
	}

	page1, next, err := svc.BrowsePublished(context.Background(), BrowseQuery{Limit: 2})
	require.NoError(t, err)
	require.Len(t, page1, 2)
	assert.NotEmpty(t, next, "还有第三条，应返回游标")
	assert.Equal(t, ids[2], page1[0].ID, "published_at 倒序")

	page2, next2, err := svc.BrowsePublished(context.Background(), BrowseQuery{Cursor: next, Limit: 2})
	require.NoError(t, err)
	require.Len(t, page2, 1)
	assert.Empty(t, next2)
	assert.Equal(t, ids[0], page2[0].ID)
}

func TestBrowsePublished_InvalidCursor(t *testing.T) {
	svc, _ := newService(t)
	_, _, err := svc.BrowsePublished(context.Background(), BrowseQuery{Cursor: "!!!not-base64!!!", Limit: 10})
	require.Error(t, err)
}

func TestBrowsePublished_PassesTagFilter(t *testing.T) {
	svc, repo := newService(t)
	_, err := svc.Create(context.Background(), CreateInput{UserID: seedAuthor(t), ContentMD: "x", Tags: []string{"redis"}})
	require.NoError(t, err)
	_, _, err = svc.BrowsePublished(context.Background(), BrowseQuery{Limit: 10, TagSlug: "redis"})
	require.NoError(t, err)
	assert.Equal(t, "redis", repo.lastBrowseFilter.TagSlug, "标签筛选应透传仓储")
	assert.Equal(t, 11, repo.lastBrowseLimit, "limit+1 探测 hasMore")
}

func TestDelete(t *testing.T) {
	svc, repo := newService(t)
	created, err := svc.Create(context.Background(), CreateInput{UserID: seedAuthor(t), ContentMD: "x"})
	require.NoError(t, err)
	require.NoError(t, svc.Delete(context.Background(), created.ID))
	_, err = repo.FindByID(context.Background(), mustID(t, created.ID))
	require.ErrorIs(t, err, domainnote.ErrNotFound)
}

func TestList_StatusFilter(t *testing.T) {
	svc, _ := newService(t)
	author := seedAuthor(t)
	draft, err := svc.Create(context.Background(), CreateInput{UserID: author, ContentMD: "d"})
	require.NoError(t, err)
	pub, err := svc.Create(context.Background(), CreateInput{UserID: author, ContentMD: "p"})
	require.NoError(t, err)
	_, err = svc.Publish(context.Background(), pub.ID)
	require.NoError(t, err)

	drafts, total, err := svc.List(context.Background(), ListQuery{Status: domainnote.StatusDraft, Page: 1, Limit: 20})
	require.NoError(t, err)
	assert.EqualValues(t, 1, total)
	require.Len(t, drafts, 1)
	assert.Equal(t, draft.ID, drafts[0].ID)

	all, totalAll, err := svc.List(context.Background(), ListQuery{})
	require.NoError(t, err)
	assert.EqualValues(t, 2, totalAll)
	assert.Len(t, all, 2)
}

func TestList_TypeFilterExcerptAndCounts(t *testing.T) {
	svc, _ := newService(t)
	author := seedAuthor(t)
	pitfall, err := svc.Create(context.Background(), CreateInput{
		UserID:    author,
		ContentMD: "## 现象\n\n```go\nfmt.Println()\n```\n\n**连接池** 在 [高峰](https://x.test) 被打满",
		Journal:   &JournalDTO{Type: domainnote.TypePitfall, Pitfall: &PitfallDTO{Resolved: true}},
	})
	require.NoError(t, err)
	_, err = svc.Create(context.Background(), CreateInput{UserID: author, ContentMD: "随手一记"})
	require.NoError(t, err)

	items, total, err := svc.List(context.Background(), ListQuery{Type: "pitfall"})
	require.NoError(t, err)
	assert.EqualValues(t, 1, total)
	require.Len(t, items, 1)
	assert.Equal(t, pitfall.ID, items[0].ID)
	assert.Equal(t, "现象 连接池 在 高峰 被打满", items[0].Excerpt, "去掉标题、代码块、加粗与链接标记")
	assert.Equal(t, domainnote.TypePitfall, items[0].Journal.Type)
	require.NotNil(t, items[0].Journal.Pitfall)
	assert.True(t, items[0].Journal.Pitfall.Resolved)

	_, _, err = svc.List(context.Background(), ListQuery{Type: "progress"})
	require.Error(t, err, "仓库进展不是手写类型")

	counts, err := svc.CountByType(context.Background(), ListQuery{Type: "pitfall"})
	require.NoError(t, err)
	assert.Equal(t, domainnote.TypeCounts{All: 2, Unclassified: 1, Pitfall: 1}, counts, "计数不受类型筛选影响")
}

func TestSummaryExcerpt_TruncatesByRune(t *testing.T) {
	assert.Equal(t, "一二三…", summaryExcerpt("一二三四五", 3))
	assert.Equal(t, "一二三", summaryExcerpt("> 一二三", 3))
	assert.Empty(t, summaryExcerpt("![图](a.png)", 10))
}

func TestPublicDTO_CountsH2H3SectionsAndSidebar(t *testing.T) {
	svc, _ := newService(t)
	author := seedAuthor(t)

	topic, err := svc.Create(context.Background(), CreateInput{
		UserID:    author,
		Title:     "主题笔记",
		ContentMD: "## 第一节\n\n内容\n\n### 小节\n\n## 第二节\n\n收尾",
		Journal:   &JournalDTO{Type: domainnote.TypeTopic},
	})
	require.NoError(t, err)
	_, err = svc.Publish(context.Background(), topic.ID)
	require.NoError(t, err)

	pub, err := svc.GetPublished(context.Background(), topic.ID)
	require.NoError(t, err)
	assert.Equal(t, 3, pub.SectionCount)
	assert.Equal(t, domainnote.TypeTopic, pub.Type)

	sidebar, err := svc.GetSidebar(context.Background())
	require.NoError(t, err)
	assert.EqualValues(t, 1, sidebar.Counts.All)
	assert.EqualValues(t, 1, sidebar.Counts.Topic)
}

func mustID(t *testing.T, s string) shared.ID {
	t.Helper()
	id, err := shared.ParseID(s)
	require.NoError(t, err)
	return id
}
