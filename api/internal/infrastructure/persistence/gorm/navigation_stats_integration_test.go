package gorm

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"violet-api/config"
	appperm "violet-api/internal/application/permission"
	appstats "violet-api/internal/application/stats"
	"violet-api/internal/domain/session"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/stats"
	infraauth "violet-api/internal/infrastructure/auth"
	"violet-api/internal/infrastructure/persistence/gorm/model"
	statshttp "violet-api/internal/interfaces/http/handler/stats"
	"violet-api/internal/interfaces/http/routing"
	"violet-api/internal/middleware"
)

func grantNavigationRole(t *testing.T, db *gorm.DB, name string, codes ...string) {
	t.Helper()
	role := model.Role{Name: name}
	require.NoError(t, db.Create(&role).Error)
	result := db.Exec(`INSERT INTO role_permissions (role_id, permission_id)
		SELECT ?, id FROM permissions WHERE code IN ?`, role.ID, codes)
	require.NoError(t, result.Error)
	require.EqualValues(t, len(codes), result.RowsAffected)
}

func TestNavigationStatsIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	owner, other, noDraft := preseedAuthor(t, db), preseedAuthor(t, db), preseedAuthor(t, db)
	grantNavigationRole(t, db, "nav_desk", "admin:access")
	grantNavigationRole(t, db, "nav_reviewer", "admin:access", "comment:view", "customemoji:manage", "post:update")
	grantNavigationRole(t, db, "nav_author", "admin:access", "post:view", "subscription:manage", "mcp:manage-tokens")
	grantNavigationRole(t, db, "nav_editor", "admin:access", "post:view", "post:update", "friendlink:view", "emoji:view")

	now := time.Now()
	makePost := func(author shared.ID, slug, status string, updated time.Time) model.Post {
		p := model.Post{ID: shared.NewID().UUID(), Slug: slug, Title: slug, Status: status, AuthorID: author.UUID(), UpdatedAt: updated}
		require.NoError(t, db.Create(&p).Error)
		return p
	}
	mine := makePost(owner, "my-new-draft", "draft", now.Add(-time.Hour))
	makePost(owner, "my-old-draft", "draft", now.Add(-2*time.Hour))
	theirs := makePost(other, "their-newer-draft", "draft", now)
	trashed := makePost(owner, "trashed-draft", "draft", now)
	require.NoError(t, db.Delete(&trashed).Error)
	published := makePost(owner, "published", "published", now)
	seedComment(t, db, published.ID, "pending")
	seedComment(t, db, published.ID, "pending")
	seedComment(t, db, published.ID, "approved")
	seedView(t, db, published.ID, now)
	seedView(t, db, published.ID, now.AddDate(0, 0, -1))
	seedFriendLink(t, db, "pending")
	require.NoError(t, db.Exec(`INSERT INTO subscriptions (id,user_id,feed_url,consecutive_failures) VALUES
		(gen_random_uuid(),?,'https://test.example/failed',3), (gen_random_uuid(),?,'https://test.example/ok',0)`, other.UUID(), owner.UUID()).Error)
	require.NoError(t, db.Exec(`INSERT INTO announcements (title,content,is_active,start_time,end_time) VALUES
		('live','x',true,NULL,NULL), ('disabled','x',false,NULL,NULL), ('future','x',true,now()+interval '1 day',NULL),
		('expired','x',true,NULL,now()-interval '1 day')`).Error)
	require.NoError(t, db.Exec(`INSERT INTO custom_emojis (owner_id,name,url,deleted_at) VALUES
		(?,'visible','/one',NULL),(?,'removed','/two',now())`, owner.UUID(), other.UUID()).Error)
	require.NoError(t, db.Exec(`INSERT INTO api_tokens (id,user_id,name,token_hash) VALUES
		(gen_random_uuid(),?,'mine','a'),(gen_random_uuid(),?,'other','b')`, owner.UUID(), other.UUID()).Error)

	router, login := newStatsIntegrationRouter(t, db)
	request := func(cookie *http.Cookie, section string, status int) appstats.NavigationDTO {
		t.Helper()
		// 客户端自称 root 或指定其他用户，不能影响会话鉴权与本人数据范围。
		req := httptest.NewRequest(http.MethodGet, "/stats/navigation?section="+url.QueryEscape(section)+"&role=superadmin&is_root=true&permission=post:update&user_id="+other.String(), nil)
		if cookie != nil {
			req.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		require.Equal(t, status, w.Code, w.Body.String())
		var envelope struct{ Data appstats.NavigationDTO }
		if status == http.StatusOK {
			require.NoError(t, json.Unmarshal(w.Body.Bytes(), &envelope))
			require.NotNil(t, envelope.Data.Counts)
			require.NotNil(t, envelope.Data.Pending)
		} else {
			require.NotContains(t, w.Body.String(), `"counts"`)
		}
		return envelope.Data
	}
	desk, reviewer := login(owner, "nav_desk", false), login(owner, "nav_reviewer", false)
	author, editor := login(owner, "nav_author", false), login(owner, "nav_editor", false)
	root := login(owner, "user", true)
	request(nil, "overview", 401)
	request(login(owner, "user", false), "overview", 403)
	request(desk, "", 400)
	request(desk, "unlisted", 400)
	home := request(desk, "overview", 200)
	require.Equal(t, map[stats.NavigationMetric]int64{stats.TodayViews: 1}, home.Counts)
	require.Empty(t, home.Pending)
	for _, section := range []string{"overview", "content", "interaction", "resources", "management"} {
		review := request(reviewer, section, 200)
		require.Equal(t, map[stats.NavigationSection]int64{stats.Interaction: 2}, review.Pending)
		require.Nil(t, review.Draft, "post:update 不能代替 post:view")
		switch section {
		case "overview":
			require.Equal(t, map[stats.NavigationMetric]int64{stats.TodayViews: 1, stats.Comments: 2}, review.Counts)
		case "interaction":
			require.Equal(t, map[stats.NavigationMetric]int64{stats.Comments: 2}, review.Counts)
		case "resources":
			require.Equal(t, map[stats.NavigationMetric]int64{stats.Emojis: 1}, review.Counts)
		default:
			require.Empty(t, review.Counts)
		}
	}
	content := request(author, "content", 200)
	require.Equal(t, map[stats.NavigationMetric]int64{stats.Posts: 4, stats.Subscriptions: 1}, content.Counts)
	require.Equal(t, map[stats.NavigationSection]int64{stats.Content: 1}, content.Pending)
	require.Equal(t, &stats.NavigationDraft{ID: mine.ID.String(), Title: mine.Title}, content.Draft)
	require.Nil(t, request(login(noDraft, "nav_author", false), "content", 200).Draft)
	require.Equal(t, content.Draft, request(editor, "content", 200).Draft)
	require.Equal(t, &stats.NavigationDraft{ID: theirs.ID.String(), Title: theirs.Title}, request(login(noDraft, "nav_editor", false), "content", 200).Draft)
	require.Equal(t, map[stats.NavigationMetric]int64{stats.Tokens: 1}, request(author, "management", 200).Counts)
	require.Equal(t, map[stats.NavigationMetric]int64{stats.Tokens: 0}, request(login(noDraft, "nav_author", false), "management", 200).Counts)

	require.Equal(t, map[stats.NavigationMetric]int64{stats.FriendLinks: 1}, request(editor, "interaction", 200).Counts)
	directory := request(editor, "resources", 200).Counts[stats.Emojis]
	require.Positive(t, directory)
	require.Equal(t, directory+1, request(root, "resources", 200).Counts[stats.Emojis])
	fullHome := request(root, "overview", 200)
	require.Equal(t, map[stats.NavigationSection]int64{stats.Interaction: 3, stats.Content: 1}, fullHome.Pending)
	require.Equal(t, map[stats.NavigationMetric]int64{stats.TodayViews: 1, stats.Comments: 2, stats.FriendLinks: 1, stats.Subscriptions: 1}, fullHome.Counts)
	require.Equal(t, int64(1), request(root, "interaction", 200).Counts[stats.Announcements])
	require.Contains(t, request(root, "content", 200).Counts, stats.Galleries)
	require.Contains(t, request(root, "management", 200).Counts, stats.Permissions)

	// 只有授权的投影才访问该表。读取故障必须报错，不许吞掉并返回全零。
	require.NoError(t, db.Exec("ALTER TABLE comments RENAME TO unavailable_comments").Error)
	request(desk, "overview", 200)
	request(reviewer, "overview", 500)
}

func newStatsIntegrationRouter(t *testing.T, db *gorm.DB) (http.Handler, func(shared.ID, string, bool) *http.Cookie) {
	t.Helper()
	now := time.Now()
	cache := miniredis.RunT(t)
	rdb := redis.NewClient(&redis.Options{Addr: cache.Addr()})
	t.Cleanup(func() { require.NoError(t, rdb.Close()) })
	sessions := infraauth.NewRedisSessionStore(rdb)
	cookies := config.CookieConfig{SessionName: "violet_session"}
	login := func(actor shared.ID, role string, root bool) *http.Cookie {
		s := session.Reconstruct(session.ID(shared.NewID().String()), actor.String(), "nav@example.com", role, root,
			session.CSRFToken("csrf"), now, now, now.Add(time.Hour))
		require.NoError(t, sessions.Create(context.Background(), s, time.Hour))
		return &http.Cookie{Name: cookies.SessionName, Value: string(s.ID())}
	}
	checker := appperm.NewChecker(NewRoleRepository(db), time.Minute)
	store := NewStatsStore(db)
	router := routing.NewAdminRouter(&routing.Deps{
		SessionAuth: middleware.SessionAuth(sessions, cookies, time.Hour), PermissionChecker: checker,
		Stats: statshttp.NewHandler(appstats.NewService(store), appstats.NewNavigationQuery(store, checker), appstats.NewOverviewQuery(store, checker)),
	})
	return router, login
}
