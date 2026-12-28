package mofubot

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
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
	host      string
	grants    PeerGrants
	grantsErr error
	members   []PeerMember
	asked     []PeerGrantRequest
	called    []PeerCall
	state     PeerCallState
	err       error
	cards     map[string]string
	action    *PeerAction
	unsynced  bool
}

func (f *fakePeers) Host(context.Context, shared.ID) (string, error) { return f.host, nil }
func (f *fakePeers) Grants(context.Context, shared.ID, shared.ID) (PeerGrants, error) {
	if f.grantsErr != nil {
		return PeerGrants{}, f.grantsErr
	}
	return f.grants, nil
}

func (f *fakePeers) RequestGrants(_ context.Context, _, _ shared.ID, in PeerGrantRequest) (PeerGrants, error) {
	f.asked = append(f.asked, in)
	return PeerGrants{Request: &PeerTicket{Status: "pending", Functions: in.Functions, CardID: "card-grant", ExpiresAt: time.Now().Add(14 * 24 * time.Hour)}}, f.err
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

func (f *fakePeers) SavePeerAction(ctx context.Context, cardID, callID string, ttl time.Duration, action PeerAction) error {
	f.action = &action
	return f.SavePeerCard(ctx, cardID, callID, ttl)
}

func (f *fakePeers) ClaimPeerAction(context.Context, string) (*PeerAction, error) {
	a := f.action
	f.action = nil
	return a, nil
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

func peerFunction(name string, risk v1.FunctionRisk, scope v1.FunctionScope, ask v1.FunctionAsk, properties map[string]v1.ParameterSchema) PeerFunction {
	return PeerFunction{BotFunction: v1.BotFunction{Name: name, Title: "标题 " + name, Risk: risk, Scope: scope, Ask: ask, Parameters: &v1.ParameterSchema{Type: "object", Properties: properties}}}
}

func TestPeerFunctions(t *testing.T) {
	s, _, _ := setup(t)
	rooms, chat, bot, flush := roomSetup(t)
	s.WithRooms(rooms)
	s.client, bot.finished = bot, make(chan Result, 4)
	bot.policy.Enabled = true
	alice := chat.users[0]
	localPlain := roomUser(t, "localplain", "本站成员", false)
	mallory, twinA, twinB := roomUser(t, "mallory", "发广告的", false), roomUser(t, "twin1", "同名", false), roomUser(t, "twin2", "同名", false)
	chat.users = append(chat.users, localPlain, mallory, twinA, twinB)
	text := v1.ParameterSchema{Type: "string"}
	user, message := v1.ParameterSchema{Type: "string", Format: v1.ParameterFormatUser}, v1.ParameterSchema{Type: "string", Format: v1.ParameterFormatMessage}
	peers := &fakePeers{host: "far.example", cards: map[string]string{}, grants: PeerGrants{
		Functions: []PeerFunction{
			peerFunction("member.kick", v1.FunctionRiskDanger, v1.FunctionScopeRoom, v1.FunctionAskLocalAdmin, map[string]v1.ParameterSchema{"target": user, "reason": text}),
			peerFunction("member.mute", v1.FunctionRiskConfirm, v1.FunctionScopeRoom, v1.FunctionAskLocalAdmin, map[string]v1.ParameterSchema{"target": user, "muted": {Type: "boolean"}, "muted_until": text, "reason": text}),
			peerFunction("message.redact", v1.FunctionRiskWrite, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin, map[string]v1.ParameterSchema{"target": message}),
			peerFunction("room.pins", v1.FunctionRiskWrite, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin, map[string]v1.ParameterSchema{"message_ids": {Type: "array", Items: &message}}),
			peerFunction("game.start", v1.FunctionRiskConfirm, v1.FunctionScopeSite, v1.FunctionAskLocalUser, nil),
		},
		Granted: []PeerGranted{{Name: "member.kick"}, {Name: "member.mute"}, {Name: "room.pins"}},
	}, members: []PeerMember{
		{UserID: alice.GetID().String(), Address: "alice@here", Local: true, Role: v1.MemberRoleAdmin},
		{UserID: localPlain.GetID().String(), Address: "localplain@here", Local: true, Role: v1.MemberRoleMember},
		{UserID: mallory.GetID().String(), Address: "mallory@far", Role: v1.MemberRoleMember},
		{UserID: twinA.GetID().String(), Address: "a@far.example", Role: v1.MemberRoleOwner},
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
	assert.Equal(t, []string{"peer_message_redact", localLeave}, save(alice, nil, call, false), "本站群管理员可以申请本群撤回并可退出聊天室，不能用只允许持有方操作的功能")
	assert.Equal(t, []string{localLeave}, save(localPlain, nil, call, false), "本站普通成员在跨站群里仍可让自己退出聊天室")
	peers.grantsErr = appchat.FederationError{Status: http.StatusServiceUnavailable}
	assert.Equal(t, []string{localLeave}, save(localPlain, nil, call, false), "对方权限暂时查不到时，本站成员仍可退出聊天室")
	peers.grantsErr = nil
	assert.Empty(t, save(mallory, nil, call, false), "外站普通成员不能申请管理权限，也不能走本站退出功能")
	assert.Equal(t, []string{"peer_member_kick", "peer_member_mute", "peer_message_redact"}, save(twinA, nil, call, false), "即使还没授权也能提出具体操作，不提供全站申请和置顶")
	offered := bot.chat[len(bot.chat)-1].Functions
	assert.Contains(t, offered[2].Description, "本群申请这一项")
	assert.NotContains(t, string(offered[1].Parameters), "muted_until")
	assert.Equal(t, "confirm", offered[0].Risk)
	assert.Empty(t, save(alice, nil, nil, false), "没有叫它")
	assert.Empty(t, save(alice, nil, call, true), "编辑不算")
	peers.host = ""
	assert.Equal(t, []string{"room_leave"}, save(alice, nil, call, false), "本站持有的聊天室用本站的功能")
	peers.host = "far.example"

	savedFunctions := peers.grants.Functions
	many := make([]PeerFunction, 0, maxChatFunctions)
	for i := range maxChatFunctions {
		many = append(many, peerFunction("custom.f"+strconv.Itoa(i), v1.FunctionRiskWrite, v1.FunctionScopeRoom, v1.FunctionAskRoomAdmin, nil))
	}
	peers.grants.Functions = many
	capped := save(alice, nil, call, false)
	assert.Len(t, capped, maxChatFunctions)
	assert.Contains(t, capped, localLeave, "对端功能达到上限时仍应为本站成员预留退群槽位")
	assert.Len(t, save(twinA, nil, call, false), maxChatFunctions, "外站成员仍可使用完整的对端功能上限")
	peers.grants.Functions = savedFunctions

	use := func(from *domainuser.User, function, args string) Result {
		id, at := shared.NewID(), time.Now()
		chat.said = domainchat.ReconstructMessage(id, room.ID(), from.GetID(), domainchat.MessageText, "x", nil, nil, nil, "k", nil, nil, nil, nil, nil, at, at)
		return s.Execute(t.Context(), Call{ID: "call_1", Function: function, Arguments: json.RawMessage(args), Asker: &Asker{RoomID: room.ID().String(), MessageID: id.String()}, ExpiresAt: time.Now().Add(time.Minute)})
	}

	// 申请只限本群当前一项；获准后直接办理。断线只重送结果，不能再撤回一次。
	target := shared.NewID().String()
	redact := `{"target":"` + target + `"}`
	r := use(alice, "peer_message_redact", redact)
	require.Equal(t, "confirmation_required", r.Status)
	assert.Equal(t, peerOwner, r.Confirmation.Approver)
	require.Len(t, peers.asked, 1)
	assert.Equal(t, "room", peers.asked[0].Scope)
	assert.False(t, peers.asked[0].All)
	assert.Equal(t, []string{"message.redact"}, peers.asked[0].Functions)
	assert.Equal(t, alice.GetID().String(), peers.asked[0].RequestedBy)
	assert.Empty(t, peers.called)
	origin := chat.said.ID().String() + "@fed"
	approved := grantCard("message.redact")
	approved.Content.Result.Status = v1.CardAnswering
	update := func(card appchat.FederationCard) {
		save(alice, func(m *appchat.MessageDTO) { m.Card = &card }, nil, true)
	}
	update(approved)
	assert.Empty(t, bot.finished)
	peers.state = PeerCallState{Status: "done"}
	peers.grants.Granted = append(peers.grants.Granted, PeerGranted{Name: "message.redact"})
	bot.down, rooms.later = 1, func(_ time.Duration, retry func()) { retry() }
	approved.Content.Result.Status = v1.CardApproved
	require.Error(t, rooms.finishPeerCard(room.ID().String(), approved)(t.Context()))
	assert.Empty(t, peers.cards)
	update(approved)
	require.Len(t, peers.called, 1)
	assert.Equal(t, origin, peers.called[0].MessageID)
	assert.JSONEq(t, `{"target":"`+target+`@fed"}`, string(peers.called[0].Arguments))
	require.Len(t, bot.finished, 1)
	assert.JSONEq(t, `{"done":true}`, string((<-bot.finished).Content))
	approved.Content.Result.Status = v1.CardRevoked
	update(approved)
	assert.Empty(t, bot.finished, "只回传一次")

	// 名字换成地址，时长换成时间，确认由提出的人自己答复。
	peers.state = PeerCallState{Status: "pending", CardID: "card-mute"}
	r = use(twinA, "peer_member_mute", `{"target":"@发广告的","muted":true,"minutes":30}`)
	require.Equal(t, "confirmation_required", r.Status)
	assert.Empty(t, r.Confirmation.Approver)
	assert.Equal(t, "call_1", peers.cards["card-mute"])
	sent := peers.called[1]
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

	// 对方能从执行时起算时，只交代时长，不提前定好解除时间。
	limit := 525600.0
	peers.grants.Functions[1].Parameters.Properties["minutes"] = v1.ParameterSchema{Type: "integer", Maximum: &limit}
	require.Equal(t, "confirmation_required", use(twinA, "peer_member_mute", `{"target":"@发广告的","muted":true,"minutes":30}`).Status)
	assert.JSONEq(t, `{"target":"mallory@far","muted":true,"minutes":30}`, string(peers.called[2].Arguments))
	use(twinA, "peer_member_mute", `{"target":"@发广告的","muted":true,"minutes":600000}`)
	assert.Contains(t, string(peers.called[3].Arguments), "muted_until", "超出对方上限时仍用解除时间")
	granted := peers.grants.Granted
	peers.grants.Granted = nil
	require.Equal(t, "confirmation_required", use(twinA, "peer_member_mute", `{"target":"@发广告的","muted":true,"minutes":60,"reason":"连续发广告。"}`).Status)
	asked := peers.asked[1]
	assert.Equal(t, "同名想把「发广告的」禁言 1 小时，原因是连续发广告。", asked.Reason)
	require.NotNil(t, asked.Continue)
	assert.Equal(t, "a@far.example", asked.Continue.AskedBy)
	assert.WithinDuration(t, time.Now().Add(peerAskWindow), asked.Continue.Until, 5*time.Second)
	peers.grants.Granted = granted

	r = use(twinA, "peer_member_kick", `{"target":"同名"}`)
	assert.Contains(t, r.Error.Message, "a@far.example、b@far")
	peers.state = PeerCallState{Status: "done"}
	r = use(alice, "peer_message_redact", redact)
	assert.JSONEq(t, `{"done":true}`, string(r.Content))
	assert.JSONEq(t, `{"target":"`+target+`@fed"}`, string(peers.called[len(peers.called)-1].Arguments))

	before := len(peers.called)
	for name, refused := range map[string]Result{
		"没有获准":       use(twinA, peerName("game.start", ""), `{}`),
		"禁言时长为零":     use(twinA, "peer_member_mute", `{"target":"mallory@far","muted":true,"minutes":0}`),
		"禁言时长不是整数":   use(twinA, "peer_member_mute", `{"target":"mallory@far","muted":true,"minutes":"一会儿"}`),
		"禁言时长太长":     use(twinA, "peer_member_mute", `{"target":"mallory@far","muted":true,"minutes":999999999999}`),
		"置顶":         use(twinA, "peer_room_pins", `{"message_ids":[]}`),
		"没有这个人":      use(twinA, "peer_member_kick", `{"target":"谁"}`),
		"普通成员申请":     use(mallory, "peer_message_redact", redact),
		"不是持有站管理员":   use(alice, "peer_member_kick", `{"target":"mallory@far"}`),
		"不能绕过范围批量申请": use(twinA, "peer_request_permissions", `{"scope":"site","all":true}`),
		"编造的功能":      use(twinA, "peer_unknown", `{}`),
	} {
		assert.Equal(t, "error", refused.Status, name)
	}
	assert.Len(t, peers.called, before)
	assert.Len(t, peers.asked, 2)
	peers.err = appchat.FederationError{Status: http.StatusForbidden}
	assert.Contains(t, use(twinA, "peer_member_kick", `{"target":"mallory@far"}`).Error.Message, "对方站点的群主和管理员")
	peers.grants.Granted = nil
	peers.err = appchat.FederationError{Status: http.StatusTooManyRequests}
	assert.Contains(t, use(alice, "peer_message_redact", redact).Error.Message, "24 小时")
	peers.err = appchat.FederationError{Status: http.StatusForbidden, Code: "SENDER_NOT_MEMBER"}
	assert.Contains(t, use(alice, "peer_message_redact", redact).Error.Message, "群内机器人")
	peers.err = nil
	peers.grants.Request = &PeerTicket{Status: "pending", ExpiresAt: time.Now().Add(time.Hour)}
	assert.Equal(t, "already_asked", use(alice, "peer_message_redact", redact).Error.Code)
	assert.Len(t, peers.asked, 4, "已有申请时不得覆盖")
}
