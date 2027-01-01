package mofubot

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	domain "violet-api/internal/domain/mofubot"
	"violet-api/internal/domain/shared"
)

type memoryStore struct {
	mu            sync.Mutex
	grants        map[string]domain.Grant
	confirmations map[string]domain.Confirmation
}

func (m *memoryStore) SaveGrant(_ context.Context, g domain.Grant, _ time.Duration) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.grants[g.ID] = g
	return nil
}

func (m *memoryStore) Grant(_ context.Context, id string) (*domain.Grant, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if g, ok := m.grants[id]; ok {
		return &g, nil
	}
	return nil, nil
}

func (m *memoryStore) UserGrants(_ context.Context, userID string) (grants []domain.Grant, _ error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, g := range m.grants {
		if g.UserID == userID {
			grants = append(grants, g)
		}
	}
	return grants, nil
}

func (m *memoryStore) DeleteGrants(_ context.Context, _ string, ids []string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, id := range ids {
		delete(m.grants, id)
	}
	return nil
}

func (m *memoryStore) SaveConfirmation(_ context.Context, c domain.Confirmation, _ time.Duration) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.confirmations[c.ID] = c
	return nil
}

func (m *memoryStore) Confirmation(_ context.Context, id string) (*domain.Confirmation, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if c, ok := m.confirmations[id]; ok {
		return &c, nil
	}
	return nil, nil
}

func (m *memoryStore) ClaimConfirmation(_ context.Context, id string) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	_, ok := m.confirmations[id]
	delete(m.confirmations, id)
	return ok, nil
}

// fakeSite 记录收到的请求，并按“方法 路径”返回预设响应。
type fakeSite struct {
	mu        sync.Mutex
	responses map[string]Response
	requests  []Request
}

func (f *fakeSite) Do(_ context.Context, req Request) (*Response, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.requests = append(f.requests, req)
	if r, ok := f.responses[req.Method+" "+req.Path]; ok {
		return &r, nil
	}
	return &Response{Status: 404, Body: []byte(`{"error":"NOT_FOUND","message":"不存在"}`)}, nil
}

type fakeBot struct {
	finished  chan Result
	policy    ChatPolicy
	policyErr error
	// down 是接下来有几次收不到结果。
	down     int
	have     map[string]string
	pushed   []Document
	chat     []Incoming
	asked    []CommandsRequest
	revoked  []string
	releases [][]Release
	songs    []SongResult
	grants   []GrantsResult
	rooms    []RoomResult
}

func (f *fakeBot) Connect(context.Context, Site, []domain.Function) (string, error) {
	return "site_1", nil
}

func (f *fakeBot) Reconcile(_ context.Context, revisions map[string]string) (missing []string, _ error) {
	for id, revision := range revisions {
		if f.have[id] != revision {
			missing = append(missing, id)
		}
	}
	f.have = revisions
	return missing, nil
}

func (f *fakeBot) Push(_ context.Context, docs []Document) error {
	f.pushed = append(f.pushed, docs...)
	return nil
}

func (f *fakeBot) SetReleases(_ context.Context, list []Release) error {
	f.releases = append(f.releases, list)
	return nil
}

func (f *fakeBot) RevokeIdentities(_ context.Context, ids []string) error {
	f.revoked = append(f.revoked, ids...)
	return nil
}
func (f *fakeBot) Poll(context.Context) ([]Event, error) { return nil, nil }
func (f *fakeBot) ChatPolicy(context.Context) (ChatPolicy, error) {
	return f.policy, f.policyErr
}

func (f *fakeBot) LinkChannels(_ context.Context, userID string) ([]LinkChannel, error) {
	return []LinkChannel{{ID: "pf_1", Name: userID}}, nil
}
func (f *fakeBot) StartLink(_ context.Context, user User, channel string) (*LinkStarted, error) {
	return &LinkStarted{Text: channel + " " + user.Name}, nil
}
func (f *fakeBot) RemoveLink(context.Context, string, string, string) error { return nil }

func (f *fakeBot) ChatCommands(_ context.Context, in CommandsRequest) ([]appchat.BotCommand, error) {
	f.asked = append(f.asked, in)
	return []appchat.BotCommand{{Name: "roll", Source: "百宝箱"}}, nil
}
func (f *fakeBot) Chat(_ context.Context, in Incoming) error { f.chat = append(f.chat, in); return nil }
func (f *fakeBot) Finish(_ context.Context, _ string, r Result) error {
	if f.down > 0 {
		f.down--
		return errors.New("MofuBot 正在重启")
	}
	f.finished <- r
	return nil
}

func (f *fakeBot) FinishSong(_ context.Context, _ string, r SongResult) error {
	f.songs = append(f.songs, r)
	return nil
}

func (f *fakeBot) FinishGrants(ctx context.Context, _ string, r GrantsResult) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	f.grants = append(f.grants, r)
	return nil
}

func (f *fakeBot) FinishRoom(ctx context.Context, _ string, r RoomResult) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	f.rooms = append(f.rooms, r)
	return nil
}

func setup(t *testing.T) (*Service, *fakeSite, *fakeBot) {
	t.Helper()
	site := &fakeSite{responses: map[string]Response{
		"GET /posts/7":    {Status: 200, Body: []byte(`{"data":{"title":"旧文","content_html":"<p>正文</p>","cover":null}}`)},
		"DELETE /posts/7": {Status: 200},
		"GET /me":         {Status: 200, Body: []byte(`{"data":{"id":9007199254740993}}`)},
	}}
	bot := &fakeBot{finished: make(chan Result, 4)}
	catalog := []domain.Function{
		{Name: "get_post", Title: "读文章", Group: "文章", Access: domain.AccessPublic, Method: "GET", Path: "/posts/{id}", PathParams: []string{"id"}, QueryParams: []string{"q"}},
		{Name: "delete_post", Title: "删除文章", Access: domain.AccessDanger, Method: "DELETE", Path: "/posts/{id}", PathParams: []string{"id"}, Labels: map[string]string{"id": "编号"}},
		{Name: "me", Title: "我", Access: domain.AccessRead, Method: "GET", Path: "/me"},
		{Name: "open_page", Access: domain.AccessPage},
	}
	store := &memoryStore{grants: map[string]domain.Grant{}, confirmations: map[string]domain.Confirmation{}}
	return NewService(Config{Secret: []byte("secret")}, bot, store, site, catalog), site, bot
}

func call(function, args, identity string) Call {
	return Call{ID: "call_1", Function: function, Arguments: json.RawMessage(args), Identity: identity, ExpiresAt: time.Now().Add(time.Minute)}
}

func TestExecuteUsesTheUsersOwnSession(t *testing.T) {
	s, site, _ := setup(t)
	ctx := t.Context()
	require.Equal(t, "login_required", s.Execute(ctx, call("me", "{}", "")).Error.Code)

	token, err := s.SignIdentity(ctx, User{ID: "u1", Name: "小满"}, "session-secret", "1.2.3.4", "Firefox")
	require.NoError(t, err)
	require.NotContains(t, token, "session-secret")
	r := s.Execute(ctx, call("me", "{}", token))
	require.Equal(t, "ok", r.Status)
	require.JSONEq(t, `{"data":{"id":9007199254740993}}`, string(r.Content), "大整数不能丢失精度")
	require.Equal(t, "session-secret", site.requests[0].SessionID)
	require.Equal(t, "1.2.3.4", site.requests[0].ClientIP)
	require.Contains(t, site.requests[0].UserAgent, "MofuBot")

	forged := token[:len(token)-4] + "AAAA"
	require.Equal(t, "invalid_identity", s.Execute(ctx, call("me", "{}", forged)).Error.Code)
	other := NewService(Config{Secret: []byte("another")}, nil, s.store, nil, nil)
	stolen, err := other.SignIdentity(ctx, User{ID: "u1"}, "x", "", "")
	require.NoError(t, err)
	require.Equal(t, "invalid_identity", s.Execute(ctx, call("me", "{}", stolen)).Error.Code)
	s.now = func() time.Time { return time.Now().Add(identityTTL + time.Second) }
	require.Equal(t, "invalid_identity", s.Execute(ctx, call("me", "{}", token)).Error.Code)
}

func TestEndedSessionRevokesItsIdentities(t *testing.T) {
	s, _, bot := setup(t)
	ctx := t.Context()
	sign := func(user, session string) (string, string) {
		token, err := s.SignIdentity(ctx, User{ID: user}, session, "", "")
		require.NoError(t, err)
		claims, err := s.signer.verify(token, time.Now())
		require.NoError(t, err)
		return token, claims.ID
	}
	phone, phoneID := sign("u1", "phone")
	laptop, _ := sign("u1", "laptop")
	sign("u2", "other")

	require.NoError(t, s.revoke(ctx, "u1", []string{"phone"}))
	require.Equal(t, []string{phoneID}, bot.revoked, "只撤销结束的会话")
	require.Equal(t, "invalid_identity", s.Execute(ctx, call("me", "{}", phone)).Error.Code)
	require.Equal(t, "ok", s.Execute(ctx, call("me", "{}", laptop)).Status)
	require.NoError(t, s.revoke(ctx, "u1", []string{"phone"}))
	require.Len(t, bot.revoked, 1)
}

func TestExecuteRejectsUnexpectedArguments(t *testing.T) {
	s, site, _ := setup(t)
	for _, args := range []string{`{}`, `{"id":".."}`, `{"id":""}`, `{"id":"7","extra":1}`, `[]`} {
		require.Equal(t, "invalid_arguments", s.Execute(t.Context(), call("get_post", args, "")).Error.Code, args)
	}
	require.Equal(t, "unknown_function", s.Execute(t.Context(), call("open_page", `{}`, "")).Error.Code)
	require.Empty(t, site.requests)
	s.Execute(t.Context(), call("get_post", `{"id":"a/../b?x=1"}`, ""))
	require.Equal(t, "/posts/a%2F..%2Fb%3Fx=1", site.requests[0].Path)
	r := s.Execute(t.Context(), call("get_post", `{"id":7}`, ""))
	require.JSONEq(t, `{"data":{"title":"旧文","content":"正文"}}`, string(r.Content))
}

func TestConfirmation(t *testing.T) {
	s, site, bot := setup(t)
	ctx := t.Context()
	token, err := s.SignIdentity(ctx, User{ID: "u1"}, "old-session", "", "")
	require.NoError(t, err)
	ask := func() *ResultConfirmation {
		r := s.Execute(ctx, call("delete_post", `{"id":"7"}`, token))
		require.Equal(t, "confirmation_required", r.Status)
		return r.Confirmation
	}
	c := ask()
	require.True(t, c.Danger)
	require.Equal(t, []Detail{{Label: "对象", Value: "文章：旧文"}, {Label: "编号", Value: "7"}}, c.Details)
	for _, req := range site.requests {
		require.Equal(t, "GET", req.Method, "确认之前不能执行")
	}

	_, ok, err := s.Decide(ctx, c.ID, true, "u2", "s2", "", "")
	require.NoError(t, err)
	require.False(t, ok, "其他用户不能代为确认")

	var wg sync.WaitGroup
	var mu sync.Mutex
	accepted := 0
	for range 5 {
		wg.Go(func() {
			if _, ok, _ := s.Decide(ctx, c.ID, true, "u1", "new-session", "", ""); ok {
				mu.Lock()
				accepted++
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	require.Equal(t, 1, accepted, "一次确认只能使用一次")
	require.Equal(t, "ok", (<-bot.finished).Status)
	last := site.requests[len(site.requests)-1]
	require.Equal(t, "DELETE", last.Method)
	require.Equal(t, "new-session", last.SessionID)

	c, before := ask(), len(site.requests)
	_, ok, err = s.Decide(ctx, c.ID, false, "u1", "s", "", "")
	require.NoError(t, err)
	require.True(t, ok)
	require.Equal(t, "rejected", (<-bot.finished).Status)
	require.Len(t, site.requests, before)

	c = ask()
	s.now = func() time.Time { return time.Now().Add(confirmationTTL + time.Second) }
	_, ok, _ = s.Decide(ctx, c.ID, true, "u1", "s", "", "")
	require.False(t, ok, "过期的确认不能使用")
}

func TestSiteOffersPublicEmojis(t *testing.T) {
	s, site, _ := setup(t)
	site.responses["GET /emojis"] = Response{Status: 200, Body: []byte(`{"data":[
		{"emojis":[{"token":"[doge]","url":"/a.png"},{"token":"[颜文字]","url":"","text_content":"(>_<)"}]},
		{"emojis":[{"token":"[doge]","url":"/b.png"},{"token":"[two words]","url":"/c.png"},{"token":"[笑哭]","url":"/d.png"}]}]}`)}
	emojis, err := s.emojis(t.Context())
	require.NoError(t, err)
	require.Equal(t, []string{"[doge]", "[笑哭]"}, emojis)
	for _, req := range site.requests {
		require.Empty(t, req.SessionID, "必须以访客身份读取")
	}
}

func TestSyncReadsOnlyPublicContent(t *testing.T) {
	s, site, bot := setup(t)
	empty := Response{Status: 200, Body: []byte(`{"data":[],"meta":{}}`)}
	for _, path := range []string{"/notes", "/diaries", "/series", "/galleries", "/projects", "/announcements", "/friend-links"} {
		site.responses["GET "+path] = empty
	}
	site.responses["GET /settings"] = Response{Status: 200, Body: []byte(`{"data":{"site_name":"小站","bio":"写点东西"}}`)}
	site.responses["GET /posts"] = Response{Status: 200, Body: []byte(`{"data":[{"id":"1","slug":"中文","title":"标题","updated_at":"2026-01-01T00:00:00Z","view_count":1}],"meta":{}}`)}
	site.responses["GET /posts/%E4%B8%AD%E6%96%87"] = Response{Status: 200, Body: []byte(`{"data":{"content_md":"正文"}}`)}
	site.responses["GET /tweets"] = Response{Status: 200, Body: []byte(`{"data":[{"id":"t1","content":"你好","author":{"username":"a"}},{"id":"t2","content":"藏","hidden":true,"author":{"username":"a"}}],"meta":{}}`)}

	require.NoError(t, s.Sync(t.Context()))
	ids := map[string]Document{}
	for _, d := range bot.pushed {
		ids[d.ID] = d
	}
	require.Len(t, ids, 3)
	require.Equal(t, "正文", ids["post:1"].Body)
	require.Equal(t, "/blog/%E4%B8%AD%E6%96%87", ids["post:1"].URL)
	require.NotContains(t, ids, "tweet:t2")
	for _, req := range site.requests {
		require.Empty(t, req.SessionID, "必须以访客身份读取")
	}

	// 浏览量变化不应触发重新推送。
	bot.pushed = nil
	site.responses["GET /posts"] = Response{Status: 200, Body: []byte(strings.Replace(string(site.responses["GET /posts"].Body), `"view_count":1`, `"view_count":2`, 1))}
	require.NoError(t, s.Sync(t.Context()))
	require.Empty(t, bot.pushed)

	have := bot.have
	for _, status := range []int{500, 404} {
		site.responses["GET /tweets"] = Response{Status: status}
		require.Error(t, s.Sync(t.Context()))
		require.Equal(t, have, bot.have, "读取失败时不能提交不完整的清单")
	}
}

func TestHTMLToText(t *testing.T) {
	require.Equal(t, "## 标题\n\n第一段 粗体 结束。\n\n- 一\n- 二\n\n```\na\n  b\n```", htmlToText(`<h2>标题</h2><p>第一段 <strong>粗体</strong> 结束。</p><ul><li><p>一</p></li><li>二</li></ul><pre><code>a
  b</code></pre><script>x</script>`))
}

func TestAnswerRoom(t *testing.T) {
	s, _, bot := setup(t)
	rooms, site, _, _ := roomSetup(t)
	s.WithRooms(rooms)
	alice := site.users[0].GetID()
	site.owner = alice
	site.kind = domainchat.ConversationRoom
	roomID := shared.NewID().String()

	// 已过期的核对请求直接忽略，不回传结果。
	s.answerRoom(t.Context(), RoomRequest{
		ID:        "expired",
		RoomID:    roomID,
		UserID:    alice.String(),
		ExpiresAt: time.Now().Add(-time.Second),
	})
	require.Empty(t, bot.rooms)

	// 轮询会话 ctx 取消时仍应完成本次核对并回传结果。
	canceled, cancel := context.WithCancel(t.Context())
	cancel()
	s.answerRoom(canceled, RoomRequest{
		ID:        "live",
		RoomID:    roomID,
		UserID:    alice.String(),
		ExpiresAt: time.Now().Add(5 * time.Second),
	})
	require.Equal(t, []RoomResult{{Access: true, Manage: true, Name: "永无止境"}}, bot.rooms)
}

func (f *fakeBot) NextChat(context.Context, string, string) error { return nil }

func (f *fakeBot) StopChat(context.Context, string, string) error { return nil }

func (f *fakeBot) DecideChat(context.Context, string, ChatDecision) error { return nil }
