package gorm

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	domainnote "violet-api/internal/domain/note"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func newNoteTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "note.db")), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.NoteNotebook{}, &model.Note{}, &model.Tag{}))
	for _, name := range []string{"redis", "css", "deploy"} {
		require.NoError(t, db.Create(&model.Tag{Name: name, Slug: name}).Error)
	}
	return db
}

func mustNote(t *testing.T, author shared.ID, md string) *domainnote.Note {
	t.Helper()
	n, err := domainnote.NewNote(shared.NewID(), author, "", md, "", nil, nil)
	require.NoError(t, err)
	return n
}

func TestNoteRepositoryCreateAndFindByID(t *testing.T) {
	db := newNoteTestDB(t)
	repo := NewNoteRepository(db)
	author := shared.NewID()

	n := mustNote(t, author, "# 正文")
	require.NoError(t, n.Edit("", "# 正文", "<h1>正文</h1>", []string{"redis", "css"}, nil))
	require.NoError(t, repo.Create(context.Background(), n))

	got, err := repo.FindByID(context.Background(), n.ID())
	require.NoError(t, err)
	assert.Equal(t, "# 正文", got.ContentMD())
	assert.Equal(t, "<h1>正文</h1>", got.ContentHTML())
	assert.Equal(t, []string{"redis", "css"}, got.Tags())
	assert.Equal(t, domainnote.StatusDraft, got.Status())
}

func TestNoteRepositoryCreateUnknownTagRejected(t *testing.T) {
	db := newNoteTestDB(t)
	repo := NewNoteRepository(db)
	n := mustNote(t, shared.NewID(), "x")
	require.NoError(t, n.Edit("", "x", "x", []string{"不存在的标签"}, nil))
	err := repo.Create(context.Background(), n)
	require.Error(t, err, "未知标签应报错而非静默丢弃")
}

func TestNoteRepositorySaveReplacesTags(t *testing.T) {
	db := newNoteTestDB(t)
	repo := NewNoteRepository(db)
	author := shared.NewID()

	n := mustNote(t, author, "x")
	require.NoError(t, n.Edit("", "x", "x", []string{"redis"}, nil))
	require.NoError(t, repo.Create(context.Background(), n))

	require.NoError(t, n.Edit("", "x2", "x2", []string{"css", "deploy"}, nil))
	require.NoError(t, repo.Save(context.Background(), n))

	got, err := repo.FindByID(context.Background(), n.ID())
	require.NoError(t, err)
	assert.Equal(t, []string{"css", "deploy"}, got.Tags(), "保存应整体替换标签关联")
	assert.Equal(t, "x2", got.ContentMD())
}

func TestNoteRepositoryDelete(t *testing.T) {
	db := newNoteTestDB(t)
	repo := NewNoteRepository(db)
	n := mustNote(t, shared.NewID(), "x")
	require.NoError(t, repo.Create(context.Background(), n))

	require.NoError(t, repo.Delete(context.Background(), n.ID()))
	_, err := repo.FindByID(context.Background(), n.ID())
	require.ErrorIs(t, err, domainnote.ErrNotFound)
	require.ErrorIs(t, repo.Delete(context.Background(), n.ID()), domainnote.ErrNotFound, "重复删除按不存在处理")

	var tagCount int64
	require.NoError(t, db.Model(&model.Tag{}).Count(&tagCount).Error)
	assert.EqualValues(t, 3, tagCount, "删除笔记不物理删除共享标签")
}

func TestNoteRepositoryFindPageFiltersAndOrders(t *testing.T) {
	db := newNoteTestDB(t)
	repo := NewNoteRepository(db)
	author := shared.NewID()

	// 显式给 createdAt：SQLite 的 CURRENT_TIMESTAMP 只有秒级分辨率，
	// 依赖插入间隔会因同秒并列退化为 id 排序。
	base := time.Now().UTC().Add(-time.Hour)
	old := domainnote.Reconstruct(shared.NewID(), author, "", "旧", "旧", domainnote.StatusDraft, nil, base, base, nil, domainnote.Journal{Type: domainnote.TypeUnclassified})
	fresh := domainnote.Reconstruct(shared.NewID(), author, "", "新", "新", domainnote.StatusDraft, nil, base.Add(time.Minute), base.Add(time.Minute), nil, domainnote.Journal{Type: domainnote.TypeUnclassified})
	require.NoError(t, repo.Create(context.Background(), old))
	require.NoError(t, repo.Create(context.Background(), fresh))
	fresh.Publish(time.Now().UTC())
	require.NoError(t, repo.Save(context.Background(), fresh))

	page, err := repo.FindPage(context.Background(), domainnote.ListFilter{Status: domainnote.StatusPublished}, shared.PageQuery{Page: 1, Limit: 10}.Normalize())
	require.NoError(t, err)
	require.Len(t, page.Items, 1)
	assert.Equal(t, fresh.ID(), page.Items[0].ID())

	all, err := repo.FindPage(context.Background(), domainnote.ListFilter{}, shared.PageQuery{Page: 1, Limit: 10}.Normalize())
	require.NoError(t, err)
	require.Len(t, all.Items, 2)
	assert.Equal(t, fresh.ID(), all.Items[0].ID(), "created_at 倒序")
	assert.EqualValues(t, 2, all.Total)
}

func TestNoteRepositoryFindPublishedPageKeyset(t *testing.T) {
	db := newNoteTestDB(t)
	repo := NewNoteRepository(db)
	author := shared.NewID()

	base := time.Now().UTC().Add(-time.Hour)
	ids := make([]shared.ID, 0, 3)
	for i := 0; i < 3; i++ {
		n := mustNote(t, author, "正文")
		require.NoError(t, n.Edit("", "正文", "<p>正文</p>", []string{"redis"}, nil))
		n.Publish(base.Add(time.Duration(i) * time.Minute))
		require.NoError(t, repo.Create(context.Background(), n))
		ids = append(ids, n.ID())
	}
	draft := mustNote(t, author, "草稿不进公开流")
	require.NoError(t, repo.Create(context.Background(), draft))

	page1, err := repo.FindPublishedPage(context.Background(), nil, domainnote.BrowseFilter{}, 2)
	require.NoError(t, err)
	require.Len(t, page1, 2)
	assert.Equal(t, ids[2], page1[0].ID)
	assert.Equal(t, ids[1], page1[1].ID)

	cursor := &domainnote.PublishedCursor{PublishedAt: page1[len(page1)-1].PublishedAt, ID: page1[len(page1)-1].ID}
	page2, err := repo.FindPublishedPage(context.Background(), cursor, domainnote.BrowseFilter{}, 2)
	require.NoError(t, err)
	require.Len(t, page2, 1)
	assert.Equal(t, ids[0], page2[0].ID)
	assert.Equal(t, []string{"redis"}, page2[0].Tags)

	tagged, err := repo.FindPublishedPage(context.Background(), nil, domainnote.BrowseFilter{TagSlug: "css"}, 10)
	require.NoError(t, err)
	assert.Empty(t, tagged, "按标签 slug 筛选应过滤未挂标签的笔记")
}

func TestNoteRepositoryFindPublishedByID(t *testing.T) {
	db := newNoteTestDB(t)
	repo := NewNoteRepository(db)
	author := shared.NewID()

	published := mustNote(t, author, "已发布")
	published.Publish(time.Now().UTC())
	require.NoError(t, repo.Create(context.Background(), published))
	draft := mustNote(t, author, "草稿")
	require.NoError(t, repo.Create(context.Background(), draft))

	got, err := repo.FindPublishedByID(context.Background(), published.ID())
	require.NoError(t, err)
	assert.Equal(t, published.ID(), got.ID)

	_, err = repo.FindPublishedByID(context.Background(), draft.ID())
	require.ErrorIs(t, err, domainnote.ErrNotFound, "草稿在公开侧按不存在处理")
}

func TestNoteRepositoryFindPageTypeFilterAndCounts(t *testing.T) {
	db := newNoteTestDB(t)
	repo := NewNoteRepository(db)
	author := shared.NewID()
	now := time.Now().UTC()
	idea := domainnote.Reconstruct(shared.NewID(), author, "", "想法", "想法", domainnote.StatusDraft, nil, now, now, nil, domainnote.Journal{Type: domainnote.TypeIdea})
	plain := domainnote.Reconstruct(shared.NewID(), author, "", "随记", "随记", domainnote.StatusDraft, nil, now, now, nil, domainnote.Journal{Type: domainnote.TypeUnclassified})
	require.NoError(t, repo.Create(context.Background(), idea))
	require.NoError(t, repo.Create(context.Background(), plain))

	page, err := repo.FindPage(context.Background(), domainnote.ListFilter{Type: domainnote.TypeIdea}, shared.PageQuery{Page: 1, Limit: 10}.Normalize())
	require.NoError(t, err)
	require.Len(t, page.Items, 1)
	assert.Equal(t, idea.ID(), page.Items[0].ID())

	counts, err := repo.CountByType(context.Background(), domainnote.ListFilter{Type: domainnote.TypeIdea})
	require.NoError(t, err)
	assert.Equal(t, domainnote.TypeCounts{All: 2, Unclassified: 1, Idea: 1}, counts)
}

func TestNoteRepositorySidebarNotebooksAndSearch(t *testing.T) {
	db := newNoteTestDB(t)
	repo := NewNoteRepository(db)
	nbRepo := NewNotebookRepository(db)
	author := shared.NewID()
	now := time.Now().UTC()

	nb, err := domainnote.NewNotebook(shared.NewID(), author, "Skills", "工具与技巧整理", 1, now)
	require.NoError(t, err)
	require.NoError(t, nbRepo.Create(context.Background(), nb))
	nbID := nb.ID()

	topic := domainnote.Reconstruct(
		shared.NewID(), author, "Go 并发模式", "## 通道\n\n### 退出", "<h2>通道</h2><h3>退出</h3>",
		domainnote.StatusPublished, &now, now, now, []string{"redis"},
		domainnote.Journal{Type: domainnote.TypeTopic, NotebookID: &nbID, NotebookOrder: 2},
	)
	quick := domainnote.Reconstruct(
		shared.NewID(), author, "", "随手记一条 CSS 技巧", "<p>随手记一条 CSS 技巧</p>",
		domainnote.StatusPublished, &now, now, now, []string{"css"},
		domainnote.Journal{Type: domainnote.TypeQuick, NotebookID: &nbID, NotebookOrder: 1},
	)
	legacyIdea := domainnote.Reconstruct(
		shared.NewID(), author, "", "历史想法也归随记", "<p>历史想法也归随记</p>",
		domainnote.StatusPublished, &now, now, now, nil,
		domainnote.Journal{Type: domainnote.TypeIdea},
	)
	pitfall := domainnote.Reconstruct(
		shared.NewID(), author, "端口冲突", "重启解决", "<p>重启解决</p>",
		domainnote.StatusPublished, &now, now, now, []string{"deploy"},
		domainnote.Journal{Type: domainnote.TypePitfall, Pitfall: &domainnote.Pitfall{Symptom: "bind failed", Resolved: true}},
	)
	for _, n := range []*domainnote.Note{topic, quick, legacyIdea, pitfall} {
		require.NoError(t, repo.Create(context.Background(), n))
	}

	// 侧栏统计：随记含 quick + legacy idea
	sidebar, err := repo.SidebarSummary(context.Background())
	require.NoError(t, err)
	assert.EqualValues(t, 4, sidebar.Total)
	assert.EqualValues(t, 2, sidebar.Quick)
	assert.EqualValues(t, 1, sidebar.Topic)
	assert.EqualValues(t, 1, sidebar.Pitfall)
	require.Len(t, sidebar.Notebooks, 1)
	assert.Equal(t, "Skills", sidebar.Notebooks[0].Title)
	assert.EqualValues(t, 2, sidebar.Notebooks[0].NoteCount)
	require.Len(t, sidebar.Tags, 3)

	// 公开筛选 type=quick 覆盖 quick + 历史 idea
	quicks, err := repo.FindPublishedPage(context.Background(), nil, domainnote.BrowseFilter{Type: domainnote.TypeQuick}, 10)
	require.NoError(t, err)
	assert.Len(t, quicks, 2)

	// 关键词搜索
	searched, err := repo.FindPublishedPage(context.Background(), nil, domainnote.BrowseFilter{Keyword: "并发"}, 10)
	require.NoError(t, err)
	require.Len(t, searched, 1)
	assert.Equal(t, topic.ID(), searched[0].ID)

	// 笔记本内按 notebook_order 升序读取，并支持重新排序
	bookNotes, err := repo.FindPublishedByNotebook(context.Background(), nbID)
	require.NoError(t, err)
	require.Len(t, bookNotes, 2)
	assert.Equal(t, quick.ID(), bookNotes[0].ID)
	assert.Equal(t, topic.ID(), bookNotes[1].ID)

	require.NoError(t, nbRepo.ReorderNotes(context.Background(), nbID, []shared.ID{topic.ID(), quick.ID()}))
	reordered, err := repo.FindPublishedByNotebook(context.Background(), nbID)
	require.NoError(t, err)
	assert.Equal(t, topic.ID(), reordered[0].ID)
	assert.Equal(t, quick.ID(), reordered[1].ID)

	// 超大正文在笔记本目录中只返回轻量摘要，不透传完整 HTML 正文
	hugeMD := strings.Repeat("很长的笔记正文内容。", 500)
	later := now.Add(5 * time.Minute)
	huge := domainnote.Reconstruct(
		shared.NewID(), author, "超长篇", hugeMD, "<p>"+hugeMD+"</p>",
		domainnote.StatusPublished, &later, later, later, nil,
		domainnote.Journal{Type: domainnote.TypeTopic, NotebookID: &nbID, NotebookOrder: 3},
	)
	require.NoError(t, repo.Create(context.Background(), huge))

	projected, err := repo.FindPublishedByNotebook(context.Background(), nbID)
	require.NoError(t, err)
	require.Len(t, projected, 3)
	assert.Less(t, len(projected[2].ContentHTML), 1000)
	assert.Contains(t, projected[2].ContentHTML, "很长的笔记正文内容")
}

