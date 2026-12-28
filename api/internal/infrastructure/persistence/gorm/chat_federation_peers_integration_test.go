package gorm

import (
	"context"
	"encoding/json"
	"os"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	appmofubot "violet-api/internal/application/mofubot"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	inframofubot "violet-api/internal/infrastructure/mofubot"
	"violet-api/internal/infrastructure/persistence/gorm/model"
	chathttp "violet-api/internal/interfaces/http/handler/chat"
)

// 站点 B 的机器人替本站用户向持有方 A 申请权限，获准后按 A 站群主的要求撤回消息。
func TestChatFederationSidecarPeers(t *testing.T) {
	binary := os.Getenv("KIZUNA_TEST_BIN")
	if binary == "" {
		t.Skip("set KIZUNA_TEST_BIN to the Kizuna executable")
	}
	ctx := context.Background()
	a, b := setupIntegrationDB(t), setupIntegrationDB(t)
	owner, guest, bot := preseedAuthor(t, a), preseedAuthor(t, b), preseedBot(t, b)
	room := uuid.New()
	require.NoError(t, a.Create(&model.ChatConversation{ID: room, Kind: "room", Title: "跨站群聊", OwnerID: owner.UUID()}).Error)
	require.NoError(t, a.Create(&model.ChatConversationMember{ConversationID: room, UserID: owner.UUID(), Role: "owner"}).Error)
	repoA, repoB := NewChatFederationRepository(a, "site-a.example"), NewChatFederationRepository(b, "site-b.example")
	serve := func(repo *ChatFederationRepository, domain string) federationSidecarAddresses {
		functions := appchat.NewFederationBotFunctions(repo, []string{"message.redact", "member.kick"}, nil, nil, false)
		return startFederationTestSite(t, binary, domain, chathttp.FederationAdapter(repo, sidecarTestSecret, t.TempDir(), nil, nil, nil, nil, functions))
	}
	addrA, addrB := serve(repoA, "site-a.example"), serve(repoB, "site-b.example")
	sidecarTestRequest(t, addrA.local, "/local/v1/peers", map[string]any{"domain": "site-b.example", "endpoint": addrB.public, "allow_insecure_http": true}, new(map[string]any))
	sidecarTestRequest(t, addrB.local, "/local/v1/peers", map[string]any{"domain": "site-a.example", "endpoint": addrA.public, "allow_insecure_http": true}, new(map[string]any))
	var federated v1.Room
	sidecarTestRequest(t, addrA.local, "/local/v1/rooms/"+room.String()+"/federate", map[string]string{"actor_local_user_id": owner.String()}, &federated)
	for _, id := range []shared.ID{guest, bot} {
		_, err := repoA.Invite(ctx, room, v1.InviteRemoteUserRequest{ActorLocalUserID: owner.String(), TargetFederationID: id.String() + "@site-b.example", TxnID: "invite-" + id.String()})
		require.NoError(t, err)
	}
	var mirror shared.ID
	require.Eventually(t, func() bool {
		found, err := repoB.Mirror(ctx, federated.FederationRoomID)
		if err != nil {
			return false
		}
		mirror = shared.MustParseID(found.LocalRoomID)
		return repoB.CanControl(ctx, mirror.UUID(), guest.UUID(), false) == nil && federationMember(b, mirror.UUID(), bot.UUID(), false) == nil
	}, 12*time.Second, 100*time.Millisecond, "room, member and bot reach the mirror")

	peers := inframofubot.NewPeers(repoB, addrB.local, sidecarTestSecret, "site-b.example")
	host, err := peers.Host(ctx, mirror)
	require.NoError(t, err)
	require.Equal(t, "site-a.example", host)
	host, err = inframofubot.NewPeers(repoA, addrA.local, sidecarTestSecret, "site-a.example").Host(ctx, shared.IDFromUUID(room))
	require.NoError(t, err)
	require.Empty(t, host, "本站持有的聊天室不需要申请")
	host, err = peers.Host(ctx, shared.NewID())
	require.NoError(t, err)
	require.Empty(t, host)
	members, err := peers.Members(ctx, mirror)
	require.NoError(t, err)
	require.Contains(t, members, appmofubot.PeerMember{UserID: guest.String(), Address: guest.String() + "@site-b.example", Local: true, Role: v1.MemberRoleMember})

	state, err := peers.RequestGrants(ctx, mirror, bot, appmofubot.PeerGrantRequest{Scope: "room", Functions: []string{"message.redact"}, Reason: "帮忙管管广告", RequestedBy: guest.String()})
	require.NoError(t, err)
	require.NotNil(t, state.Request)
	require.NotEmpty(t, state.Request.CardID)
	require.Empty(t, state.Granted)

	var card uuid.UUID
	require.Eventually(t, func() bool {
		page, err := repoA.Messages(ctx, room, state.Request.CardID, "", 1)
		if err != nil || len(page.Items) != 1 {
			return false
		}
		card = uuid.MustParse(page.Items[0].LocalMessageID)
		return true
	}, 12*time.Second, 100*time.Millisecond, "card reaches the owner")
	_, err = repoA.RichAction(ctx, room, owner.UUID(), appchat.FederationRichAction{Kind: "card", TxnID: uuid.NewString(), TargetID: card.String(),
		Answer: &appchat.FederationCardAnswer{Action: v1.CardApprove, Values: map[string]json.RawMessage{"functions": json.RawMessage(`["message.redact"]`), "duration": json.RawMessage(`"always"`)}}})
	require.NoError(t, err)
	require.Eventually(t, func() bool {
		state, err = peers.Grants(ctx, mirror, bot)
		return err == nil && len(state.Granted) == 1 && state.Granted[0].Name == "message.redact"
	}, 12*time.Second, 200*time.Millisecond, "permission is granted")

	// A 站群主发一条广告，再 @ 机器人撤回它。
	hostChat := NewChatRepository(a)
	say := func(key, text string) {
		t.Helper()
		message, err := domainchat.NewTextMessage(shared.IDFromUUID(room), owner, text, key, time.Now(), nil)
		require.NoError(t, err)
		_, err = hostChat.SaveMessage(ctx, message, []shared.ID{owner}, nil)
		require.NoError(t, err)
	}
	say("ad", "快来领红包")
	var shadow model.User
	require.NoError(t, a.First(&shadow, "federation_id = ?", bot.String()+"@site-b.example").Error)
	say("ask", "@("+shadow.Username+":"+shadow.ID.String()+") 撤回上一条")
	var ad, ask v1.MessageRecord
	require.Eventually(t, func() bool {
		page, err := repoB.Messages(ctx, mirror.UUID(), "", "", 20)
		if err != nil {
			return false
		}
		for _, item := range page.Items {
			if item.EventType != v1.EventMessageText {
				continue
			}
			if item.FallbackText == "快来领红包" {
				ad = item
			} else {
				ask = item
			}
		}
		return ad.FederationID != "" && ask.FederationID != ""
	}, 12*time.Second, 100*time.Millisecond, "messages reach the mirror")
	address, err := peers.MessageAddress(ctx, mirror, shared.MustParseID(ask.LocalMessageID))
	require.NoError(t, err)
	require.Equal(t, ask.FederationID, address)
	arguments, err := json.Marshal(map[string]string{"target": ad.FederationID})
	require.NoError(t, err)
	done, err := peers.Call(ctx, mirror, bot, appmofubot.PeerCall{Function: "message.redact", Arguments: arguments, MessageID: address})
	require.NoError(t, err)
	require.Equal(t, "done", done.Status)
	require.Eventually(t, func() bool {
		address, err := peers.MessageAddress(ctx, mirror, shared.MustParseID(ad.LocalMessageID))
		return err == nil && address == ""
	}, 12*time.Second, 100*time.Millisecond, "the message is taken back")

	_, err = peers.Call(ctx, mirror, bot, appmofubot.PeerCall{Function: "member.kick", Arguments: json.RawMessage(`{"target":"x@site-a.example"}`), MessageID: address})
	status, _ := appchat.FederationStatus(err)
	require.Equal(t, 403, status, "没有获准的功能不能用")
}
