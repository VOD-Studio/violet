package gorm

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	appmofubot "violet-api/internal/application/mofubot"
	"violet-api/internal/domain/shared"
	inframofubot "violet-api/internal/infrastructure/mofubot"
	"violet-api/internal/infrastructure/persistence/gorm/model"
	chathttp "violet-api/internal/interfaces/http/handler/chat"
)

// 站点 B 的机器人向站点 A 申请权限：卡片出现在两站，只有 A 的站长能答复，结果与收回都会写回同一条消息。
func TestChatFederationSidecarCard(t *testing.T) {
	binary := os.Getenv("KIZUNA_TEST_BIN")
	if binary == "" {
		t.Skip("set KIZUNA_TEST_BIN to the Kizuna executable")
	}
	ctx := context.Background()
	a, b := setupIntegrationDB(t), setupIntegrationDB(t)
	owner, member, guest, bot := preseedAuthor(t, a), preseedAuthor(t, a), preseedAuthor(t, b), preseedBot(t, b)
	require.NoError(t, a.Exec("UPDATE users SET role = 'admin' WHERE id = ?", owner.UUID()).Error)
	require.NoError(t, b.Exec("UPDATE users SET display_name = '莫芙' WHERE id = ?", bot.UUID()).Error)
	room := uuid.New()
	require.NoError(t, a.Create(&model.ChatConversation{ID: room, Kind: "room", Title: "跨站群聊", OwnerID: owner.UUID()}).Error)
	for id, role := range map[shared.ID]string{owner: "owner", member: "member"} {
		require.NoError(t, a.Create(&model.ChatConversationMember{ConversationID: room, UserID: id.UUID(), Role: role}).Error)
	}
	repoA, repoB := NewChatFederationRepository(a, "site-a.example"), NewChatFederationRepository(b, "site-b.example")
	for _, repo := range []*ChatFederationRepository{repoA, repoB} {
		repo.WithSiteAdmin(func(role string, root bool) bool { return root || role == "admin" })
	}
	serve := func(repo *ChatFederationRepository, domain string) federationSidecarAddresses {
		return startFederationTestSite(t, binary, domain, chathttp.FederationAdapter(repo, sidecarTestSecret, t.TempDir(), nil, nil, nil, nil))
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
	var mirror uuid.UUID
	require.Eventually(t, func() bool {
		found, err := repoB.Mirror(ctx, federated.FederationRoomID)
		if err != nil {
			return false
		}
		mirror = uuid.MustParse(found.LocalRoomID)
		return repoB.CanControl(ctx, mirror, guest.UUID(), false) == nil && federationMember(b, mirror, bot.UUID(), false) == nil
	}, 12*time.Second, 100*time.Millisecond, "room, member and bot reach the mirror")

	request, err := json.Marshal(map[string]any{
		"local_room_id": mirror.String(), "functions": []string{"message.redact", "member.kick"}, "reason": "帮忙管管广告", "requested_by_local_user_id": guest.String(),
	})
	require.NoError(t, err)
	res := sidecarTestCall(t, http.MethodPut, addrB.local+"/local/v1/bots/"+bot.String()+"/peer-grants", request)
	require.Equal(t, http.StatusOK, res)

	card := func(repo *ChatFederationRepository, room uuid.UUID, status v1.CardStatus) (uuid.UUID, *appchat.FederationCard) {
		t.Helper()
		var id uuid.UUID
		var found *appchat.FederationCard
		require.Eventually(t, func() bool {
			page, err := repo.Messages(ctx, room, "", "", 20)
			if err != nil {
				return false
			}
			for _, item := range page.Items {
				if item.EventType != v1.EventExtCardCreate {
					continue
				}
				id = uuid.MustParse(item.LocalMessageID)
				found, err = repo.Card(ctx, room, id)
				if err != nil || found == nil || item.Edited {
					return false
				}
				if found.Content.Result == nil {
					return status == v1.CardPending
				}
				return found.Content.Result.Status == status
			}
			return false
		}, 12*time.Second, 100*time.Millisecond, "card becomes %s", status)
		return id, found
	}
	onA, shown := card(repoA, room, v1.CardPending)
	card(repoB, mirror, v1.CardPending)
	require.Equal(t, bot.String()+"@site-b.example", shown.Bot)
	require.Equal(t, guest.String()+"@site-b.example", shown.Content.RequestedBy)
	require.Equal(t, "莫芙", shown.People[shown.Bot].Name)
	require.Contains(t, shown.People, shown.Content.RequestedBy)
	var row model.ChatMessage
	require.NoError(t, a.First(&row, "id = ?", onA).Error)
	require.Equal(t, appchat.FederationCardPrefix+shown.Content.Title, row.Content)

	answer := func(repo *ChatFederationRepository, room, message uuid.UUID, actor shared.ID) error {
		_, err := repo.RichAction(ctx, room, actor.UUID(), appchat.FederationRichAction{
			Kind: "card", TxnID: uuid.NewString(), TargetID: message.String(),
			Answer: &appchat.FederationCardAnswer{Action: v1.CardApprove, Values: map[string]json.RawMessage{
				"functions": json.RawMessage(`["message.redact"]`), "duration": json.RawMessage(`"7d"`),
			}},
		})
		return err
	}
	require.Equal(t, federationForbidden, answer(repoA, room, onA, member), "普通成员不能答复")
	require.NoError(t, answer(repoA, room, onA, owner))
	_, approved := card(repoA, room, v1.CardApproved)
	require.Equal(t, owner.String()+"@site-a.example", approved.Content.Result.AnsweredBy)
	require.JSONEq(t, `["message.redact"]`, string(approved.Content.Result.Values["functions"]))
	require.NotNil(t, approved.Content.Result.ExpiresAt)
	card(repoB, mirror, v1.CardApproved)
	require.Equal(t, federationConflict, answer(repoA, room, onA, owner), "答复过的卡片不能再答复")

	revoke, err := json.Marshal(map[string]string{"actor_local_user_id": owner.String()})
	require.NoError(t, err)
	require.Equal(t, http.StatusNoContent, sidecarTestCall(t, http.MethodPost, addrA.local+"/local/v1/cards/"+url.PathEscape(approved.ID)+"/revoke", revoke))
	card(repoB, mirror, v1.CardRevoked)

	// 管理员在 MofuBot 后台替机器人申请 A 的全部群里的权限，卡片发在它们共有的群里。
	peers := inframofubot.NewPeers(repoB, addrB.local, sidecarTestSecret, "site-b.example")
	sites, err := peers.Sites(ctx)
	require.NoError(t, err)
	require.Equal(t, []string{"site-a.example"}, sites)
	_, ok, err := peers.SharedRoom(ctx, "site-a.example", preseedBot(t, b))
	require.NoError(t, err)
	require.False(t, ok, "不在群里的机器人没有地方发卡片")
	in, ok, err := peers.SharedRoom(ctx, "site-a.example", bot)
	require.NoError(t, err)
	require.True(t, ok)
	require.Equal(t, mirror, in.UUID())
	asked, err := peers.RequestGrants(ctx, in, bot, appmofubot.PeerGrantRequest{Scope: "site", All: true, Reason: "帮忙管管广告"})
	require.NoError(t, err)
	require.NotEmpty(t, asked.Request.CardID)
	grants, err := peers.SiteGrants(ctx, "site-a.example", bot)
	require.NoError(t, err)
	require.Equal(t, "pending", grants.Request.Status)
	require.Equal(t, "帮忙管管广告", grants.Request.Reason)
	require.NotEmpty(t, grants.Request.Functions)
	require.False(t, grants.Request.CreatedAt.IsZero())
	require.NoError(t, peers.WithdrawGrants(ctx, "site-a.example", bot))
	grants, err = peers.SiteGrants(ctx, "site-a.example", bot)
	require.NoError(t, err)
	require.Equal(t, "withdrawn", grants.Request.Status)
}
