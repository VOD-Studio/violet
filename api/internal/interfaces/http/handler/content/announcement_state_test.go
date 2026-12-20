package content

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appann "violet-api/internal/application/announcement"
	domainann "violet-api/internal/domain/announcement"
)

func stateFixtures() []*domainann.Announcement {
	now := time.Now()
	past, future := now.Add(-24*time.Hour), now.Add(24*time.Hour)
	build := func(id int32, active bool, start, end *time.Time) *domainann.Announcement {
		return domainann.ReconstructAnnouncement(
			id, "公告", "正文", domainann.SeverityInfo, domainann.DisplayBanner,
			active, start, end, 0, nil, "", "", "", "", "", "", nil, now, now,
		)
	}
	return []*domainann.Announcement{
		build(1, true, nil, nil),
		build(2, true, &future, nil),
		build(3, true, nil, &past),
		build(4, false, nil, nil),
	}
}

func TestListAnnouncements_FiltersByStateAndReturnsState(t *testing.T) {
	repo := &stubAnnRepo{all: stateFixtures()}
	h := NewHandler(appann.NewService(repo, nil), nil)

	w := httptest.NewRecorder()
	h.ListAnnouncements(w, httptest.NewRequest(http.MethodGet, "/admin/announcements?state=scheduled&keyword=%20公告%20", nil))
	require.Equal(t, http.StatusOK, w.Code)
	list := decodeBody(t, w)["data"].([]any)
	require.Len(t, list, 1)
	item := list[0].(map[string]any)
	assert.Equal(t, float64(2), item["id"])
	assert.Equal(t, domainann.StateScheduled, item["state"])
	assert.Equal(t, domainann.StateScheduled, repo.lastFilter.State)
	assert.False(t, repo.lastFilter.Now.IsZero(), "服务端统一取判定时刻")

	w = httptest.NewRecorder()
	h.ListAnnouncements(w, httptest.NewRequest(http.MethodGet, "/admin/announcements", nil))
	require.Equal(t, http.StatusOK, w.Code)
	data := decodeBody(t, w)["data"].([]any)
	states := make([]any, 0, len(data))
	for _, it := range data {
		states = append(states, it.(map[string]any)["state"])
	}
	assert.Equal(t, []any{"live", "scheduled", "ended", "inactive"}, states)
}

func TestListAnnouncements_RejectsUnknownState(t *testing.T) {
	h := NewHandler(appann.NewService(&stubAnnRepo{}, nil), nil)
	w := httptest.NewRecorder()
	h.ListAnnouncements(w, httptest.NewRequest(http.MethodGet, "/admin/announcements?state=draft", nil))
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestCountAnnouncements(t *testing.T) {
	repo := &stubAnnRepo{all: stateFixtures()}
	h := NewHandler(appann.NewService(repo, nil), nil)
	w := httptest.NewRecorder()
	h.CountAnnouncements(w, httptest.NewRequest(http.MethodGet, "/admin/announcements/counts?keyword=%20横幅%20", nil))
	require.Equal(t, http.StatusOK, w.Code)
	assert.Equal(t, map[string]any{"all": float64(4), "live": float64(1), "scheduled": float64(1), "ended": float64(1), "inactive": float64(1)}, decodeBody(t, w)["data"])
	assert.Equal(t, "横幅", repo.lastCountKeyword)
}

func TestListActiveAnnouncements_OmitsState(t *testing.T) {
	repo := &stubAnnRepo{active: stateFixtures()[:1]}
	h := NewHandler(appann.NewService(repo, nil), nil)
	w := httptest.NewRecorder()
	h.ListActiveAnnouncements(w, httptest.NewRequest(http.MethodGet, "/announcements", nil))
	require.Equal(t, http.StatusOK, w.Code)
	_, has := decodeBody(t, w)["data"].([]any)[0].(map[string]any)["state"]
	assert.False(t, has)
}
