// Package content 提供 announcement + project 聚合的 HTTP handler 测试。
//
// content handler 的 annSvc/projSvc 是 *Service 结构体（非接口），无法用 stub service
// 替换。这两个 Service 都是「repo → toDTO → 返回」的薄 CRUD 包装，故在仓储端口注入
// 手写 stub（返回 canned 聚合），即可在不碰 DB/不引 mock 框架的前提下覆盖：
//
//   - 成功路径（200）：ListActiveAnnouncements / ListProjects / GetProject（含 chi 路径
//     参数注入），验证统一信封 {"data": ...} 与 DTO 编排。
//   - 错误映射：GetProject 资源不存在 → 仓储 ErrNotFound → 404。
//   - 参数校验（400）：CreateAnnouncement / CreateProject 的 JSON 解析与 validator。
package content

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appann "violet-api/internal/application/announcement"
	appproj "violet-api/internal/application/project"
	domainann "violet-api/internal/domain/announcement"
	domainproj "violet-api/internal/domain/project"
	domainshared "violet-api/internal/domain/shared"
	infraeventbus "violet-api/internal/infrastructure/eventbus"
)

// ---------------------------------------------------------------------
// 手写 stub 仓储
// ---------------------------------------------------------------------

type stubAnnRepo struct {
	active           []*domainann.Announcement
	all              []*domainann.Announcement
	lastFilter       domainann.ListFilter
	lastCountKeyword string
}

func (s *stubAnnRepo) FindByID(context.Context, int32) (*domainann.Announcement, error) {
	return nil, domainann.ErrNotFound
}
func (s *stubAnnRepo) FindAll(context.Context) ([]*domainann.Announcement, error) {
	return s.all, nil
}
func (s *stubAnnRepo) FindFilteredPage(ctx context.Context, f domainann.ListFilter, q domainshared.PageQuery) (domainshared.PageResult[*domainann.Announcement], error) {
	s.lastFilter = f
	q = q.Normalize()
	items := make([]*domainann.Announcement, 0, len(s.all))
	for _, a := range s.all {
		if f.State == "" || a.ScheduleState(f.Now) == f.State {
			items = append(items, a)
		}
	}
	start := q.Offset()
	if start > len(items) {
		start = len(items)
	}
	end := start + q.Limit
	if end > len(items) {
		end = len(items)
	}
	return domainshared.NewPageResult(q, items[start:end], int64(len(items))), nil
}

func (s *stubAnnRepo) CountByState(_ context.Context, keyword string, now time.Time) (domainann.StateCounts, error) {
	s.lastCountKeyword = keyword
	var c domainann.StateCounts
	for _, a := range s.all {
		c.All++
		switch a.ScheduleState(now) {
		case domainann.StateLive:
			c.Live++
		case domainann.StateScheduled:
			c.Scheduled++
		case domainann.StateEnded:
			c.Ended++
		case domainann.StateInactive:
			c.Inactive++
		}
	}
	return c, nil
}

func (s *stubAnnRepo) FindActive(context.Context) ([]*domainann.Announcement, error) {
	return s.active, nil
}
func (s *stubAnnRepo) Save(context.Context, *domainann.Announcement) (int32, error) {
	return 0, nil
}
func (s *stubAnnRepo) Delete(context.Context, int32) error { return nil }

var _ domainann.AnnouncementRepository = (*stubAnnRepo)(nil)

type stubProjRepo struct {
	lastFilter domainproj.ListFilter
	items      []*domainproj.Project
	canned     *domainproj.Project
	saved      *domainproj.Project
	saveErr    error
	findErr    error // 非 nil 时 FindByID 返回此错误
}

func (s *stubProjRepo) FindBySlug(_ context.Context, slug string) (*domainproj.Project, error) {
	if s.findErr != nil {
		return nil, s.findErr
	}
	if s.canned != nil && s.canned.Slug() == slug {
		return s.canned, nil
	}
	for _, p := range s.items {
		if p.Slug() == slug {
			return p, nil
		}
	}
	return nil, domainproj.ErrNotFound
}

func (s *stubProjRepo) FindByID(context.Context, domainshared.ID) (*domainproj.Project, error) {
	if s.findErr != nil {
		return nil, s.findErr
	}
	return s.canned, nil
}
func (s *stubProjRepo) FindAll(context.Context) ([]*domainproj.Project, error) {
	return s.items, nil
}
func (s *stubProjRepo) FindPage(ctx context.Context, filter domainproj.ListFilter, q domainshared.PageQuery) (domainshared.PageResult[*domainproj.Project], error) {
	s.lastFilter = filter
	q = q.Normalize()
	start := q.Offset()
	if start > len(s.items) {
		start = len(s.items)
	}
	end := start + q.Limit
	if end > len(s.items) {
		end = len(s.items)
	}
	return domainshared.NewPageResult(q, s.items[start:end], int64(len(s.items))), nil
}

func (s *stubProjRepo) Save(_ context.Context, p *domainproj.Project) error {
	s.saved = p
	return s.saveErr
}
func (s *stubProjRepo) Delete(context.Context, domainshared.ID) error { return nil }

var _ domainproj.ProjectRepository = (*stubProjRepo)(nil)

// ---------------------------------------------------------------------
// 辅助
// ---------------------------------------------------------------------

func decodeBody(t *testing.T, w *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var m map[string]any
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &m), "响应体应为 JSON: %s", w.Body.String())
	return m
}

func newJSONRequest(method, target, body string) *http.Request {
	r := httptest.NewRequest(method, target, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	return r
}

// validUUID 用于 GetProject 路径参数（service.Get 会 parseID 校验 UUID 格式）。
const validUUID = "550e8400-e29b-41d4-a716-446655440000"

// =====================================================================
// ListActiveAnnouncements 成功路径
// =====================================================================

func TestListActiveAnnouncements_Returns200(t *testing.T) {
	ann := domainann.ReconstructAnnouncement(
		1, "站点公告", "欢迎", domainann.SeverityInfo, domainann.DisplayBanner,
		true, nil, nil, 0, nil, "", "", "", "", "", "", nil, time.Now(), time.Now(),
	)
	repo := &stubAnnRepo{active: []*domainann.Announcement{ann}}
	h := NewHandler(appann.NewService(repo, nil), nil)

	r := httptest.NewRequest(http.MethodGet, "/announcements/active", nil)
	w := httptest.NewRecorder()
	h.ListActiveAnnouncements(w, r)

	require.Equal(t, http.StatusOK, w.Code)
	body := decodeBody(t, w)
	list, ok := body["data"].([]any)
	require.True(t, ok, "data 应为数组: %T", body["data"])
	require.Len(t, list, 1)
	assert.Equal(t, "站点公告", list[0].(map[string]any)["title"])
}

// =====================================================================
// ListProjects 成功路径
// =====================================================================

func TestListProjects_Returns200(t *testing.T) {
	proj := domainproj.ReconstructProject(
		domainshared.NewID(), "我的项目", "my-project", "描述", "https://example.com", "", "", "/guide", domainproj.StatusStable,
		[]string{"Go"}, 0, time.Now(), time.Now(),
	)
	repo := &stubProjRepo{items: []*domainproj.Project{proj}}
	h := NewHandler(nil, appproj.NewService(repo))

	r := httptest.NewRequest(http.MethodGet, "/projects", nil)
	w := httptest.NewRecorder()
	h.ListProjects(w, r)

	require.Equal(t, http.StatusOK, w.Code)
	body := decodeBody(t, w)
	list, ok := body["data"].([]any)
	require.True(t, ok, "data 应为数组: %T", body["data"])
	require.Len(t, list, 1)
	project := list[0].(map[string]any)
	assert.Equal(t, "我的项目", project["title"])
	assert.Equal(t, "stable", project["status"])
	assert.Equal(t, "/guide", project["docs_url"])
}

func TestListProjects_PagedPassesStatusFilter(t *testing.T) {
	repo := &stubProjRepo{}
	h := NewHandler(nil, appproj.NewService(repo))

	w := httptest.NewRecorder()
	h.ListProjects(w, httptest.NewRequest(http.MethodGet, "/projects?page=1&limit=20&status=archived&include=release", nil))
	require.Equal(t, http.StatusOK, w.Code)
	assert.Equal(t, domainproj.StatusArchived, repo.lastFilter.Status)

	w = httptest.NewRecorder()
	h.ListProjects(w, httptest.NewRequest(http.MethodGet, "/projects?page=1&status=done", nil))
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

type handlerStarsStub struct{ calls int }

func (s *handlerStarsStub) ReadStars(_ context.Context, urls []string) map[string]int {
	s.calls++
	out := make(map[string]int, len(urls))
	for _, u := range urls {
		out[u] = 7
	}
	return out
}

func TestListProjects_PagedIncludeStarsCombinesWithRelease(t *testing.T) {
	proj := domainproj.ReconstructProject(
		domainshared.NewID(), "带仓库", "repo-project", "", "", "https://github.com/acme/repo", "", "", domainproj.StatusActive, nil, 0, time.Now(), time.Now(),
	)
	stars := &handlerStarsStub{}
	h := NewHandler(nil, appproj.NewService(&stubProjRepo{items: []*domainproj.Project{proj}}).WithRepoStars(stars))

	w := httptest.NewRecorder()
	h.ListProjects(w, httptest.NewRequest(http.MethodGet, "/projects?page=1&include=release,stars", nil))
	require.Equal(t, http.StatusOK, w.Code)
	assert.Equal(t, 1, stars.calls)
	assert.Contains(t, w.Body.String(), `"github_stars":7`)

	w = httptest.NewRecorder()
	h.ListProjects(w, httptest.NewRequest(http.MethodGet, "/projects?page=1&include=release", nil))
	require.Equal(t, http.StatusOK, w.Code)
	assert.Equal(t, 1, stars.calls, "未要求星标时不读取")
	assert.NotContains(t, w.Body.String(), "github_stars")
}

// =====================================================================
// GetProject：chi URL 路径参数注入 + 成功路径
// =====================================================================

func TestGetProject_Returns200(t *testing.T) {
	proj := domainproj.ReconstructProject(
		domainshared.NewID(), "详情项目", "project", "描述", "", "", "", "", domainproj.StatusActive, nil, 0, time.Now(), time.Now(),
	)
	repo := &stubProjRepo{canned: proj}
	h := NewHandler(nil, appproj.NewService(repo))

	r := httptest.NewRequest(http.MethodGet, "/projects/"+validUUID, nil)
	r.SetPathValue("id", validUUID)
	w := httptest.NewRecorder()
	h.GetProject(w, r)

	require.Equal(t, http.StatusOK, w.Code)
	data, ok := decodeBody(t, w)["data"].(map[string]any)
	require.True(t, ok, "data 应为对象: %v", decodeBody(t, w)["data"])
	assert.Equal(t, "详情项目", data["title"])
	assert.NotEmpty(t, data["id"], "应回填项目 ID")
}

// =====================================================================
// GetProject：资源不存在 → 404
// =====================================================================

func TestGetProject_NotFound_Returns404(t *testing.T) {
	repo := &stubProjRepo{findErr: domainproj.ErrNotFound}
	h := NewHandler(nil, appproj.NewService(repo))

	r := httptest.NewRequest(http.MethodGet, "/projects/"+validUUID, nil)
	r.SetPathValue("id", validUUID)
	w := httptest.NewRecorder()
	h.GetProject(w, r)

	assert.Equal(t, http.StatusNotFound, w.Code)
	assert.Equal(t, "NOT_FOUND", decodeBody(t, w)["error"])
}

// =====================================================================
// CreateAnnouncement：参数校验
// =====================================================================

func TestCreateAnnouncement_EmptyBody_Returns400(t *testing.T) {
	h := NewHandler(appann.NewService(&stubAnnRepo{}, nil), nil)
	r := newJSONRequest(http.MethodPost, "/admin/announcements", "")
	w := httptest.NewRecorder()

	h.CreateAnnouncement(w, r)

	assert.Equal(t, http.StatusBadRequest, w.Code)
	assert.Equal(t, "BAD_REQUEST", decodeBody(t, w)["error"])
}

// announcementRequest.Title/Type 均 required；缺 type → 400。
func TestCreateAnnouncement_MissingType_Returns400(t *testing.T) {
	h := NewHandler(appann.NewService(&stubAnnRepo{}, nil), nil)
	r := newJSONRequest(http.MethodPost, "/admin/announcements", `{"title":"有标题"}`)
	w := httptest.NewRecorder()

	h.CreateAnnouncement(w, r)

	assert.Equal(t, http.StatusBadRequest, w.Code)
	assert.Equal(t, "VALIDATION_ERROR", decodeBody(t, w)["error"])
}

// Type 枚举校验 oneof；非法值 → 400。
func TestCreateAnnouncement_InvalidType_Returns400(t *testing.T) {
	h := NewHandler(appann.NewService(&stubAnnRepo{}, nil), nil)
	r := newJSONRequest(http.MethodPost, "/admin/announcements", `{"title":"x","type":"wat"}`)
	w := httptest.NewRecorder()

	h.CreateAnnouncement(w, r)

	assert.Equal(t, http.StatusBadRequest, w.Code)
	assert.Equal(t, "VALIDATION_ERROR", decodeBody(t, w)["error"])
}

// =====================================================================
// CreateProject：参数校验
// =====================================================================

func TestCreateProject_EmptyBody_Returns400(t *testing.T) {
	h := NewHandler(nil, appproj.NewService(&stubProjRepo{}))
	r := newJSONRequest(http.MethodPost, "/admin/projects", "")
	w := httptest.NewRecorder()

	h.CreateProject(w, r)

	assert.Equal(t, http.StatusBadRequest, w.Code)
	assert.Equal(t, "BAD_REQUEST", decodeBody(t, w)["error"])
}

// projectRequest.Title required；缺 title → 400。
func TestCreateProject_MissingTitle_Returns400(t *testing.T) {
	h := NewHandler(nil, appproj.NewService(&stubProjRepo{}))
	r := newJSONRequest(http.MethodPost, "/admin/projects", `{"description":"无标题"}`)
	w := httptest.NewRecorder()

	h.CreateProject(w, r)

	assert.Equal(t, http.StatusBadRequest, w.Code)
	assert.Equal(t, "VALIDATION_ERROR", decodeBody(t, w)["error"])
}

func TestProjectRejectsInvalidOverviewFields(t *testing.T) {
	for _, tc := range []struct{ name, body string }{
		{"未知项目状态", `{"title":"Example","status":"paused"}`},
		{"非 HTTP 文档链接", `{"title":"Example","docs_url":"javascript:alert(1)"}`},
		{"非站内文档路径", `{"title":"Example","docs_url":"//example.com/docs"}`},
		{"浏览器会按外站解析的路径", `{"title":"Example","docs_url":"/\\example.com/docs"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := &stubProjRepo{}
			h := NewHandler(nil, appproj.NewService(repo))
			r := newJSONRequest(http.MethodPost, "/admin/projects", tc.body)
			w := httptest.NewRecorder()
			h.CreateProject(w, r)
			require.Equal(t, http.StatusBadRequest, w.Code)
			assert.Nil(t, repo.saved)
		})
	}
}

func TestGetProjectBySlug(t *testing.T) {
	p, err := domainproj.NewProject(domainshared.NewID(), "Violet", "")
	require.NoError(t, err)
	h := NewHandler(nil, appproj.NewService(&stubProjRepo{canned: p}))
	for _, tc := range []struct {
		slug string
		code int
	}{
		{"violet", http.StatusOK},
		{"missing", http.StatusNotFound},
		{"Bad Slug", http.StatusNotFound},
	} {
		t.Run(tc.slug, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, "/projects/by-slug/example", nil)
			r.SetPathValue("slug", tc.slug)
			w := httptest.NewRecorder()
			h.GetProjectBySlug(w, r)
			require.Equal(t, tc.code, w.Code)
			if tc.code == http.StatusOK {
				data := decodeBody(t, w)["data"].(map[string]any)
				assert.Equal(t, "violet", data["slug"])
				assert.Equal(t, p.ID().String(), data["id"])
			}
		})
	}
}

func TestCreateProject_SlugValidation(t *testing.T) {
	existing, err := domainproj.NewProject(domainshared.NewID(), "Taken", "")
	require.NoError(t, err)
	for _, tc := range []struct {
		body string
		code int
	}{
		{`{"title":"Violet","slug":"custom-violet"}`, http.StatusCreated},
		{`{"title":"Violet","slug":"Bad Slug"}`, http.StatusBadRequest},
		{`{"title":"Violet","slug":"taken"}`, http.StatusConflict},
	} {
		t.Run(tc.body, func(t *testing.T) {
			repo := &stubProjRepo{items: []*domainproj.Project{existing}}
			h := NewHandler(nil, appproj.NewService(repo))
			w := httptest.NewRecorder()
			h.CreateProject(w, newJSONRequest(http.MethodPost, "/admin/projects", tc.body))
			require.Equal(t, tc.code, w.Code)
			if tc.code == http.StatusCreated {
				require.NotNil(t, repo.saved)
				assert.Equal(t, "custom-violet", repo.saved.Slug())
			} else {
				assert.Nil(t, repo.saved)
			}
		})
	}
}

func TestUpdateProject_SlugField(t *testing.T) {
	for _, tc := range []struct {
		body string
		code int
		want string
	}{
		{`{"title":"New title","slug":"new-violet"}`, http.StatusOK, "new-violet"},
		{`{"title":"New title"}`, http.StatusOK, "violet"},
		{`{"title":"New title","slug":""}`, http.StatusBadRequest, "violet"},
	} {
		t.Run(tc.body, func(t *testing.T) {
			p, err := domainproj.NewProject(domainshared.MustParseID(validUUID), "Violet", "")
			require.NoError(t, err)
			repo := &stubProjRepo{canned: p}
			h := NewHandler(nil, appproj.NewService(repo))
			r := newJSONRequest(http.MethodPut, "/admin/projects/"+validUUID, tc.body)
			r.SetPathValue("id", validUUID)
			w := httptest.NewRecorder()
			h.UpdateProject(w, r)
			require.Equal(t, tc.code, w.Code)
			assert.Equal(t, tc.want, p.Slug())
		})
	}
}

type linkAnnouncementRepo struct {
	stubAnnRepo
	saved *domainann.Announcement
}

func (s *linkAnnouncementRepo) Save(_ context.Context, a *domainann.Announcement) (int32, error) {
	s.saved = a
	return 1, nil
}

func (s *linkAnnouncementRepo) FindByID(_ context.Context, id int32) (*domainann.Announcement, error) {
	if s.saved == nil || s.saved.ID() != id {
		return nil, domainann.ErrNotFound
	}
	return s.saved, nil
}

func TestAnnouncement_LinkLifecycle(t *testing.T) {
	repo := &linkAnnouncementRepo{}
	h := NewHandler(appann.NewService(repo, infraeventbus.NewInMemory()), nil)
	create := newJSONRequest(http.MethodPost, "/admin/announcements",
		`{"title":"公告","content":"内容","type":"info","link_url":"/news","link_text":"查看"}`)
	created := httptest.NewRecorder()
	h.CreateAnnouncement(created, create)
	require.Equal(t, http.StatusCreated, created.Code)

	read := func() map[string]any {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/admin/announcements/1", nil)
		req.SetPathValue("id", "1")
		result := httptest.NewRecorder()
		h.GetAnnouncement(result, req)
		require.Equal(t, http.StatusOK, result.Code)
		return decodeBody(t, result)["data"].(map[string]any)
	}
	assert.Equal(t, "/news", read()["link_url"])
	assert.Equal(t, "查看", read()["link_text"])

	patch := func(fields string, status int) {
		t.Helper()
		req := newJSONRequest(http.MethodPatch, "/admin/announcements/1",
			`{"title":"公告","content":"内容","type":"info"`+fields+`}`)
		req.SetPathValue("id", "1")
		result := httptest.NewRecorder()
		h.UpdateAnnouncement(result, req)
		require.Equal(t, status, result.Code)
	}
	patch("", http.StatusOK)
	assert.Equal(t, "/news", read()["link_url"])
	patch(`,"link_url":"//evil.example"`, http.StatusBadRequest)
	assert.Equal(t, "/news", read()["link_url"])
	patch(`,"link_url":""`, http.StatusOK)
	cleared := read()
	assert.NotContains(t, cleared, "link_url")
	assert.NotContains(t, cleared, "link_text")
	patch(`,"link_text":"查看"`, http.StatusBadRequest)
}
