package gorm

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/settings"
	"violet-api/internal/domain/stats"
)

func TestOverviewStatsIntegration(t *testing.T) {
	// 固定时钟，并选择与宿主机无关的数据库时区，验证窗口两端和月初口径。
	db := setupIntegrationDB(t).Begin()
	require.NoError(t, db.Error)
	t.Cleanup(func() { require.NoError(t, db.Rollback().Error) })
	require.NoError(t, db.Exec("SET LOCAL TIME ZONE 'Pacific/Kiritimati'").Error)
	actor := preseedAuthor(t, db)
	grantNavigationRole(t, db, "overview_desk", "admin:access")
	grantNavigationRole(t, db, "overview_reviewer", "admin:access", "comment:view")
	grantNavigationRole(t, db, "overview_editor", "admin:access", "post:view")
	// Checker 在首次鉴权时缓存整个角色表。直接入库的角色须在首次请求前建好。
	codes := []string{"post:view", "comment:view", "friendlink:view", "subscription:manage", "user:view"}
	partialRoles := make([]string, len(codes))
	for i := range codes {
		partialRoles[i] = "overview_partial_" + strconv.Itoa(i)
		grants := append([]string{"admin:access"}, slices.Delete(slices.Clone(codes), i, i+1)...)
		grantNavigationRole(t, db, partialRoles[i], grants...)
	}
	grantNavigationRole(t, db, "overview_full", append([]string{"admin:access"}, codes...)...)
	router, login := newStatsIntegrationRouter(t, db)
	request := func(path string, cookie *http.Cookie, status int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, path+"?role=superadmin&is_root=true&comments=true&posts=true", nil)
		if cookie != nil {
			req.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		require.Equal(t, status, w.Code, w.Body.String())
		return w
	}
	const path = "/stats/overview"
	get := func(cookie *http.Cookie) (stats.OverviewStats, string) {
		t.Helper()
		w := request(path, cookie, 200)
		require.Equal(t, "private, no-store", w.Header().Get("Cache-Control"))
		var envelope struct{ Data stats.OverviewStats }
		require.NoError(t, json.Unmarshal(w.Body.Bytes(), &envelope))
		return envelope.Data, w.Body.String()
	}
	desk := login(actor, "overview_desk", false)
	reviewer := login(actor, "overview_reviewer", false)
	editor := login(actor, "overview_editor", false)
	root := login(actor, "user", true)
	request(path, nil, 401)
	request(path, login(actor, "user", false), 403)

	empty, body := get(root)
	require.NotContains(t, body, `"view_goal"`)
	require.NotNil(t, empty.Posts)
	require.Equal(t, []stats.OverviewTopPost{}, empty.Posts.Top)
	require.Len(t, empty.Days, 60)
	var databaseDate string
	require.NoError(t, db.Raw("SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD')").Row().Scan(&databaseDate))
	require.Equal(t, databaseDate, empty.Today)
	today, err := time.Parse(time.DateOnly, databaseDate)
	require.NoError(t, err)
	for i, day := range empty.Days {
		require.Equal(t, today.AddDate(0, 0, i-59).Format(time.DateOnly), day.Date)
		require.Zero(t, day.Views)
		require.Zero(t, day.Published)
		require.Equal(t, []string{}, day.Titles)
		require.NotNil(t, day.Comments)
		require.Zero(t, *day.Comments)
	}

	require.NoError(t, db.Exec(`INSERT INTO posts
		(title,slug,status,view_count,author_id,content_md,content_html,created_at,published_at,scheduled_at,deleted_at)
		SELECT title,title,status,views,?,'','',
			CASE WHEN status IN ('draft','scheduled') THEN CURRENT_TIMESTAMP ELSE date_trunc('month',CURRENT_TIMESTAMP) - interval '1 second' END,
			CASE WHEN status='published' THEN CURRENT_TIMESTAMP END,
			CASE WHEN status='scheduled' THEN CURRENT_TIMESTAMP + interval '1 day' END,
			CASE WHEN title='trashed' THEN CURRENT_TIMESTAMP END
		FROM (VALUES ('a','published',100),('b','published',35),('c','published',22),('d','published',7),('e','published',0),
			('secret-draft','draft',900),('secret-scheduled','scheduled',800),('archived','archived',700),('trashed','published',600))
		AS p(title,status,views)`, actor.UUID()).Error)
	require.NoError(t, db.Exec(`INSERT INTO post_views (post_id, created_at)
		SELECT p.id, t FROM posts p, (VALUES
			(CURRENT_DATE - interval '59 days 1 microsecond'),(CURRENT_DATE - interval '59 days'),
			(CURRENT_DATE - interval '1 microsecond'),(CURRENT_DATE::timestamp),(CURRENT_DATE + interval '1 day')) moments(t)
		WHERE p.slug='a'`).Error)
	require.NoError(t, db.Exec(`INSERT INTO comments (post_id,path,author_name,body,status,created_at)
		SELECT p.id,'/','anon','body',state,CURRENT_DATE FROM posts p, (VALUES ('pending'),('approved')) comments(state)
		WHERE p.slug='a'`).Error)
	require.NoError(t, db.Exec(`INSERT INTO publication_entries(kind,source_id,route_key,title,published_at)
		SELECT kind, gen_random_uuid(), title, title, CURRENT_DATE - interval '1 day' + hour * interval '1 hour'
		FROM (VALUES ('gallery','first',0),('article','second',1),('note','third',2),('gallery','fourth',3)) entries(kind,title,hour)`).Error)

	setGoal := func(value string) {
		t.Helper()
		require.NoError(t, db.Exec(`INSERT INTO site_settings(key,value) VALUES (?,?)
			ON CONFLICT (key) DO UPDATE SET value=excluded.value`, settings.OverviewViewGoalKey, value).Error)
	}
	for _, disabled := range []string{"", "0"} {
		setGoal(disabled)
		_, body := get(desk)
		require.NotContains(t, body, `"view_goal"`)
	}
	setGoal("500")
	overview, body := get(desk)
	require.NotContains(t, body, `"posts"`)
	require.NotContains(t, body, `"comments"`)
	require.NotContains(t, body, "secret-")
	require.EqualValues(t, 164, overview.TotalViews)
	require.NotNil(t, overview.ViewGoal)
	require.EqualValues(t, 500, *overview.ViewGoal)
	require.EqualValues(t, 1, overview.Days[0].Views)
	require.EqualValues(t, 1, overview.Days[58].Views)
	require.EqualValues(t, 1, overview.Days[59].Views)
	require.EqualValues(t, 4, overview.Days[58].Published)
	require.Equal(t, []string{"图集 · fourth", "手记 · third", "文章 · second"}, overview.Days[58].Titles)

	review, body := get(reviewer)
	require.NotContains(t, body, `"posts"`)
	require.NotNil(t, review.Days[59].Comments)
	require.EqualValues(t, 2, *review.Days[59].Comments)
	edit, body := get(editor)
	require.NotContains(t, body, `"comments"`)
	require.NotContains(t, body, "secret-")
	p := edit.Posts
	require.NotNil(t, p)
	require.EqualValues(t, 8, p.Total)
	require.EqualValues(t, 1, p.Draft)
	require.EqualValues(t, 1, p.Scheduled)
	require.EqualValues(t, 5, p.Published)
	require.EqualValues(t, 2, p.MonthNew)
	require.Len(t, p.Top, 3)
	for i, title := range []string{"a", "b", "c"} {
		require.NotEmpty(t, p.Top[i].ID)
		require.Equal(t, title, p.Top[i].Title)
		require.Equal(t, title, p.Top[i].Slug)
	}
	require.Equal(t, []int64{100, 35, 22}, []int64{p.Top[0].Views, p.Top[1].Views, p.Top[2].Views})
	require.Equal(t, overview.TotalViews, edit.TotalViews)

	// 旧固定字段集只能整体授权，缺少任一来源都不能读取。
	for _, role := range partialRoles {
		cookie := login(actor, role, false)
		request(path, cookie, 200) // 同一会话确实通过 admin:access，不会在入口偶然得到 403。
		request("/stats", cookie, 403)
	}
	request("/stats", login(actor, "overview_full", false), 200)

	// 真实读故障不吞成零；未授权的投影甚至不依赖故障表。
	require.NoError(t, db.Exec("ALTER TABLE comments RENAME TO unavailable_comments").Error)
	get(desk)
	require.NotContains(t, request(path, reviewer, 500).Body.String(), `"days"`)
}
