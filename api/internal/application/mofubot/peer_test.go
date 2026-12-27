package mofubot

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

type fakePeers struct {
	host     string
	grants   PeerGrants
	members  []PeerMember
	asked    []PeerGrantRequest
	called   []PeerCall
	state    PeerCallState
	err      error
	cards    map[string]string
	unsynced bool
}

func (f *fakePeers) Host(context.Context, shared.ID) (string, error) { return f.host, nil }
func (f *fakePeers) Grants(context.Context, shared.ID, shared.ID) (PeerGrants, error) {
	return f.grants, nil
}
func (f *fakePeers) RequestGrants(_ context.Context, _, _ shared.ID, in PeerGrantRequest) (PeerGrants, error) {
	f.asked = append(f.asked, in)
	return PeerGrants{Request: &PeerTicket{Status: "pending", CardID: "card-grant", ExpiresAt: time.Now().Add(14 * 24 * time.Hour)}}, f.err
}
func (f *fakePeers) Call(_ context.Context, _, _ shared.ID, in PeerCall) (PeerCallState, error) {
	f.called = append(f.called, in)
	return f.state, f.err
}
func (f *fakePeers) Members(context.Context, shared.ID) ([]PeerMember, error) { return f.members, nil }
func (f *fakePeers) MessageAddress(_ context.Context, _, message shared.ID) (string, error) {
	if f.unsynced {
		return "", nil
	}
	return message.String() + "@fed", nil
}
func (f *fakePeers) SavePeerCard(_ context.Context, cardID, callID string, _ time.Duration) error {
	f.cards[cardID] = callID
	return nil
}
func (f *fakePeers) ClaimPeerCard(_ context.Context, cardID string) (string, error) {
	callID := f.cards[cardID]
	delete(f.cards, cardID)
	return callID, nil
}

func peerFunction(name string, risk v1.FunctionRisk, scope v1.FunctionScope, ask v1.FunctionAsk, properties map[string]v1.ParameterSchema) v1.BotFunction {
	return v1.BotFunction{Name: name, Title: "标题 " + name, Risk: risk, Scope: scope, Ask: ask, Parameters: &v1.ParameterSchema{Type: "object", Properties: properties}}
}

func TestPeerFunctions(t *testing.T) {
	s, _, _ := setup(t)
	rooms, chat, bot, flush := roomSetup(t)
	s.WithRooms(rooms)
	s.client, bot.finished = bot, make(chan Result, 4)
	alice := chat.users[0]
	mallory, twinA, twinB := roomUser(t, "mallory", "发广告的", false), roomUser(t, "twin1", "同名", false), roomUser(t, "twin2", "同名", false)
	chat.users = append(chat.users, mallory, twinA, twinB)
	text := v1.ParameterSchema{Type: "string"}
	user, message := v1.ParameterSchema{Type: "string", Format: v1.ParameterFormatUser}, v1.ParameterSchema{Type: "string", Format: v1.ParameterFormatMessage}
	peers := &fakePeers{host: "far.example", cards: map[string]string{}, grants: PeerGrants{
		Functions: []v1.BotFunction{
			peerFunction("member.kick", v1.FunctionRiskDanger, v1.FunctionScopeRoom, v1.FunctionAskLocalAdmin, map[string]v1.ParameterSchema{"target": user, "reason": text}),
			peerFunction("member.mute", v1.FunctionRiskConfirm, v1.FunctionScopeRoom, v1.FunctionAskLocalAdmin, map[string]v1.ParameterSchema{"target": user, "muted": {Type: "boolean"}, "muted_until": text}),
			peerFunction("message.redact", v1.FunctionRiskWrite, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin, map[string]v1.ParameterSchema{"target": message}),
			peerFunction("room.pins", v1.FunctionRiskWrite, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin, map[string]v1.ParameterSchema{"message_ids": {Type: "array", Items: &message}}),
			peerFunction("game.start", v1.FunctionRiskConfirm, v1.FunctionScopeSite, v1.FunctionAskLocalUser, nil),
		},
		Granted: []PeerGranted{{"member.kick"}, {"member.mute"}, {"room.pins"}},
	}, members: []PeerMember{
		{UserID: alice.GetID().String(), Address: "alice@here", Local: true, Role: v1.MemberRoleMember},
		{UserID: mallory.GetID().String(), Address: "mallory@far", Role: v1.MemberRoleMember},
		{UserID: twinA.GetID().String(), Address: "a@far", Role: v1.MemberRoleOwner},
		{UserID: twinB.GetID().String(), Address: "b@far", Role: v1.MemberRoleMember},
	}}
	rooms.WithPeers(peers, peers)

	room := channel(t)
	save := func(from *domainuser.User, change func(*appchat.MessageDTO), mentioned []shared.ID, edited bool) []string {
		t.Helper()
		m := appchat.MessageDTO{ID: shared.NewID().String(), Sender: appchat.UserDTO{ID: from.GetID().String(), DisplayName: "某人"}, Type: "text", Content: "帮个忙", CreatedAt: time.Now().Format(time.RFC3339Nano)}
		if change != nil {
			change(&m)
		}
		rooms.MessageSaved(room, m, mentioned, edited)
		flush()
		functions := bot.chat[len(bot.chat)-1].Functions
		names := make([]string, 0, len(functions))
		for _, f := range functions {
			names = append(names, f.Name)
		}
		return names
	}
	call := []shared.ID{chat.bot.UserID()}
	assert.Equal(t, []string{"peer_request_permissions", "peer_member_kick", "peer_member_mute"}, save(alice, nil, call, false), "置顶列表读不到，不提供")
	offered := bot.chat[len(bot.chat)-1].Functions
	assert.Contains(t, offered[0].Description, "message.redact")
	assert.Contains(t, string(offered[0].Parameters), `"enum":["message.redact","game.start"]`)
	assert.NotContains(t, string(offered[2].Parameters), "muted_until")
	assert.Equal(t, "confirm", offered[1].Risk)
	assert.Equal(t, []string{"peer_member_kick", "peer_member_mute"}, save(mallory, nil, call, false), "其他站点的普通成员不能让它申请")
	assert.Contains(t, save(twinA, nil, call, false), peerRequest, "群主可以")
	assert.Empty(t, save(alice, nil, nil, false), "没有叫它")
	assert.Empty(t, save(alice, nil, call, true), "编辑不算")
	peers.host = ""
	assert.Equal(t, []string{"room_leave"}, save(alice, nil, call, false), "本站持有的聊天室用本站的功能")
	peers.host = "far.example"

	use := func(from *domainuser.User, function, args string) Result {
		id, at := shared.NewID(), time.Now()
		chat.said = domainchat.ReconstructMessage(id, room.ID(), from.GetID(), domainchat.MessageText, "x", nil, nil, nil, "k", nil, nil, nil, nil, nil, at, at)
		return s.Execute(t.Context(), Call{ID: "call_1", Function: function, Arguments: json.RawMessage(args), Asker: &Asker{RoomID: room.ID().String(), MessageID: id.String()}, ExpiresAt: time.Now().Add(time.Minute)})
	}

	// 申请权限：卡片由对方答复，结果回传给同一次调用。
	r := use(alice, peerRequest, `{"functions":["message.redact"],"reason":"管广告"}`)
	require.Equal(t, "confirmation_required", r.Status)
	assert.Equal(t, peerOwner, r.Confirmation.Approver)
	assert.Equal(t, PeerGrantRequest{Scope: "room", Functions: []string{"message.redact"}, Reason: "管广告", RequestedBy: alice.GetID().String()}, peers.asked[0])
	require.Equal(t, "confirmation_required", use(twinA, peerRequest, `{"all":true}`).Status)
	assert.Equal(t, peerAdmin, use(twinA, peerRequest, `{"functions":["game.start"],"scope":"site"}`).Confirmation.Approver)
	assert.Empty(t, peers.asked[1].RequestedBy, "对方只认本站的用户")
	answered := func(status v1.CardStatus, values map[string]json.RawMessage) *appchat.FederationCard {
		return &appchat.FederationCard{ID: "card-grant", Content: v1.CardState{
			CardContent: v1.CardContent{Blocks: []v1.CardBlock{{ID: "functions", Options: []v1.CardOption{{ID: "message.redact", Text: "撤回消息"}}}}},
			Result:      &v1.CardResult{Status: status, Values: values},
		}}
	}
	update := func(card *appchat.FederationCard) {
		save(chat.users[0], func(m *appchat.MessageDTO) { m.Card = card }, nil, true)
	}
	update(answered(v1.CardAnswering, nil))
	assert.Empty(t, bot.finished, "还在处理")
	bot.down, rooms.later = 2, func(_ time.Duration, retry func()) { retry() }
	approved := answered(v1.CardApproved, map[string]json.RawMessage{"functions": json.RawMessage(`["message.redact"]`)})
	task := rooms.finishPeerCard(room.ID().String(), *approved, 1)
	require.Error(t, task(t.Context()))
	assert.Equal(t, "call_1", peers.cards["card-grant"], "没送到时保留记录")
	for _, queue := range rooms.incoming.waiting {
		require.Error(t, queue[0](t.Context()), "重试次数用完")
	}
	clear(rooms.incoming.waiting)
	peers.cards["card-grant"] = "call_1"
	update(approved)
	assert.JSONEq(t, `{"granted":["撤回消息"]}`, string((<-bot.finished).Content))
	update(answered(v1.CardRevoked, nil))
	assert.Empty(t, bot.finished, "只回传一次")

	// 名字换成地址，时长换成时间，确认由提出的人自己答复。
	peers.state = PeerCallState{Status: "pending", CardID: "card-mute"}
	r = use(alice, "peer_member_mute", `{"target":"@发广告的","muted":true,"minutes":30}`)
	require.Equal(t, "confirmation_required", r.Status)
	assert.Empty(t, r.Confirmation.Approver)
	assert.Equal(t, "call_1", peers.cards["card-mute"])
	sent := peers.called[0]
	assert.Equal(t, "member.mute", sent.Function)
	assert.Equal(t, chat.said.ID().String()+"@fed", sent.MessageID)
	var args struct {
		Target     string
		Muted      bool
		MutedUntil time.Time `json:"muted_until"`
	}
	require.NoError(t, json.Unmarshal(sent.Arguments, &args))
	assert.Equal(t, "mallory@far", args.Target)
	assert.True(t, args.Muted)
	assert.WithinDuration(t, time.Now().Add(30*time.Minute), args.MutedUntil, 5*time.Second)

	r = use(alice, "peer_member_kick", `{"target":"同名"}`)
	assert.Contains(t, r.Error.Message, "a@far、b@far")
	peers.grants.Granted = append(peers.grants.Granted, PeerGranted{"message.redact"})
	peers.state = PeerCallState{Status: "done"}
	target := shared.NewID().String()
	r = use(alice, "peer_message_redact", `{"target":"`+target+`"}`)
	assert.JSONEq(t, `{"done":true}`, string(r.Content))
	assert.JSONEq(t, `{"target":"`+target+`@fed"}`, string(peers.called[len(peers.called)-1].Arguments))

	before := len(peers.called)
	for name, refused := range map[string]Result{
		"没有获准":       use(alice, "peer_game_start", `{}`),
		"禁言时长为零":     use(alice, "peer_member_mute", `{"target":"mallory@far","muted":true,"minutes":0}`),
		"禁言时长不是整数":   use(alice, "peer_member_mute", `{"target":"mallory@far","muted":true,"minutes":"一会儿"}`),
		"禁言时长太长":     use(alice, "peer_member_mute", `{"target":"mallory@far","muted":true,"minutes":999999999999}`),
		"置顶":         use(alice, "peer_room_pins", `{"message_ids":[]}`),
		"没有这个人":      use(alice, "peer_member_kick", `{"target":"谁"}`),
		"普通外站成员申请":   use(mallory, peerRequest, `{"all":true}`),
		"没说申请什么":     use(alice, peerRequest, `{}`),
		"编造的功能":      use(alice, peerRequest, `{"functions":["no.such"]}`),
		"全站功能用于单个房间": use(alice, peerRequest, `{"functions":["game.start"]}`),
	} {
		assert.Equal(t, "error", refused.Status, name)
	}
	assert.Len(t, peers.called, before)
	assert.Len(t, peers.asked, 3)

	peers.err = appchat.FederationError{Status: http.StatusTooManyRequests}
	assert.Contains(t, use(alice, peerRequest, `{"all":true}`).Error.Message, "24 小时")
	peers.err = appchat.FederationError{Status: http.StatusForbidden}
	assert.Contains(t, use(alice, "peer_member_kick", `{"target":"mallory@far"}`).Error.Message, "对方站点的群主和管理员")
	peers.err = nil
	peers.grants.Request = &PeerTicket{Status: "pending", ExpiresAt: time.Now().Add(time.Hour)}
	assert.Equal(t, "already_asked", use(alice, peerRequest, `{"all":true}`).Error.Code)
	assert.True(t, slices.ContainsFunc(rooms.peerFunctions(t.Context(), room.ID(), chat.bot.UserID(), alice.GetID().String()), func(f ChatFunction) bool { return f.Name == peerRequest }))
}
