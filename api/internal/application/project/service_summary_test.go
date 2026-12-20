package project

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	domain "violet-api/internal/domain/project"
	domainreleases "violet-api/internal/domain/releases"
	"violet-api/internal/domain/shared"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type listProjectRepository struct {
	domain.ProjectRepository
	all    []*domain.Project
	page   shared.PageResult[*domain.Project]
	query  shared.PageQuery
	filter domain.ListFilter
	err    error
}

func (r *listProjectRepository) FindAll(context.Context) ([]*domain.Project, error) {
	return r.all, r.err
}

func (r *listProjectRepository) FindPage(_ context.Context, filter domain.ListFilter, q shared.PageQuery) (shared.PageResult[*domain.Project], error) {
	r.query, r.filter = q, filter
	return r.page, r.err
}

type roadmapSummaryStub struct {
	result map[shared.ID]RoadmapSummaryDTO
	ids    []shared.ID
	calls  int
	err    error
}

func (s *roadmapSummaryStub) ReadSummaries(_ context.Context, ids []shared.ID) (map[shared.ID]RoadmapSummaryDTO, error) {
	s.calls++
	s.ids = ids
	return s.result, s.err
}

func summaryProject(t *testing.T, title string) *domain.Project {
	t.Helper()
	p, err := domain.NewProject(shared.NewID(), title, "")
	require.NoError(t, err)
	return p
}

func TestListAttachesRoadmapSummariesInProjectOrder(t *testing.T) {
	first, second := summaryProject(t, "Violet"), summaryProject(t, "Empty")
	date := "2026-10-18"
	summaries := &roadmapSummaryStub{result: map[shared.ID]RoadmapSummaryDTO{
		first.ID(): {
			Progress:        RoadmapProgressDTO{Planned: 1, InProgress: 1, Completed: 1, Total: 3, Percent: 33},
			InProgress:      []RoadmapItemPreviewDTO{{ID: shared.NewID().String(), Number: 2, Title: "Developing"}},
			LatestCompleted: &RoadmapItemPreviewDTO{ID: shared.NewID().String(), Number: 3, Title: "Delivered", CompletionDate: &date},
		},
	}}
	svc := NewService(&listProjectRepository{all: []*domain.Project{first, second}}).WithRoadmapSummaries(summaries)
	items, err := svc.List(context.Background())
	require.NoError(t, err)
	require.Len(t, items, 2)
	assert.Equal(t, []shared.ID{first.ID(), second.ID()}, summaries.ids)
	assert.Equal(t, 1, summaries.calls)
	assert.Equal(t, first.ID().String(), items[0].ID)
	assert.Equal(t, second.ID().String(), items[1].ID)
	require.NotNil(t, items[0].Roadmap)
	assert.Equal(t, summaries.result[first.ID()], *items[0].Roadmap)
	require.NotNil(t, items[1].Roadmap)
	assert.Equal(t, RoadmapProgressDTO{}, items[1].Roadmap.Progress)
	assert.NotNil(t, items[1].Roadmap.InProgress)
	assert.Nil(t, items[1].Roadmap.LatestCompleted)

	encoded, err := json.Marshal(items[1])
	require.NoError(t, err)
	var body map[string]any
	require.NoError(t, json.Unmarshal(encoded, &body))
	roadmap := body["roadmap"].(map[string]any)
	assert.Equal(t, []any{}, roadmap["in_progress"])
	assert.Nil(t, roadmap["latest_completed"])

	encoded, err = json.Marshal(ToDTO(first))
	require.NoError(t, err)
	var detail map[string]any
	require.NoError(t, json.Unmarshal(encoded, &detail))
	assert.NotContains(t, detail, "roadmap", "独立详情不附带仅用于列表的摘要")
}

func TestListPageAttachesSummariesOnlyForCurrentPage(t *testing.T) {
	p := summaryProject(t, "Current page")
	q := shared.PageQuery{Page: 2, Limit: 2}
	repo := &listProjectRepository{page: shared.NewPageResult(q, []*domain.Project{p}, 7)}
	summaries := &roadmapSummaryStub{result: map[shared.ID]RoadmapSummaryDTO{
		p.ID(): {Progress: RoadmapProgressDTO{Planned: 1, Total: 1}},
	}}
	page, err := NewService(repo).WithRoadmapSummaries(summaries).ListPage(context.Background(), q)
	require.NoError(t, err)
	assert.Equal(t, q, repo.query)
	assert.Equal(t, q.Page, page.Page)
	assert.Equal(t, q.Limit, page.Limit)
	assert.Equal(t, int64(7), page.Total)
	require.Len(t, page.Items, 1)
	assert.Equal(t, []shared.ID{p.ID()}, summaries.ids)
	assert.Equal(t, 1, summaries.calls)
	require.NotNil(t, page.Items[0].Roadmap)
	assert.Equal(t, 1, page.Items[0].Roadmap.Progress.Total)
}

func TestProjectListsSkipSummaryQueryWhenEmpty(t *testing.T) {
	summaries := &roadmapSummaryStub{}
	svc := NewService(&listProjectRepository{}).WithRoadmapSummaries(summaries)
	items, err := svc.List(context.Background())
	require.NoError(t, err)
	assert.NotNil(t, items)
	assert.Empty(t, items)
	page, err := svc.ListPage(context.Background(), shared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	assert.NotNil(t, page.Items)
	assert.Empty(t, page.Items)
	assert.Zero(t, summaries.calls)
}

func TestProjectListsPropagateQueryErrors(t *testing.T) {
	queryErr := errors.New("query unavailable")
	for _, summaryFails := range []bool{false, true} {
		p := summaryProject(t, "Project")
		repo := &listProjectRepository{all: []*domain.Project{p},
			page: shared.NewPageResult(shared.PageQuery{Page: 1, Limit: 20}, []*domain.Project{p}, 1)}
		summaries := &roadmapSummaryStub{}
		if summaryFails {
			summaries.err = queryErr
		} else {
			repo.err = queryErr
		}
		svc := NewService(repo).WithRoadmapSummaries(summaries)
		items, err := svc.List(context.Background())
		assert.ErrorIs(t, err, queryErr)
		assert.Nil(t, items)
		page, err := svc.ListPage(context.Background(), shared.PageQuery{Page: 1, Limit: 20})
		assert.ErrorIs(t, err, queryErr)
		assert.Empty(t, page.Items)
		if summaryFails {
			assert.Equal(t, 2, summaries.calls)
		} else {
			assert.Zero(t, summaries.calls)
		}
	}
}

type releaseSummaryStub struct {
	result map[string]domainreleases.PublicSummary
	calls  int
}

func (s *releaseSummaryStub) ReadSummaries(_ context.Context, _ []string) map[string]domainreleases.PublicSummary {
	s.calls++
	return s.result
}

func TestListAdminPageFiltersStatusAndAttachesReleasesOnRequest(t *testing.T) {
	bound, unbound := summaryProject(t, "Violet"), summaryProject(t, "Notes")
	require.NoError(t, bound.Update("Violet", "", "", "https://github.com/VOD-Studio/violet", ""))
	repo := &listProjectRepository{page: shared.NewPageResult(shared.PageQuery{Page: 1, Limit: 20}, []*domain.Project{bound, unbound}, 2)}
	releases := &releaseSummaryStub{result: map[string]domainreleases.PublicSummary{
		"https://github.com/VOD-Studio/violet": {TagName: "v2.0.0", PublishedAt: "2026-12-01T00:00:00Z", Count: 9},
	}}
	svc := NewService(repo).WithReleaseSummaries(releases)

	page, err := svc.ListPage(context.Background(), shared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	assert.Nil(t, page.Items[0].Release, "默认不读发布摘要")
	assert.Zero(t, releases.calls)

	page, err = svc.ListAdminPage(context.Background(), AdminPageQuery{Status: "stable", IncludeReleases: true}, shared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	assert.Equal(t, domain.StatusStable, repo.filter.Status)
	require.NotNil(t, page.Items[0].Release)
	assert.Equal(t, "v2.0.0", page.Items[0].Release.TagName)
	assert.Nil(t, page.Items[1].Release, "未绑仓库留空")

	_, err = svc.ListAdminPage(context.Background(), AdminPageQuery{Status: "shipped"}, shared.PageQuery{Page: 1, Limit: 20})
	require.Error(t, err)
}

type repoStarsStub struct {
	calls  int
	urls   []string
	result map[string]int
}

func (s *repoStarsStub) ReadStars(_ context.Context, urls []string) map[string]int {
	s.calls++
	s.urls = urls
	return s.result
}

func TestListAdminPageAttachesStarsOnRequest(t *testing.T) {
	bound, zero, missing, unbound := summaryProject(t, "Violet"), summaryProject(t, "Zero"), summaryProject(t, "Gone"), summaryProject(t, "Notes")
	require.NoError(t, bound.Update("Violet", "", "", "https://github.com/VOD-Studio/violet", ""))
	require.NoError(t, zero.Update("Zero", "", "", "https://github.com/acme/zero", ""))
	require.NoError(t, missing.Update("Gone", "", "", "https://github.com/acme/gone", ""))
	repo := &listProjectRepository{page: shared.NewPageResult(shared.PageQuery{Page: 1, Limit: 20}, []*domain.Project{bound, zero, missing, unbound}, 4)}
	stars := &repoStarsStub{result: map[string]int{"https://github.com/VOD-Studio/violet": 42, "https://github.com/acme/zero": 0}}
	svc := NewService(repo).WithRepoStars(stars)

	page, err := svc.ListAdminPage(context.Background(), AdminPageQuery{}, shared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	assert.Nil(t, page.Items[0].GithubStars, "默认不读星标")
	assert.Zero(t, stars.calls)

	page, err = svc.ListAdminPage(context.Background(), AdminPageQuery{IncludeStars: true}, shared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	assert.Equal(t, 1, stars.calls, "整页只读一次")
	assert.Len(t, stars.urls, 3, "未绑仓库的项目不参与读取")
	require.NotNil(t, page.Items[0].GithubStars)
	assert.Equal(t, 42, *page.Items[0].GithubStars)
	require.NotNil(t, page.Items[1].GithubStars, "零颗星照常返回")
	assert.Zero(t, *page.Items[1].GithubStars)
	assert.Nil(t, page.Items[2].GithubStars, "查不到留空")
	assert.Nil(t, page.Items[3].GithubStars, "未绑仓库留空")
}
