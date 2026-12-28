package mofubot

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/shared"
)

type fakeSites struct {
	*fakePeers
	grants         map[string]PeerGrants
	broken         map[string]error
	room           shared.ID
	inRoom         bool
	withdrawn      []string
	sharedRooms    map[string][]GrantRoom
	roomGrants     map[shared.ID]PeerGrants
	roomError      error
	cards          map[string]appchat.FederationCard
	roomQueries    []shared.ID
	withdrawnRooms []shared.ID
	releases       []testRelease
	releaseErr     error
}

func (f *fakeSites) Sites(context.Context) ([]string, error) {
	return []string{"far.example", "old.example", "slow.example"}, nil
}
func (f *fakeSites) SiteGrants(_ context.Context, site string, _ shared.ID) (PeerGrants, error) {
	return f.grants[site], f.broken[site]
}
func (f *fakeSites) WithdrawGrants(ctx context.Context, site string, _ shared.ID) error {
	f.withdrawn = append(f.withdrawn, site)
	return ctx.Err()
}
func (f *fakeSites) SharedRoom(context.Context, string, shared.ID) (shared.ID, bool, error) {
	return f.room, f.inRoom, nil
}
func (f *fakeSites) SharedRooms(context.Context, []string, shared.ID, int) (map[string][]GrantRoom, error) {
	return f.sharedRooms, nil
}
func (f *fakeSites) GrantCard(_ context.Context, card string, _ shared.ID) (*appchat.FederationCard, error) {
	if c, ok := f.cards[card]; ok {
		return &c, nil
	}
	return nil, nil
}
func (f *fakeSites) HasSharedRoom(_ context.Context, site string, room, _ shared.ID) (bool, error) {
	return slices.ContainsFunc(f.sharedRooms[site], func(r GrantRoom) bool { return r.ID == room.String() }), nil
}
func (f *fakeSites) Grants(_ context.Context, room, _ shared.ID) (PeerGrants, error) {
	f.roomQueries = append(f.roomQueries, room)
	return f.roomGrants[room], f.roomError
}
func (f *fakeSites) WithdrawRoomGrants(ctx context.Context, room, _ shared.ID) error {
	f.withdrawnRooms = append(f.withdrawnRooms, room)
	return ctx.Err()
}

type testRelease struct {
	site      string
	room, bot shared.ID
	functions []string
}

func (f *fakeSites) ReleaseGrants(_ context.Context, site string, room, bot shared.ID, functions []string) (PeerGrants, error) {
	f.releases = append(f.releases, testRelease{site, room, bot, functions})
	return PeerGrants{}, f.releaseErr
}

// 管理员在 MofuBot 后台查看、申请和撤回自动账号在其他站点的权限。
func TestManageGrants(t *testing.T) {
	s, _, _ := setup(t)
	rooms, _, bot, _ := roomSetup(t)
	s.WithRooms(rooms)
	s.client = bot
	now := time.Now()
	expiry, lapsed := now.Add(7*24*time.Hour), now.Add(-time.Hour)
	functions := []PeerFunction{
		peerFunction("message.redact", v1.FunctionRiskWrite, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin, nil),
		peerFunction("member.kick", v1.FunctionRiskDanger, v1.FunctionScopeRoom, v1.FunctionAskLocalAdmin, nil),
		peerFunction("room.pins", v1.FunctionRiskWrite, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin, nil),
		peerFunction("post.create", v1.FunctionRiskWrite, v1.FunctionScopeSite, v1.FunctionAskLocalAdmin, nil),
	}
	sites := &fakeSites{fakePeers: &fakePeers{}, room: shared.NewID(), inRoom: true, grants: map[string]PeerGrants{"far.example": {
		Functions: functions,
		Granted:   []PeerGranted{{Name: "message.redact"}, {Name: "post.create", ExpiresAt: &expiry}, {Name: "member.kick", ExpiresAt: &lapsed}},
		Request:   &PeerTicket{Status: "pending", Functions: []string{"member.kick", "room.pins"}, Reason: "帮忙", CreatedAt: now.Add(-15 * 24 * time.Hour), ExpiresAt: now.Add(-24 * time.Hour)},
	}}, broken: map[string]error{
		"old.example": appchat.FederationError{Status: http.StatusConflict}, "slow.example": errors.New("超时"),
	}}
	rooms.WithPeers(sites, nil).WithPeerSites(sites)
	ask := func(want GrantsRequest) GrantsResult {
		t.Helper()
		want.ID, want.ExpiresAt = "grants_1", now.Add(time.Minute)
		s.answerGrants(t.Context(), want)
		return bot.grants[len(bot.grants)-1]
	}

	list := ask(GrantsRequest{Action: "list"})
	require.Nil(t, list.Error)
	require.Len(t, list.Sites, 3)
	far := list.Sites[0]
	assert.Equal(t, []GrantFunction{
		{Name: "message.redact", Title: "标题 message.redact", Ask: "room_admin", Granted: true, Permanent: true},
		{Name: "member.kick", Title: "标题 member.kick", Ask: "local_admin", Confirm: true, ExpiresAt: &lapsed},
		{Name: "room.pins", Title: "标题 room.pins", Ask: "room_admin"},
		{Name: "post.create", Title: "标题 post.create", Ask: "local_admin", SiteOnly: true, Granted: true, ExpiresAt: &expiry},
	}, far.Functions, "后台透传目录；生效、失效和无期限授权分开展示")
	assert.Equal(t, "expired", far.Request.Status, "过了期限的申请不再算等答复")
	assert.Equal(t, []string{"member.kick", "room.pins"}, far.Request.Functions)
	assert.Contains(t, list.Sites[1].Problem, "还不支持")
	assert.NotEmpty(t, list.Sites[2].Problem, "一个站点查不到，不影响其他站点")
	assert.Nil(t, list.Sites[2].Functions, "查询失败不能显示为对端明确关闭全部功能")

	require.Nil(t, ask(GrantsRequest{Action: "request", Site: "far.example", Functions: []string{"member.kick"}, Reason: "帮忙管管广告"}).Error)
	assert.Equal(t, []PeerGrantRequest{{Scope: "site", Functions: []string{"member.kick"}, Reason: "帮忙管管广告"}}, sites.asked)
	require.Nil(t, ask(GrantsRequest{Action: "request", Site: "far.example", All: true}).Error)
	assert.Equal(t, PeerGrantRequest{Scope: "site", Functions: []string{"message.redact", "member.kick", "room.pins", "post.create"}}, sites.asked[1],
		"全选也只申请后台展示的功能")

	refused := func(code string, want GrantsRequest) {
		t.Helper()
		result := ask(want)
		require.NotNil(t, result.Error)
		assert.Equal(t, code, result.Error.Code)
	}
	refused("not_found", GrantsRequest{Action: "request", Site: "stranger.example", All: true})
	refused("invalid_arguments", GrantsRequest{Action: "request", Site: "far.example", Functions: []string{"missing.function"}})
	refused("invalid_arguments", GrantsRequest{Action: "request", Site: "far.example"})
	refused("unavailable", GrantsRequest{Action: "request", Site: "old.example", All: true})
	sites.inRoom = false
	refused("no_shared_room", GrantsRequest{Action: "request", Site: "far.example", All: true})
	sites.inRoom = true
	denied := appchat.FederationError{Status: http.StatusForbidden, Code: "PERMISSION_DENIED"}
	wantAll := GrantsRequest{Action: "request", Site: "far.example", All: true}
	sites.broken[wantAll.Site] = denied
	lookupFailure := ask(wantAll)
	require.NotNil(t, lookupFailure.Error)
	assert.Contains(t, lookupFailure.Error.Message, "未发送申请")
	delete(sites.broken, wantAll.Site)
	sites.err = denied
	writeFailure := ask(wantAll)
	require.NotNil(t, writeFailure.Error)
	assert.Contains(t, writeFailure.Error.Message, "不允许发送")
	sites.err = appchat.FederationError{Status: http.StatusTooManyRequests}
	refused("rate_limited", GrantsRequest{Action: "request", Site: "far.example", All: true})
	sites.grants["far.example"].Request.ExpiresAt = now.Add(time.Hour)
	refused("already_asked", GrantsRequest{Action: "request", Site: "far.example", All: true})

	require.Nil(t, ask(GrantsRequest{Action: "withdraw", Site: "far.example"}).Error)
	assert.Equal(t, []string{"far.example"}, sites.withdrawn)

	closed, cancel := context.WithCancel(t.Context())
	cancel()
	sent := len(bot.grants)
	s.answerGrants(closed, GrantsRequest{ID: "grants_2", Action: "withdraw", Site: "far.example", ExpiresAt: now.Add(time.Minute)})
	require.Len(t, bot.grants, sent+1, "连接断了也要把结果送回去")
	assert.Nil(t, bot.grants[sent].Error)
}

func TestManageRoomGrants(t *testing.T) {
	s, _, _ := setup(t)
	rooms, _, bot, _ := roomSetup(t)
	s.WithRooms(rooms)
	s.client = bot
	now := time.Now()
	first, second, outsider := shared.NewID(), shared.NewID(), shared.NewID()
	firstRoom, secondRoom := GrantRoom{ID: first.String(), Name: "通知群"}, GrantRoom{ID: second.String(), Name: "旧站的群"}
	siteOnly := peerFunction("post.create", v1.FunctionRiskWrite, v1.FunctionScopeSite, v1.FunctionAskLocalAdmin, nil)
	roomOnly := peerFunction("message.redact", v1.FunctionRiskWrite, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin, nil)
	pending := func(name string) *PeerTicket {
		return &PeerTicket{Status: "pending", Functions: []string{name}, ExpiresAt: now.Add(time.Hour)}
	}
	sites := &fakeSites{
		fakePeers:   &fakePeers{},
		sharedRooms: map[string][]GrantRoom{"far.example": {firstRoom}, "old.example": {secondRoom}},
		grants:      map[string]PeerGrants{"far.example": {Functions: []PeerFunction{siteOnly}, Request: pending("post.create")}},
		roomGrants: map[shared.ID]PeerGrants{first: {
			Functions: []PeerFunction{roomOnly, siteOnly},
			Granted:   []PeerGranted{{Name: "post.create"}},
			Request:   pending("message.redact"),
		}},
	}
	rooms.WithPeers(sites, nil).WithPeerSites(sites)
	ask := func(want GrantsRequest) GrantsResult {
		t.Helper()
		want.ID, want.ExpiresAt = "grants_room", now.Add(time.Minute)
		s.answerGrants(t.Context(), want)
		return bot.grants[len(bot.grants)-1]
	}

	list := ask(GrantsRequest{Action: "list"})
	require.Nil(t, list.Error)
	require.Len(t, list.Sites, 3)
	assert.Equal(t, []GrantRoom{firstRoom}, list.Sites[0].Rooms)
	assert.Equal(t, []GrantRoom{secondRoom}, list.Sites[1].Rooms)
	assert.Equal(t, []string{"post.create"}, list.Sites[0].Request.Functions)
	assert.Empty(t, sites.roomQueries, "列出站点不能挨个向群主站点查权限")

	room := ask(GrantsRequest{Action: "room", Site: "far.example", RoomID: first.String()})
	require.Nil(t, room.Error)
	require.Len(t, room.Sites, 1)
	got := room.Sites[0]
	assert.Equal(t, "far.example", got.ID)
	assert.Equal(t, "far.example", got.Name)
	assert.Equal(t, first.String(), got.RoomID)
	require.NotNil(t, got.Request)
	assert.Equal(t, []string{"message.redact"}, got.Request.Functions, "群申请不能用全站申请兜底")
	assert.Equal(t, []GrantFunction{
		{Name: "message.redact", Title: "标题 message.redact", Ask: "room_admin"},
		{Name: "post.create", Title: "标题 post.create", Ask: "local_admin", SiteOnly: true, Granted: true, Permanent: true},
	}, got.Functions, "群查询也应显示该群实际可用的全站授权")

	for _, action := range []string{"room", "withdraw_room"} {
		for _, test := range []struct{ id, code string }{
			{"", "invalid_arguments"}, {second.String(), "no_shared_room"}, {outsider.String(), "no_shared_room"},
		} {
			result := ask(GrantsRequest{Action: action, Site: "far.example", RoomID: test.id})
			require.NotNil(t, result.Error)
			assert.Equal(t, test.code, result.Error.Code)
		}
	}
	assert.Equal(t, []shared.ID{first}, sites.roomQueries)
	assert.Empty(t, sites.withdrawnRooms)

	sites.roomError = errors.New("private sidecar error")
	result := ask(GrantsRequest{Action: "room", Site: "far.example", RoomID: first.String()})
	require.Nil(t, result.Error)
	require.Len(t, result.Sites, 1)
	assert.NotEmpty(t, result.Sites[0].Problem)
	assert.NotContains(t, result.Sites[0].Problem, "private sidecar error")
	assert.Equal(t, first.String(), result.Sites[0].RoomID)
	assert.Empty(t, result.Sites[0].Functions, "群查询失败不显示全站权限")
	assert.Nil(t, result.Sites[0].Request)

	rejectedAt := now.Add(-time.Hour).UTC()
	sites.roomError = nil
	sites.roomGrants[first].Request.Status, sites.roomGrants[first].Request.CardID = "rejected", "card-1"
	sites.cards = map[string]appchat.FederationCard{"card-1": {
		People: map[string]appchat.FederationCardPerson{"ahe@here": {Name: "阿禾"}},
		Content: v1.CardState{
			CardContent: v1.CardContent{RequestedBy: "ahe@here", Continue: &v1.CardContinue{Until: rejectedAt}},
			Result:      &v1.CardResult{Status: v1.CardRejected, At: &rejectedAt},
		},
	}}
	ticket := ask(GrantsRequest{Action: "room", Site: "far.example", RoomID: first.String()}).Sites[0].Request
	assert.Equal(t, "阿禾", ticket.RequestedBy)
	require.NotNil(t, ticket.ContinueUntil)
	assert.True(t, ticket.ContinueUntil.Equal(rejectedAt))
	require.NotNil(t, ticket.RetryAt)
	assert.True(t, ticket.RetryAt.Equal(rejectedAt.Add(24*time.Hour)))

	card := sites.cards["card-1"]
	card.People = map[string]appchat.FederationCardPerson{"guest@far.example": {Name: "小满"}}
	card.Content.CardContent = v1.CardContent{Continue: &v1.CardContinue{Until: rejectedAt, AskedBy: "guest@far.example"}}
	sites.cards["card-1"] = card
	ticket = ask(GrantsRequest{Action: "room", Site: "far.example", RoomID: first.String()}).Sites[0].Request
	assert.Equal(t, "小满", ticket.RequestedBy, "别的站点的人发起时也有名字")

	require.Nil(t, ask(GrantsRequest{Action: "withdraw_room", Site: "far.example", RoomID: first.String()}).Error)
	assert.Equal(t, []shared.ID{first}, sites.withdrawnRooms)
	assert.Empty(t, sites.withdrawn, "撤回群申请不能撤回全站申请")
}
