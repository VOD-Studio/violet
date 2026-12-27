package mofubot

import (
	"context"
	"errors"
	"net/http"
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
	grants    map[string]PeerGrants
	broken    map[string]error
	room      shared.ID
	inRoom    bool
	withdrawn []string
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

// 管理员在 MofuBot 后台查看、申请和撤回自动账号在其他站点的权限。
func TestManageGrants(t *testing.T) {
	s, _, _ := setup(t)
	rooms, _, bot, _ := roomSetup(t)
	s.WithRooms(rooms)
	s.client = bot
	now := time.Now()
	functions := []v1.BotFunction{
		peerFunction("message.redact", v1.FunctionRiskWrite, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin, nil),
		peerFunction("member.kick", v1.FunctionRiskDanger, v1.FunctionScopeRoom, v1.FunctionAskLocalAdmin, nil),
		peerFunction("room.pins", v1.FunctionRiskWrite, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin, nil),
	}
	sites := &fakeSites{fakePeers: &fakePeers{}, room: shared.NewID(), inRoom: true, grants: map[string]PeerGrants{"far.example": {
		Functions: functions, Granted: []PeerGranted{{"message.redact"}},
		Request: &PeerTicket{Status: "pending", Functions: []string{"member.kick", "room.pins"}, Reason: "帮忙", CreatedAt: now.Add(-15 * 24 * time.Hour), ExpiresAt: now.Add(-24 * time.Hour)},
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
		{Name: "message.redact", Title: "标题 message.redact", Granted: true}, {Name: "member.kick", Title: "标题 member.kick", Confirm: true},
	}, far.Functions, "置顶列表读不到，不提供")
	assert.Equal(t, "expired", far.Request.Status, "过了期限的申请不再算等答复")
	assert.Equal(t, []string{"member.kick"}, far.Request.Functions)
	assert.Contains(t, list.Sites[1].Problem, "还不支持")
	assert.NotEmpty(t, list.Sites[2].Problem, "一个站点查不到，不影响其他站点")
	assert.NotNil(t, list.Sites[2].Functions)

	require.Nil(t, ask(GrantsRequest{Action: "request", Site: "far.example", Functions: []string{"member.kick"}, Reason: "帮忙管管广告"}).Error)
	assert.Equal(t, []PeerGrantRequest{{Scope: "site", Functions: []string{"member.kick"}, Reason: "帮忙管管广告"}}, sites.asked)
	require.Nil(t, ask(GrantsRequest{Action: "request", Site: "far.example", All: true}).Error)
	assert.Equal(t, PeerGrantRequest{Scope: "site", All: true}, sites.asked[1])

	refused := func(code string, want GrantsRequest) {
		t.Helper()
		result := ask(want)
		require.NotNil(t, result.Error)
		assert.Equal(t, code, result.Error.Code)
	}
	refused("not_found", GrantsRequest{Action: "request", Site: "stranger.example", All: true})
	refused("invalid_arguments", GrantsRequest{Action: "request", Site: "far.example", Functions: []string{"room.pins"}})
	refused("invalid_arguments", GrantsRequest{Action: "request", Site: "far.example"})
	refused("unavailable", GrantsRequest{Action: "request", Site: "old.example", All: true})
	sites.inRoom = false
	refused("no_shared_room", GrantsRequest{Action: "request", Site: "far.example", All: true})
	sites.inRoom = true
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
