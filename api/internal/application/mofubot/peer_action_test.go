package mofubot

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

func grantCard(function string) appchat.FederationCard {
	names, _ := json.Marshal([]string{function})
	return appchat.FederationCard{ID: "card-grant", Content: v1.CardState{
		CardContent: v1.CardContent{Kind: v1.CardKindGrant, ExpiresAt: time.Now().Add(time.Hour)},
		Result:      &v1.CardResult{Status: v1.CardApproved, Values: map[string]json.RawMessage{v1.CardValueFunctions: names}},
	}}
}

func TestPeerPolicyRequiresCurrentLocalAdmin(t *testing.T) {
	rooms, site, bot, _ := roomSetup(t)
	bot.policy = ChatPolicy{Enabled: true, AdminsOnly: true}
	owner := roomUser(t, "owner", "站长", false)
	site.users = append(site.users, owner)
	peer := PeerMember{UserID: owner.GetID().String(), Local: true}
	admin, err := rooms.checkPeerPolicy(t.Context(), "far.example", peer, false)
	require.NoError(t, err)
	require.True(t, admin)
	peer.Local = false
	_, err = rooms.checkPeerPolicy(t.Context(), "far.example", peer, false)
	require.Error(t, err, "外站身份不能借用同编号的本站管理员")
	peer.Local, peer.UserID = true, site.users[0].GetID().String()
	_, err = rooms.checkPeerPolicy(t.Context(), "far.example", peer, false)
	require.Error(t, err, "本站普通成员不能续办")
}

func TestApproveAndContinuePeerAction(t *testing.T) {
	for _, scenario := range []string{"确认", "本人拒绝", "群主拒绝", "撤回申请", "申请过期", "批准了其他项", "授权收回", "授权到期", "原消息过期", "撤回原消息", "修改原消息", "管理员降级", "机器人离群", "持有方变更", "其他群的答复", "功能版本变更", "只听本站管理员", "对端指挥设置已收紧", "暂停使用", "关闭聊天室", "查不到指挥设置"} {
		t.Run(scenario, func(t *testing.T) {
			s, _, _ := setup(t)
			rooms, site, bot, _ := roomSetup(t)
			s.WithRooms(rooms)
			bot.finished = make(chan Result, 4)
			bot.policy.Enabled = true
			room, message, asker := shared.NewID(), shared.NewID(), site.users[0].GetID()
			target := roomUser(t, "advertiser", "发广告的人", false)
			site.users = append(site.users, target)
			at := time.Now()
			site.said = domainchat.ReconstructMessage(message, room, asker, domainchat.MessageText, "请他离开", nil, nil, nil, "k", nil, nil, nil, nil, nil, at, at)
			peers := &fakePeers{host: "far.example", cards: map[string]string{}, state: PeerCallState{Status: "pending", CardID: "confirm"}, members: []PeerMember{
				{UserID: asker.String(), Address: "boss@far.example", Role: v1.MemberRoleOwner},
				{UserID: target.GetID().String(), Address: "old@far.example", Role: v1.MemberRoleMember},
			}}
			peers.grants.Functions = []PeerFunction{peerFunction("member.kick", v1.FunctionRiskDanger, v1.FunctionScopeRoom, v1.FunctionAskLocalAdmin,
				map[string]v1.ParameterSchema{"target": {Type: "string", Format: v1.ParameterFormatUser}})}
			rooms.WithPeers(peers, peers)
			c := call("peer_member_kick", `{"target":"发广告的人"}`, "")
			c.Asker = &Asker{RoomID: room.String(), MessageID: message.String()}
			result := s.Execute(t.Context(), c)
			require.Equal(t, "confirmation_required", result.Status)
			require.Equal(t, peerOwner, result.Confirmation.Approver)
			require.Len(t, peers.asked, 1)
			require.Empty(t, peers.asked[0].RequestedBy, "不能把持有方的成员当成本站用户")
			require.Empty(t, peers.called)
			peers.grants.Granted = []PeerGranted{{Name: "member.kick"}}
			card := grantCard("member.kick")
			origin := room.String()
			past := at.Add(-time.Minute)
			switch scenario {
			case "只听本站管理员":
				bot.policy.AdminsOnly = true
			case "对端指挥设置已收紧":
				bot.policy.PeerAdminsOnly = map[string]bool{peers.host: true}
			case "暂停使用":
				pauses := testPauses{}
				rooms.WithGrantPauses(pauses)
				require.NoError(t, pauses.SetPaused(t.Context(), site.bot.UserID(), peers.host, room, []string{"member.kick"}, true))
			case "关闭聊天室":
				bot.policy.Enabled = false
			case "查不到指挥设置":
				bot.policyErr = errors.New("连接中断")
			case "群主拒绝":
				card.Content.Result.Status = v1.CardRejected
			case "撤回申请":
				card.Content.Result.Status = v1.CardWithdrawn
			case "申请过期":
				card.Content.Result.Status = v1.CardExpired
			case "批准了其他项":
				card = grantCard("message.redact")
			case "授权收回":
				peers.grants.Granted = nil
			case "授权到期":
				peers.grants.Granted[0].ExpiresAt = &past
			case "原消息过期":
				peers.action.Deadline = past
			case "撤回原消息":
				require.NoError(t, site.said.Delete(asker, at))
			case "修改原消息":
				require.NoError(t, site.said.Edit("别踢了", nil, at.Add(time.Second)))
			case "管理员降级":
				peers.members[0].Role = v1.MemberRoleMember
			case "机器人离群":
				site.member = false
			case "持有方变更":
				peers.host = "different.example"
			case "其他群的答复":
				origin = shared.NewID().String()
			case "功能版本变更":
				peers.grants.Functions[0].Revision = "new"
			default:
				// 等待期间又有人改成相同昵称，绝不能按名称重新选人。
				twin := roomUser(t, "twin", "发广告的人", false)
				site.users = append(site.users, twin)
				peers.members = append(peers.members, PeerMember{UserID: twin.GetID().String(), Address: "new@far.example"})
			}
			for range 2 {
				require.NoError(t, rooms.finishPeerCard(origin, card)(t.Context()))
			}
			require.Len(t, peers.asked, 1)
			require.Len(t, bot.finished, 1)
			res := <-bot.finished
			if scenario != "确认" && scenario != "本人拒绝" {
				require.Empty(t, peers.called)
				if scenario == "群主拒绝" {
					require.Equal(t, "rejected", res.Status)
				} else {
					require.Equal(t, "error", res.Status)
				}
				return
			}
			require.Len(t, peers.called, 1)
			require.JSONEq(t, `{"target":"old@far.example"}`, string(peers.called[0].Arguments))
			require.Equal(t, "confirmation_required", res.Status)
			require.Empty(t, res.Confirmation.Approver)
			require.True(t, res.Confirmation.Danger)
			require.Equal(t, c.ID, peers.cards["confirm"])
			card.ID, card.Content.Kind = "confirm", v1.CardKindConfirm
			card.Content.Result.Status = v1.CardDone
			want := "ok"
			if scenario == "本人拒绝" {
				card.Content.Result.Status, want = v1.CardRejected, "rejected"
			}
			for range 2 {
				require.NoError(t, rooms.finishPeerCard(origin, card)(t.Context()))
			}
			require.Len(t, bot.finished, 1)
			require.Equal(t, want, (<-bot.finished).Status)
			require.Len(t, peers.called, 1)
		})
	}
}
