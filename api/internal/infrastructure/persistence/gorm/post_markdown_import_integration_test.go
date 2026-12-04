package gorm

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	appperm "violet-api/internal/application/permission"
	apppost "violet-api/internal/application/post"
	"violet-api/internal/domain/shared"
	posthttp "violet-api/internal/interfaces/http/handler/post"
	"violet-api/internal/middleware"
)

func markdownImportContext(id shared.ID, root bool) context.Context {
	ctx := context.WithValue(context.Background(), middleware.UserIDKey, id.String())
	return context.WithValue(ctx, middleware.UserIsRootKey, root)
}

func seedImportSeries(t *testing.T, db *gorm.DB, owner shared.ID) {
	t.Helper()
	require.NoError(t, db.Exec(`INSERT INTO series(id,author_id,title,slug) VALUES (?, ?, '系列', 'guide')`, shared.NewID().UUID(), owner.UUID()).Error)
}

func TestMarkdownImportIntegrationDraftAndEditorSave(t *testing.T) {
	db := setupIntegrationDB(t)
	author := preseedAuthor(t, db)
	ctx := context.WithValue(markdownImportContext(author, false), middleware.UserRoleKey, "admin")
	repo := NewPostRepository(db)
	svc := apppost.NewService(repo, nil, nil, nil, nil, NewPostPublicationUnitOfWork(db))
	perm := appperm.NewChecker(NewRoleRepository(db), 0)
	h := posthttp.NewHandler(svc, nil, nil, apppost.NewMarkdownImporter(repo, perm, "/uploads/"))
	require.NoError(t, db.Exec(`INSERT INTO tags(name,slug) VALUES ('技术','tech')`).Error)
	seedImportSeries(t, db, author)
	existing, err := svc.Create(ctx, apppost.CreateInput{AuthorID: author.String(), Title: "原有章节", Slug: "old"})
	require.NoError(t, err)
	require.NoError(t, db.Exec(`UPDATE posts SET series_id=(SELECT id FROM series WHERE slug='guide'), chapter_order=7 WHERE id=?`, existing.ID).Error)

	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodPost, "/admin/posts/import-markdown", strings.NewReader(`{"title":"草稿","slug":"exact","content_md":"**原文**","tags":["技术"],"series":"guide","cover_image":"/uploads/post/cover.png","canonical_url":"https://example.org/source"}`)).WithContext(ctx)
	h.ImportMarkdown(w, r)
	require.Equal(t, http.StatusCreated, w.Code, w.Body.String())
	var created struct{ Data apppost.PostDTO }
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &created))
	dto := created.Data
	require.Equal(t, "draft", dto.Status)
	require.Equal(t, "exact", dto.Slug)
	require.Equal(t, "**原文**", dto.ContentMD)
	require.Contains(t, dto.ContentHTML, "<strong>原文</strong>")
	require.Equal(t, []string{"技术"}, dto.Tags)
	require.Equal(t, "/uploads/post/cover.png", dto.CoverImage)
	require.Equal(t, new("https://example.org/source"), dto.CanonicalURL)
	var ids []string
	require.NoError(t, db.Raw(`SELECT id::text FROM posts WHERE series_id=(SELECT id FROM series WHERE slug='guide') AND series_section_id IS NULL ORDER BY chapter_order`).Scan(&ids).Error)
	require.Equal(t, []string{existing.ID, dto.ID}, ids)
	var orders []int
	require.NoError(t, db.Raw(`SELECT chapter_order FROM posts WHERE series_id IS NOT NULL ORDER BY chapter_order`).Scan(&orders).Error)
	require.Equal(t, []int{7, 8}, orders, "已有章节的顺序值不改写")

	w = httptest.NewRecorder()
	r = httptest.NewRequest(http.MethodPut, "/admin/posts/"+dto.ID, strings.NewReader(`{"title":"继续编辑","slug":"exact","content_md":"新正文","tags":["技术"]}`)).WithContext(ctx)
	r.SetPathValue("id", dto.ID)
	h.Update(w, r)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	loaded, err := svc.GetByID(ctx, dto.ID)
	require.NoError(t, err)
	require.Equal(t, dto.CanonicalURL, loaded.CanonicalURL)
	require.Equal(t, []string{"技术"}, loaded.Tags)
	require.NoError(t, svc.Update(ctx, apppost.UpdateInput{ID: dto.ID, Title: "原创"}, author.String()))
	loaded, err = svc.GetByID(ctx, dto.ID)
	require.NoError(t, err)
	require.Nil(t, loaded.CanonicalURL, "应用层仍可明确清除转载来源")
	ordinary, err := svc.Create(ctx, apppost.CreateInput{AuthorID: author.String(), Title: "普通新建", Slug: "exact"})
	require.NoError(t, err)
	require.Equal(t, "exact-2", ordinary.Slug)
}

func TestMarkdownImportIntegrationRollback(t *testing.T) {
	db := setupIntegrationDB(t)
	owner, other := preseedAuthor(t, db), preseedAuthor(t, db)
	seedImportSeries(t, db, owner)
	require.NoError(t, db.Exec(`INSERT INTO tags(name,slug) VALUES ('技术','tech')`).Error)
	perm := appperm.NewChecker(NewRoleRepository(db), 0)
	h := posthttp.NewHandler(nil, nil, nil, apppost.NewMarkdownImporter(NewPostRepository(db), perm, "/uploads/"))
	for _, tc := range []struct {
		fields string
		ctx    context.Context
		status int
		field  string
	}{
		{`,"tags":["技术","不存在"]`, markdownImportContext(owner, true), 400, "不存在"},
		{`,"series":"guide","tags":["技术"]`, markdownImportContext(other, true), 403, "series"},
		{`,"series":"guide"`, markdownImportContext(owner, false), 403, "series:update"},
		{`,"series":"missing"`, markdownImportContext(owner, true), 400, "series"},
		{`,"status":"published"`, markdownImportContext(owner, true), 400, "status"},
		{`,"slug":"series"`, markdownImportContext(owner, true), 400, "slug"},
		{`,"slug":"Bad Slug"`, markdownImportContext(owner, true), 400, "slug"},
		{`,"slug":""`, markdownImportContext(owner, true), 400, "slug"},
		{`,"canonical_url":"file:///private/source"`, markdownImportContext(owner, true), 400, "canonical_url"},
		{`,"cover_image":"/uploads/%2e%2e/private/secret"`, markdownImportContext(owner, true), 400, "cover_image"},
	} {
		body := `{"title":"失败的导入","content_md":"正文"` + tc.fields + `}`
		w := httptest.NewRecorder()
		h.ImportMarkdown(w, httptest.NewRequest(http.MethodPost, "/admin/posts/import-markdown", strings.NewReader(body)).WithContext(tc.ctx))
		require.Equal(t, tc.status, w.Code, w.Body.String())
		require.Contains(t, w.Body.String(), tc.field)
	}
	for _, table := range []string{"posts", "post_tags", "post_versions"} {
		var count int64
		require.NoError(t, db.Table(table).Count(&count).Error)
		require.Zero(t, count, table)
	}
}

func TestMarkdownImportIntegrationConcurrentSlugsAndChapters(t *testing.T) {
	db := setupIntegrationDB(t)
	owner := preseedAuthor(t, db)
	ctx := markdownImportContext(owner, true)
	seedImportSeries(t, db, owner)
	perm := appperm.NewChecker(NewRoleRepository(db), 0)
	h := posthttp.NewHandler(nil, nil, nil, apppost.NewMarkdownImporter(NewPostRepository(db), perm, "/uploads/"))
	for _, explicit := range []bool{true, false} {
		extra := `,"series":"guide"`
		if explicit {
			extra = `,"slug":"claimed"`
		}
		body := fmt.Sprintf(`{"title":"并发","content_md":""%s}`, extra)
		start := make(chan struct{})
		results := make(chan *httptest.ResponseRecorder, 2)
		for range 2 {
			go func() {
				<-start
				w := httptest.NewRecorder()
				h.ImportMarkdown(w, httptest.NewRequest(http.MethodPost, "/admin/posts/import-markdown", strings.NewReader(body)).WithContext(ctx))
				results <- w
			}()
		}
		close(start)
		var slugs []string
		for range 2 {
			w := <-results
			if w.Code == http.StatusConflict && explicit {
				require.Contains(t, w.Body.String(), "slug")
				continue
			}
			require.Equal(t, http.StatusCreated, w.Code, w.Body.String())
			var created struct{ Data apppost.PostDTO }
			require.NoError(t, json.Unmarshal(w.Body.Bytes(), &created))
			slugs = append(slugs, created.Data.Slug)
		}
		if explicit {
			require.Equal(t, []string{"claimed"}, slugs)
		} else {
			require.ElementsMatch(t, []string{"bing-fa", "bing-fa-2"}, slugs)
		}
	}
	var orders []int
	require.NoError(t, db.Raw(`SELECT chapter_order FROM posts WHERE series_id IS NOT NULL AND series_section_id IS NULL ORDER BY chapter_order`).Scan(&orders).Error)
	require.Equal(t, []int{0, 1}, orders)
}
