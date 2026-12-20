// Package subscription 提供 RSS 订阅管理（后台 admin）HTTP handler 测试。
//
// subscription.Handler 持有具体 *appsub.Service（非接口），无法直接注入 stub service。
// 故构造真实 appsub.Service，替换其依赖的 domainsubscription.SubscriptionRepository 为手写 stub。
package subscription

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appsub "violet-api/internal/application/subscription"
	domainshared "violet-api/internal/domain/shared"
	domainsubscription "violet-api/internal/domain/subscription"
	"violet-api/internal/middleware"
)

// stubSubRepo 手写 stub，实现 domainsubscription.SubscriptionRepository。
// 仅覆盖 List 用到的 FindPage；其余方法靠内嵌接口保持编译通过（测试不触碰）。
type stubSubRepo struct {
	domainsubscription.SubscriptionRepository
	subs            []*domainsubscription.Subscription
	total           int64
	findPageFilter  domainsubscription.ListFilter
	findPageQuery   domainshared.PageQuery
	findPageCalled  bool
}

func (s *stubSubRepo) FindPage(_ context.Context, filter domainsubscription.ListFilter, q domainshared.PageQuery) (domainshared.PageResult[*domainsubscription.Subscription], error) {
	s.findPageCalled = true
	s.findPageFilter = filter
	q = q.Normalize()
	s.findPageQuery = q
	return domainshared.NewPageResult(q, s.subs, s.total), nil
}

var _ domainsubscription.SubscriptionRepository = (*stubSubRepo)(nil)

func newSubHandler(repo *stubSubRepo) *Handler {
	return NewHandler(appsub.NewService(repo, nil, nil))
}

func newJSONRequest(method, target, body string) *http.Request {
	req := httptest.NewRequest(method, target, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	return req
}

// sampleSub 构造一个可预测的订阅实体供 toDTO 序列化断言。
func sampleSub(title string) *domainsubscription.Subscription {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	return domainsubscription.Reconstruct(
		domainshared.MustParseID("00000000-0000-0000-0000-000000000001"),
		domainshared.MustParseID("00000000-0000-0000-0000-000000000002"),
		domainsubscription.SourceTypeRSS,
		"https://hnrss.org/frontpage",
		title,
		"hourly",
		false, "",
		[]string{"tech"},
		domainsubscription.StatusActive,
		0, "",
		nil, nil, nil,
		now, now,
	)
}

// =====================================================================
// List —— 分页 + status 过滤透传给 service
// =====================================================================

func TestList_OK_ReturnsItemsAndEchoesPaging(t *testing.T) {
	repo := &stubSubRepo{
		subs:  []*domainsubscription.Subscription{sampleSub("Hacker News")},
		total: 1,
	}
	h := newSubHandler(repo)

	rr := httptest.NewRecorder()
	h.List(rr, httptest.NewRequest(http.MethodGet, "/admin/subscriptions?status=active&failing=true&page=2&limit=5", nil))

	require.Equal(t, http.StatusOK, rr.Code)

	var got struct {
		Data []appsub.SubscriptionDTO `json:"data"`
		Meta struct {
			Pagination struct {
				Page  int   `json:"page"`
				Limit int   `json:"limit"`
				Total int64 `json:"total"`
			} `json:"pagination"`
		} `json:"meta"`
	}
	require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &got))

	require.Len(t, got.Data, 1)
	assert.Equal(t, "Hacker News", got.Data[0].Title)
	assert.Equal(t, "active", got.Data[0].Status)
	assert.Equal(t, int64(1), got.Meta.Pagination.Total)
	assert.Equal(t, 2, got.Meta.Pagination.Page, "应回显钳制后的 page")
	assert.Equal(t, 5, got.Meta.Pagination.Limit, "应回显钳制后的 limit")

	// status/page/limit 应透传到 service（经 ParsePageQuery 钳制后到 repo）
	assert.True(t, repo.findPageCalled)
	assert.Equal(t, "active", repo.findPageFilter.Status)
	assert.True(t, repo.findPageFilter.FailingOnly)
	assert.Nil(t, repo.findPageFilter.UserID, "admin List 不按用户过滤")
	assert.Equal(t, 2, repo.findPageQuery.Page)
	assert.Equal(t, 5, repo.findPageQuery.Limit)
}

type stubImportStats struct{}

func (stubImportStats) ImportStats(_ context.Context, ids []domainshared.ID) (map[domainshared.ID]appsub.ImportStats, error) {
	out := make(map[domainshared.ID]appsub.ImportStats, len(ids))
	for _, id := range ids {
		out[id] = appsub.ImportStats{Drafts: 1, LatestDraftID: "post-1", LatestDraftTitle: "草稿标题"}
	}
	return out, nil
}

type stubPerm struct{ granted map[string]bool }

func (p stubPerm) HasPermission(role string, _ bool, codes ...string) bool {
	for _, c := range codes {
		if !p.granted[role+"|"+c] {
			return false
		}
	}
	return true
}

func TestList_LatestDraftNeedsPostView(t *testing.T) {
	perm := stubPerm{granted: map[string]bool{"editor|post:view": true}}
	list := func(role string) map[string]any {
		repo := &stubSubRepo{subs: []*domainsubscription.Subscription{sampleSub("HN")}, total: 1}
		svc := appsub.NewService(repo, nil, nil)
		svc.SetImportStats(stubImportStats{})
		h := NewHandler(svc).WithPermissions(perm)
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req = req.WithContext(context.WithValue(req.Context(), middleware.UserRoleKey, role))
		w := httptest.NewRecorder()
		h.List(w, req)
		require.Equal(t, http.StatusOK, w.Code)
		var body struct {
			Data []struct {
				Imports map[string]any `json:"imports"`
			} `json:"data"`
		}
		require.NoError(t, json.Unmarshal(w.Body.Bytes(), &body))
		require.Len(t, body.Data, 1)
		return body.Data[0].Imports
	}

	withView := list("editor")
	assert.Equal(t, "post-1", withView["latest_draft_id"])
	assert.Equal(t, "草稿标题", withView["latest_draft_title"])

	without := list("subscriber-admin")
	assert.EqualValues(t, 1, without["drafts"], "计数照常返回")
	assert.Equal(t, "", without["latest_draft_id"])
	assert.Equal(t, "", without["latest_draft_title"])
}

func TestList_ClampsMissingPagingToDefaults(t *testing.T) {
	repo := &stubSubRepo{subs: nil, total: 0}
	h := newSubHandler(repo)

	rr := httptest.NewRecorder()
	h.List(rr, httptest.NewRequest(http.MethodGet, "/admin/subscriptions", nil))

	require.Equal(t, http.StatusOK, rr.Code)

	var got struct {
		Meta struct {
			Pagination struct {
				Page  int `json:"page"`
				Limit int `json:"limit"`
			} `json:"pagination"`
		} `json:"meta"`
	}
	require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &got))
	assert.Equal(t, 1, got.Meta.Pagination.Page, "缺省 page 应钳制为 1")
	assert.Equal(t, 20, got.Meta.Pagination.Limit, "缺省 limit 应钳制为 20")

	assert.True(t, repo.findPageCalled)
	assert.Equal(t, 1, repo.findPageQuery.Page)
	assert.Equal(t, 20, repo.findPageQuery.Limit)
}

// =====================================================================
// Create —— 参数校验（空 body → 400，不触达 service）
// =====================================================================

func TestCreate_EmptyBody_Returns400(t *testing.T) {
	h := newSubHandler(&stubSubRepo{})

	rr := httptest.NewRecorder()
	h.Create(rr, newJSONRequest(http.MethodPost, "/admin/subscriptions", ""))

	assert.Equal(t, http.StatusBadRequest, rr.Code, "空 body 应 400")
}

func TestCreate_InvalidJSON_Returns400(t *testing.T) {
	h := newSubHandler(&stubSubRepo{})

	rr := httptest.NewRecorder()
	h.Create(rr, newJSONRequest(http.MethodPost, "/admin/subscriptions", "{broken"))

	assert.Equal(t, http.StatusBadRequest, rr.Code, "非法 JSON 应 400")
}

// =====================================================================
// Update —— 空 body → 400（不触达 service）
// =====================================================================

func TestUpdate_EmptyBody_Returns400(t *testing.T) {
	h := newSubHandler(&stubSubRepo{})

	rr := httptest.NewRecorder()
	h.Update(rr, newJSONRequest(http.MethodPut, "/admin/subscriptions/abc", ""))

	assert.Equal(t, http.StatusBadRequest, rr.Code, "空 body 应 400")
}


// =====================================================================
// Fetch —— 立即拉取，返回抓取报告
// =====================================================================

// fetchStubRepo 专供 Fetch 测试：FindByIDForSchedule 返回预置订阅，Save 记录。
type fetchStubRepo struct {
	domainsubscription.SubscriptionRepository
	mu    sync.Mutex
	sub   *domainsubscription.Subscription
	saved *domainsubscription.Subscription
}

func (s *fetchStubRepo) FindByIDForSchedule(_ context.Context, _ domainshared.ID) (*domainsubscription.Subscription, error) {
	return s.sub, nil
}

func (s *fetchStubRepo) Save(_ context.Context, sub *domainsubscription.Subscription) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.saved = sub
	return nil
}

func TestFetch_ReturnsReport(t *testing.T) {
	sub := sampleSub("源")
	repo := &fetchStubRepo{sub: sub}
	h := NewHandler(appsub.NewService(repo, nil, nil)) // 不注入 fetch deps → FetchOne 返回配置错误

	req := httptest.NewRequest(http.MethodPost, "/admin/subscriptions/"+sub.ID().String()+"/fetch", nil)
	req.SetPathValue("id", sub.ID().String())
	rr := httptest.NewRecorder()
	h.Fetch(rr, req)

	assert.Equal(t, http.StatusAccepted, rr.Code, "应返回 202（异步抓取，结果通过通知告知）")
	// FetchNow 在后台 goroutine 跑：即使 FetchOne 报配置错误，也会走状态机 + Save（repo 有记录）
	require.Eventually(t, func() bool {
		repo.mu.Lock()
		defer repo.mu.Unlock()
		return repo.saved != nil
	}, time.Second, 10*time.Millisecond, "FetchNow 应 Save 订阅状态")
}