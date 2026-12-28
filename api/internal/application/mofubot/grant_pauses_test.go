package mofubot

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

type pauseKey struct {
	bot, room shared.ID
	site      string
}

type testPauses map[pauseKey]map[string]bool

func (p testPauses) Pauses(_ context.Context, bot shared.ID, site string, room shared.ID) (map[string]GrantPause, error) {
	out := map[string]GrantPause{}
	for name := range p[pauseKey{bot: bot, site: site}] {
		out[name] = GrantPause{Site: true}
	}
	if !room.IsZero() {
		for name := range p[pauseKey{bot, room, site}] {
			pause := out[name]
			pause.Room = true
			out[name] = pause
		}
	}
	return out, nil
}

func (p testPauses) SetPaused(_ context.Context, bot shared.ID, site string, room shared.ID, functions []string, paused bool) error {
	key := pauseKey{bot, room, site}
	if p[key] == nil {
		p[key] = map[string]bool{}
	}
	for _, name := range functions {
		if paused {
			p[key][name] = true
		} else {
			delete(p[key], name)
		}
	}
	return nil
}

func TestGrantPolicyPausesAcrossScopeAndReleasesOnlyDirectGrants(t *testing.T) {
	s, _, _ := setup(t)
	rooms, site, bot, _ := roomSetup(t)
	s.WithRooms(rooms)
	bot.policy.Enabled = true
	const host, fn = "far.example", "member.kick"
	room, other, id, asker := shared.NewID(), shared.NewID(), shared.NewID(), site.users[0].GetID()
	now := time.Now()
	site.said = domainchat.ReconstructMessage(id, room, asker, domainchat.MessageText, "移出成员", nil, nil, nil, "k", nil, nil, nil, nil, nil, now, now)
	kick := peerFunction(fn, v1.FunctionRiskDanger, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin, nil)
	kick.Category, kick.Revision, kick.Approval, kick.Delegation = "moderation", "v1", true, true
	state := PeerGrants{Functions: []PeerFunction{kick}, Granted: []PeerGranted{{Name: fn, Scope: "site", Delegated: true}}, CanRelease: true}
	peers := &fakeSites{fakePeers: &fakePeers{host: host, cards: map[string]string{}, members: []PeerMember{
		{UserID: asker.String(), Address: "guest@" + host, Role: v1.MemberRoleMember},
	}}, grants: map[string]PeerGrants{host: state}, roomGrants: map[shared.ID]PeerGrants{room: state, other: state},
		sharedRooms: map[string][]GrantRoom{host: {{ID: room.String()}, {ID: other.String()}}}}
	rooms.WithPeers(peers, peers.fakePeers).WithPeerSites(peers).WithGrantPauses(testPauses{})
	change := func(action, roomID string, names ...string) error {
		t.Helper()
		_, err := rooms.manageGrants(t.Context(), GrantsRequest{Action: action, Site: host, RoomID: roomID, Functions: names}, now)
		return err
	}
	query := func(roomID string) GrantSite {
		t.Helper()
		out, err := rooms.manageGrants(t.Context(), GrantsRequest{Action: "room", Site: host, RoomID: roomID}, now)
		require.NoError(t, err)
		require.Len(t, out, 1)
		return out[0]
	}
	c := call(peerName(fn, kick.Revision), `{}`, "")
	c.Asker = &Asker{RoomID: room.String(), MessageID: id.String()}
	require.Error(t, change("release", room.String(), fn), "继承全站授权不能从单群交还")
	require.Empty(t, peers.releases)
	require.Error(t, change("pause", room.String()), "不能用空列表暗示全部功能")
	require.NoError(t, change("pause", "", fn))
	require.NoError(t, change("pause", room.String(), fn))
	require.NoError(t, change("resume", room.String(), fn))
	got := query(room.String())
	require.True(t, got.CanPause)
	require.True(t, got.CanRelease)
	require.Len(t, got.Functions, 1)
	require.Equal(t, GrantFunction{Name: fn, Title: kick.Title, Category: kick.Category, Ask: "room_admin", Revision: kick.Revision,
		Confirm: true, Granted: true, Permanent: true, GrantScope: "site", Delegated: true, Approval: true, Delegation: true, SitePaused: true}, got.Functions[0])
	require.Equal(t, "paused", s.Execute(t.Context(), c).Error.Code, "全站暂停后不能用单群恢复来绕过")
	require.Empty(t, peers.called)
	require.True(t, query(other.String()).Functions[0].SitePaused)
	require.NoError(t, change("resume", "", fn))

	roomState := state
	roomState.Granted = []PeerGranted{{Name: fn, Scope: "site", RoomGranted: true, Delegated: true}}
	peers.roomGrants[room] = roomState
	require.NoError(t, change("release", room.String(), fn))
	require.Equal(t, []testRelease{{site: host, room: room, bot: site.bot.UserID(), functions: []string{fn}}}, peers.releases)
	require.True(t, query(room.String()).Functions[0].Paused)
	require.False(t, query(other.String()).Functions[0].Paused)
	peers.roomGrants[room] = PeerGrants{Functions: state.Functions, CanRelease: true}
	require.Equal(t, "paused", s.Execute(t.Context(), c).Error.Code)
	require.Empty(t, peers.asked, "交还后不能直接重新申请")
	require.NoError(t, change("resume", room.String(), fn))
	require.Equal(t, "confirmation_required", s.Execute(t.Context(), c).Status)
	require.Len(t, peers.asked, 1)
	require.Empty(t, peers.withdrawnRooms, "交还不能复用撤回待回复申请的接口")

	peers.releaseErr = appchat.FederationError{Status: http.StatusConflict, Code: v1.ErrorCodeConflict}
	require.ErrorContains(t, change("release", "", fn), "本站已暂停")
	require.True(t, query(other.String()).Functions[0].SitePaused)
}

func TestGrantPolicyReturnsExplicitEmptyCatalog(t *testing.T) {
	rooms, _, _, _ := roomSetup(t)
	peers := &fakeSites{fakePeers: &fakePeers{}, grants: map[string]PeerGrants{"far.example": {Functions: []PeerFunction{}}}}
	rooms.WithPeers(peers, nil).WithPeerSites(peers)
	list, err := rooms.manageGrants(t.Context(), GrantsRequest{Action: "list"}, time.Now())
	require.NoError(t, err)
	match, err := json.Marshal(list[0])
	require.NoError(t, err)
	require.Contains(t, string(match), `"functions":[]`)
}
