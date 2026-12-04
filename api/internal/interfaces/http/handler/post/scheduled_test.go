package post

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	apppost "violet-api/internal/application/post"
	domainpost "violet-api/internal/domain/post"
	"violet-api/internal/domain/shared"
	"violet-api/internal/middleware"
)

func TestInvalidScheduleInputsReturnBadRequest(t *testing.T) {
	h := newTestHandler()
	for _, body := range []string{
		`{"status":"scheduled"}`, `{"status":"scheduled","scheduled_at":null}`,
		`{"status":"scheduled","scheduled_at":"2028-01-10T08:30"}`, `{"status":"scheduled","scheduled_at":10}`,
		`{"status":"draft","scheduled_at":"2028-01-10T08:30:00Z"}`,
		`{"status":"draft","scheduled_at":null}`,
		`{"status":"scheduled","scheduled_at":"2028-01-10T08:30:00+08:60"}`,
		`{"status":"scheduled","scheduled_at":"2028-01-10T8:30:00Z"}`,
	} {
		r := newJSONRequest(http.MethodPatch, "/", body)
		r.SetPathValue("id", shared.NewID().String())
		w := httptest.NewRecorder()
		h.UpdateStatus(w, r)
		require.Equal(t, http.StatusBadRequest, w.Code, body)
	}
}

func TestInvalidScheduleWindowsReturnBadRequest(t *testing.T) {
	h := newTestHandler()
	for _, query := range []string{
		"status=scheduled&scheduled_from=2028-01-01T00:00:00Z",
		"status=scheduled&scheduled_before=2028-01-02T00:00:00Z",
		"status=scheduled&scheduled_from=&scheduled_before=",
		"status=scheduled&scheduled_from=yesterday&scheduled_before=tomorrow",
		"status=scheduled&scheduled_from=2028-01-02T00:00:00Z&scheduled_before=2028-01-02T00:00:00Z",
		"status=scheduled&scheduled_from=2028-01-02T00:00:00Z&scheduled_before=2028-01-01T00:00:00Z",
		"status=draft&scheduled_from=2028-01-01T00:00:00Z&scheduled_before=2028-01-02T00:00:00Z",
	} {
		w := httptest.NewRecorder()
		h.ListAll(w, httptest.NewRequest(http.MethodGet, "/?"+query, nil))
		require.Equal(t, http.StatusBadRequest, w.Code, query)
	}
}

type scheduleValidationTx struct {
	apppost.PublicationTransaction
	article *domainpost.Post
}

func (tx *scheduleValidationTx) Do(_ context.Context, fn func(apppost.PublicationTransaction) error) error {
	return fn(tx)
}

func (tx *scheduleValidationTx) LockActivePost(context.Context, shared.ID) (*domainpost.Post, error) {
	return tx.article, nil
}

func TestSchedulingChecksOwnershipAndRejectsPastTimes(t *testing.T) {
	p, err := domainpost.NewPost(shared.NewID(), shared.NewID(), "草稿", "draft")
	require.NoError(t, err)
	h := NewHandler(apppost.NewService(nil, nil, nil, nil, nil, &scheduleValidationTx{article: p}), nil, nil, nil)
	for _, tc := range []struct {
		operator shared.ID
		instant  string
		want     int
	}{
		{shared.NewID(), "2099-01-01T00:00:00Z", http.StatusForbidden},
		{p.AuthorID(), "2001-01-01T00:00:00Z", http.StatusBadRequest},
	} {
		r := newJSONRequest(http.MethodPatch, "/", `{"status":"scheduled","scheduled_at":"`+tc.instant+`"}`)
		r.SetPathValue("id", p.ID().String())
		r = r.WithContext(context.WithValue(r.Context(), middleware.UserIDKey, tc.operator.String()))
		w := httptest.NewRecorder()
		h.UpdateStatus(w, r)
		require.Equal(t, tc.want, w.Code)
		require.Equal(t, domainpost.StatusDraft, p.Status())
	}
}

type scheduledReadRepo struct {
	domainpost.PostRepository
	article *domainpost.Post
	filter  domainpost.ListFilter
}

func (r *scheduledReadRepo) FindBySlug(context.Context, string) (*domainpost.Post, error) {
	return r.article, nil
}

func (r *scheduledReadRepo) FindPage(_ context.Context, filter domainpost.ListFilter, q shared.PageQuery) (shared.PageResult[*domainpost.Post], error) {
	r.filter = filter
	return shared.NewPageResult(q, []*domainpost.Post{r.article}, 3), nil
}

func TestScheduleWindowReadsAbsoluteTimesWithoutExposingPublicDetail(t *testing.T) {
	now := time.Date(2028, 1, 9, 0, 0, 0, 0, time.UTC)
	p, err := domainpost.NewPost(shared.NewID(), shared.NewID(), "待刊文章", "pending")
	require.NoError(t, err)
	require.NoError(t, p.Schedule(now.Add(24*time.Hour), now))
	repo := &scheduledReadRepo{article: p}
	h := NewHandler(apppost.NewService(repo, nil, nil, nil, nil, nil), nil, nil, nil)
	w := httptest.NewRecorder()
	h.ListAll(w, httptest.NewRequest(http.MethodGet, "/?status=scheduled&scheduled_from=2028-01-10T08:00:00%2B08:00&scheduled_before=2028-01-11T08:00:00%2B08:00&limit=1", nil))
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, "2028-01-10T00:00:00Z", repo.filter.ScheduledFrom.Format(time.RFC3339))
	require.Equal(t, "2028-01-11T00:00:00Z", repo.filter.ScheduledBefore.Format(time.RFC3339))
	body := decodeBody(t, w)
	row := body["data"].([]any)[0].(map[string]any)
	require.Equal(t, "2028-01-10T00:00:00Z", row["scheduled_at"])
	require.NotContains(t, row, "published_at")
	require.Equal(t, float64(3), body["meta"].(map[string]any)["pagination"].(map[string]any)["total"])

	w = httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodGet, "/posts/pending", nil)
	r.SetPathValue("slug", "pending")
	h.GetBySlug(w, r)
	require.Equal(t, http.StatusNotFound, w.Code)
	require.NotContains(t, w.Body.String(), p.Title())
}
