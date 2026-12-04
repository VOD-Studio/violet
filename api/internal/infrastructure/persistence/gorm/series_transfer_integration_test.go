package gorm

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	appseries "violet-api/internal/application/series"
	"violet-api/internal/domain/post"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
	serieshttp "violet-api/internal/interfaces/http/handler/series"
	"violet-api/internal/middleware"
)

func TestSeriesChapterTransferIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	owner := preseedAuthor(t, db)
	ctx := context.WithValue(t.Context(), middleware.UserIDKey, owner.String())
	book := func(slug string, author shared.ID) shared.ID {
		id := shared.NewID()
		require.NoError(t, db.Create(&model.Series{ID: id.UUID(), AuthorID: author.UUID(), Title: slug, Slug: slug}).Error)
		return id
	}
	source, target := book("diary", owner), book("travel", owner)
	other := book("notes", preseedAuthor(t, db))
	section := shared.NewID()
	require.NoError(t, db.Create(&model.SeriesSection{ID: section.UUID(), SeriesID: source.UUID(), Title: "春"}).Error)
	chapter := func(slug string, series shared.ID, sectionID any, order int) shared.ID {
		id := seedSearchPost(t, db, owner, slug, slug, "正文", "", post.StatusDraft)
		require.NoError(t, db.Exec(`UPDATE posts SET series_id=?, series_section_id=?, chapter_order=? WHERE id=?`, series.UUID(), sectionID, order, id.UUID()).Error)
		return id
	}
	moved := chapter("hiking", source, section.UUID(), 0)
	sibling := chapter("rivers", source, section.UUID(), 1)
	// 目标末位已达 PostgreSQL integer 上界时，追加会在实际写入时失败。
	last := chapter("trains", target, nil, math.MaxInt32)
	repo := NewSeriesRepository(db)
	h := serieshttp.NewHandler(appseries.NewService(repo, nil))
	request := func(method string, from shared.ID, body string, status int) {
		r := httptest.NewRequest(method, "/admin/series/"+from.String()+"/chapters/"+moved.String(), strings.NewReader(body)).WithContext(ctx)
		r.SetPathValue("id", from.String())
		r.SetPathValue("postId", moved.String())
		w := httptest.NewRecorder()
		if method == http.MethodDelete {
			h.DetachChapter(w, r)
		} else {
			h.TransferChapter(w, r)
		}
		require.Equal(t, status, w.Code, w.Body.String())
	}
	targetBody := fmt.Sprintf(`{"target_series_id":%q}`, target.String())
	request(http.MethodPatch, source, `{}`, http.StatusBadRequest)
	request(http.MethodPatch, source, fmt.Sprintf(`{"target_series_id":%q}`, other.String()), http.StatusForbidden)
	request(http.MethodPatch, source, targetBody, http.StatusInternalServerError)
	assertChapter := func(series, pid shared.ID, sectionID *shared.ID, order int) {
		t.Helper()
		chapters, err := repo.FindChapters(ctx, series)
		require.NoError(t, err)
		for _, ch := range chapters {
			if ch.PostID.Equal(pid) {
				require.Equal(t, sectionID, ch.SectionID)
				require.Equal(t, order, ch.ChapterOrder)
				return
			}
		}
		t.Fatalf("书 %s 缺少章节 %s", series, pid)
	}
	assertChapter(source, moved, &section, 0)
	assertChapter(source, sibling, &section, 1)

	require.NoError(t, db.Exec(`UPDATE posts SET chapter_order=7 WHERE id=?`, last.UUID()).Error)
	request(http.MethodPatch, source, targetBody, http.StatusOK)
	assertChapter(target, moved, nil, 8)
	assertChapter(source, sibling, &section, 0)
	request(http.MethodDelete, source, "", http.StatusBadRequest)
	assertChapter(target, moved, nil, 8)
	request(http.MethodDelete, target, "", http.StatusOK)
	series, err := repo.FindSeriesIDByPostSlug(ctx, "hiking")
	require.NoError(t, err)
	require.Nil(t, series)
	assertChapter(target, last, nil, 0)
}
