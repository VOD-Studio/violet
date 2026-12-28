package mofubot

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

func TestPeerAutoGrantContinuesToSingleApproval(t *testing.T) {
	s, _, _ := setup(t)
	rooms, site, bot, flush := roomSetup(t)
	s.WithRooms(rooms)
	bot.finished = make(chan Result, 3)
	const host = "far.example"
	bot.policy = ChatPolicy{Enabled: true, AdminsOnly: true, PeerAdminsOnly: map[string]bool{host: false}}
	room, asker := channel(t), site.users[0].GetID()
	id, now := shared.NewID(), time.Now()
	site.said = domainchat.ReconstructMessage(id, room.ID(), asker, domainchat.MessageText, "撤回广告", nil, nil, nil, "k", nil, nil, nil, nil, nil, now, now)
	f := peerFunction("message.redact", v1.FunctionRiskWrite, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin,
		map[string]v1.ParameterSchema{"target": {Type: "string", Format: v1.ParameterFormatMessage}})
	f.Approval, f.Revision = true, "rev-1"
	member := PeerMember{UserID: asker.String(), Address: "visitor@third.example", Role: v1.MemberRoleMember}
	peers := &fakePeers{host: host, cards: map[string]string{}, members: []PeerMember{member}, grants: PeerGrants{Functions: []PeerFunction{f}}}
	rooms.WithPeers(peers, peers)
	rooms.MessageSaved(room, appchat.MessageDTO{
		ID: id.String(), Type: "text", Content: "撤回广告", CreatedAt: now.Format(time.RFC3339Nano),
		Sender: appchat.UserDTO{ID: asker.String(), DisplayName: "访客"},
	}, []shared.ID{site.bot.UserID()}, false)
	flush()
	in := bot.chat[0]
	require.Equal(t, host, in.Peer)
	require.Len(t, in.Functions, 1)
	require.Equal(t, "confirm", in.Functions[0].Risk)
	require.Contains(t, in.Functions[0].Description, "单次审批")
	target := shared.NewID().String()
	c := call(in.Functions[0].Name, `{"target":"`+target+`"}`, "")
	c.Asker = &Asker{RoomID: room.ID().String(), MessageID: id.String()}
	result := s.Execute(t.Context(), c)
	require.Equal(t, "confirmation_required", result.Status)
	require.Equal(t, peerOwner, result.Confirmation.Approver)
	require.Len(t, peers.asked, 1)
	require.Empty(t, peers.asked[0].RequestedBy)
	require.Equal(t, member.Address, peers.asked[0].Continue.AskedBy)
	require.Empty(t, peers.called)

	peers.grants.Granted = []PeerGranted{{Name: f.Name, Scope: "room", RoomGranted: true}}
	peers.state = PeerCallState{Status: "pending", CardID: "single-approval", Approver: "群主或对方站长"}
	require.NoError(t, rooms.finishPeerCard(room.ID().String(), grantCard(f.Name))(t.Context()))
	require.Len(t, peers.called, 1)
	require.True(t, peers.called[0].RequestApproval)
	require.Empty(t, peers.called[0].OperatorLocalUserID)
	require.Equal(t, f.Revision, peers.called[0].Revision)
	require.JSONEq(t, `{"target":"`+target+`@fed"}`, string(peers.called[0].Arguments))
	require.Len(t, bot.finished, 1)
	result = <-bot.finished
	require.Equal(t, "confirmation_required", result.Status)
	require.Equal(t, "single-approval", result.Confirmation.ID)
	require.Equal(t, peers.state.Approver, result.Confirmation.Approver)

	card := grantCard(f.Name)
	card.ID, card.Content.Kind = "single-approval", v1.CardKindConfirm
	card.Content.Result.Status = v1.CardAnswering
	require.NoError(t, rooms.finishPeerCard(room.ID().String(), card)(t.Context()))
	require.Empty(t, bot.finished, "批准单次审批后仍在等发话人确认，不能报成功")
	card.Content.Result.Status = v1.CardDone
	for range 2 {
		require.NoError(t, rooms.finishPeerCard(room.ID().String(), card)(t.Context()))
	}
	require.Len(t, bot.finished, 1)
	require.Equal(t, "ok", (<-bot.finished).Status)
	require.Len(t, peers.called, 1)
}

func TestPeerApprovalOnlyWhenDirectRoleIsMissing(t *testing.T) {
	s, _, _ := setup(t)
	rooms, site, bot, _ := roomSetup(t)
	s.WithRooms(rooms)
	bot.policy = ChatPolicy{Enabled: true, AdminsOnly: true}
	owner := roomUser(t, "owner", "本站站长", false)
	site.users = append(site.users, owner)
	id, room, asker, now := shared.NewID(), shared.NewID(), owner.GetID(), time.Now()
	site.said = domainchat.ReconstructMessage(id, room, asker, domainchat.MessageText, "改群名", nil, nil, nil, "k", nil, nil, nil, nil, nil, now, now)
	f := peerFunction("room.update", v1.FunctionRiskConfirm, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin,
		map[string]v1.ParameterSchema{"title": {Type: "string"}})
	f.Approval, f.Delegation, f.Revision = true, true, "r1"
	peers := &fakePeers{
		host: "far.example", cards: map[string]string{}, state: PeerCallState{Status: "pending", CardID: "personal"},
		members: []PeerMember{{UserID: asker.String(), Address: "boss@here.example", Local: true, Role: v1.MemberRoleAdmin}},
		grants:  PeerGrants{Functions: []PeerFunction{f}, Granted: []PeerGranted{{Name: f.Name, Scope: "site", Delegated: true}}},
	}
	rooms.WithPeers(peers, peers)
	c := call(peerName(f.Name, f.Revision), `{"title":"新名字"}`, "")
	c.Asker = &Asker{RoomID: room.String(), MessageID: id.String()}

	require.Equal(t, "confirmation_required", s.Execute(t.Context(), c).Status)
	require.Len(t, peers.called, 1)
	require.False(t, peers.called[0].RequestApproval, "群管已有直接资格，不应请求单次审批")
	require.Empty(t, peers.called[0].OperatorLocalUserID, "直接操作不应附带来源站站长背书")

	peers.members[0].Role = v1.MemberRoleMember
	peers.grants.Granted[0].Delegated = false
	peers.state = PeerCallState{Status: "pending", CardID: "single-approval", Approver: peerOwner}
	require.Equal(t, "confirmation_required", s.Execute(t.Context(), c).Status)
	require.Len(t, peers.called, 2)
	require.True(t, peers.called[1].RequestApproval)
	require.Empty(t, peers.called[1].OperatorLocalUserID, "允许委托不等于已经委托")
}

func TestPeerDelegationNeedsExplicitGrantAndSourceAdmin(t *testing.T) {
	s, _, _ := setup(t)
	rooms, site, bot, _ := roomSetup(t)
	s.WithRooms(rooms)
	bot.policy.Enabled = true
	owner := roomUser(t, "owner", "本站站长", false)
	site.users = append(site.users, owner)
	id, room, asker, now := shared.NewID(), shared.NewID(), owner.GetID(), time.Now()
	site.said = domainchat.ReconstructMessage(id, room, asker, domainchat.MessageText, "群标题改名", nil, nil, nil, "k", nil, nil, nil, nil, nil, now, now)
	f := peerFunction("room.update", v1.FunctionRiskConfirm, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin,
		map[string]v1.ParameterSchema{"title": {Type: "string"}})
	f.Delegation, f.Revision = true, "r2"
	peers := &fakePeers{host: "far.example", cards: map[string]string{}, state: PeerCallState{Status: "pending", CardID: "personal"}, members: []PeerMember{
		{UserID: asker.String(), Address: "boss@here.example", Local: true, Role: v1.MemberRoleMember},
	}, grants: PeerGrants{Functions: []PeerFunction{f}, Granted: []PeerGranted{{Name: f.Name, Scope: "site"}}}}
	rooms.WithPeers(peers, peers)
	c := call(peerName(f.Name, f.Revision), `{"title":"新名字"}`, "")
	c.Asker = &Asker{RoomID: room.String(), MessageID: id.String()}
	result := s.Execute(t.Context(), c)
	require.Equal(t, "delegation_required", result.Error.Code)
	require.Contains(t, result.Error.Message, "重新申请")
	require.Empty(t, peers.called)
	require.Empty(t, peers.asked)

	peers.grants.Granted[0].Delegated = true
	peers.members[0].Local = false
	require.Equal(t, "forbidden", s.Execute(t.Context(), c).Error.Code, "相同 ID 的远端影子账号不能带本站管理员背书")
	peers.members[0].Local = true
	result = s.Execute(t.Context(), c)
	require.Equal(t, "confirmation_required", result.Status)
	require.Empty(t, result.Confirmation.Approver, "已有明确委托，等待发话人本人")
	require.Len(t, peers.called, 1)
	require.Equal(t, asker.String(), peers.called[0].OperatorLocalUserID)
	require.True(t, peers.called[0].RequestApproval)
	peers.grants.Functions[0].Revision = "r3"
	require.Equal(t, "unknown_function", s.Execute(t.Context(), c).Error.Code, "不把旧工具转用新版目录")
	require.Len(t, peers.called, 1)

	kick := peerFunction("member.kick", v1.FunctionRiskDanger, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin,
		map[string]v1.ParameterSchema{"target": {Type: "string", Format: v1.ParameterFormatUser}})
	kick.Approval, kick.Delegation = true, true
	peers.grants.Functions = []PeerFunction{kick}
	peers.grants.Granted = nil
	peers.members = append(peers.members, PeerMember{Address: "leader@far.example", Role: v1.MemberRoleOwner})
	c.Function, c.Arguments = peerName(kick.Name, kick.Revision), json.RawMessage(`{"target":"leader@far.example"}`)
	require.Equal(t, "forbidden", s.Execute(t.Context(), c).Error.Code)
	require.Empty(t, peers.asked, "对群主不可使用特例，也不为这项操作发授权卡")
}

func TestPeerCustomFunctionKeepsIdentityAndMapsArguments(t *testing.T) {
	s, _, _ := setup(t)
	rooms, site, bot, _ := roomSetup(t)
	s.WithRooms(rooms)
	bot.policy = ChatPolicy{Enabled: true, PeerAdminsOnly: map[string]bool{"other.example": true}}
	id, room, asker, now := shared.NewID(), shared.NewID(), site.users[0].GetID(), time.Now()
	const host = "far.example"
	site.said = domainchat.ReconstructMessage(id, room, asker, domainchat.MessageText, "办事", nil, nil, nil, "k", nil, nil, nil, nil, nil, now, now)
	user, message := v1.ParameterSchema{Type: "string", Format: v1.ParameterFormatUser}, v1.ParameterSchema{Type: "string", Format: v1.ParameterFormatMessage}
	const name = "event.create_now"
	f := peerFunction(name, v1.FunctionRiskConfirm, v1.FunctionScopeRoom, v1.FunctionAskLocalUser, map[string]v1.ParameterSchema{
		"reviewers": {Type: "array", Items: &user}, "sources": {Type: "array", Items: &message},
		"minutes": {Type: "integer"}, "avatar_media_id": {Type: "string"}, "mode": {Type: "string", Enum: []string{"draft"}},
	})
	f.Parameters.Required = []string{"sources", "mode"}
	alias := peerFunction("event_create.now", v1.FunctionRiskConfirm, v1.FunctionScopeRoom, v1.FunctionAskLocalUser, nil)
	long := peerFunction(strings.Repeat("x", 64), v1.FunctionRiskConfirm, v1.FunctionScopeRoom, v1.FunctionAskLocalUser, nil)
	peers := &fakePeers{
		host: host, members: []PeerMember{{UserID: asker.String(), Address: "guest@" + host, Role: v1.MemberRoleMember}},
		cards: map[string]string{}, grants: PeerGrants{Functions: []PeerFunction{f, alias, long}, Granted: []PeerGranted{{Name: name}}},
		state: PeerCallState{Status: "done"},
	}
	rooms.WithPeers(peers, peers)
	functions, notes := rooms.peerFunctions(t.Context(), room, site.bot.UserID(), host, asker.String(), false)
	require.Empty(t, notes)
	require.Len(t, functions, 3)
	require.NotEqual(t, functions[0].Name, functions[1].Name)
	require.LessOrEqual(t, len(functions[2].Name), maxFunctionName)
	require.Contains(t, string(functions[0].Parameters), "chat-message")
	args, _ := json.Marshal(map[string]any{"reviewers": []string{"小爱"}, "sources": []string{id.String()}, "minutes": 7, "avatar_media_id": "test", "mode": "draft"})
	c := call(functions[0].Name, string(args), "")
	c.Asker = &Asker{RoomID: room.String(), MessageID: id.String()}
	bot.policy.PeerAdminsOnly[host] = true
	require.Equal(t, "forbidden", s.Execute(t.Context(), c).Error.Code)
	require.Empty(t, peers.called)
	bot.policy.PeerAdminsOnly[host] = false
	require.Equal(t, "ok", s.Execute(t.Context(), c).Status)
	require.Len(t, peers.called, 1)
	require.Equal(t, name, peers.called[0].Function)
	require.JSONEq(t, `{"reviewers":["guest@far.example"],"sources":["`+id.String()+`@fed"],"minutes":7,"avatar_media_id":"test","mode":"draft"}`, string(peers.called[0].Arguments))
	peers.grants.Granted = nil
	c.Arguments = json.RawMessage(`{"sources":[],"mode":"live"}`)
	require.Equal(t, "invalid_arguments", s.Execute(t.Context(), c).Error.Code)
	require.Empty(t, peers.asked, "错误的参数不应产生授权申请")
	peers.grants.Functions = nil
	_, notes = rooms.peerFunctions(t.Context(), room, site.bot.UserID(), host, asker.String(), false)
	require.Contains(t, notes, "没有开放")
}
