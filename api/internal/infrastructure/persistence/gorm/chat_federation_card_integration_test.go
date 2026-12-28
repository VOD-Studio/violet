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
	"violet-api/internal/domain/chat"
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
		mute := []string{"member.mute"}
		functions := appchat.NewFederationBotFunctions(repo, []string{"message.redact", "member.kick", "member.mute"}, mute, mute, false)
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

	peers := inframofubot.NewPeers(repoB, addrB.local, sidecarTestSecret, "site-b.example")
	localRoom := shared.IDFromUUID(mirror)
	roomGranted, err := peers.Grants(ctx, localRoom, bot)
	require.NoError(t, err)
	require.Len(t, roomGranted.Granted, 1)
	require.Equal(t, "message.redact", roomGranted.Granted[0].Name)
	require.NotNil(t, roomGranted.Granted[0].ExpiresAt)
	require.True(t, roomGranted.Granted[0].ExpiresAt.Equal(*approved.Content.Result.ExpiresAt))
	siteGranted, err := peers.SiteGrants(ctx, "site-a.example", bot)
	require.NoError(t, err)
	require.Empty(t, siteGranted.Granted, "只给当前群的授权不能算作全站已获准")
	require.Nil(t, siteGranted.Request)

	revoke, err := json.Marshal(map[string]string{"actor_local_user_id": owner.String()})
	require.NoError(t, err)
	require.Equal(t, http.StatusNoContent, sidecarTestCall(t, http.MethodPost, addrA.local+"/local/v1/cards/"+url.PathEscape(approved.ID)+"/revoke", revoke))
	card(repoB, mirror, v1.CardRevoked)

	// 管理员在 MofuBot 后台替机器人申请 A 的全部群里的权限，卡片发在它们共有的群里。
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
	asked, err := peers.RequestGrants(ctx, in, bot, appmofubot.PeerGrantRequest{Scope: "site", Functions: []string{"message.redact"}, Reason: "帮忙管管广告"})
	require.NoError(t, err)
	require.NotEmpty(t, asked.Request.CardID)
	grants, err := peers.SiteGrants(ctx, "site-a.example", bot)
	require.NoError(t, err)
	require.Equal(t, "pending", grants.Request.Status)
	require.Equal(t, "帮忙管管广告", grants.Request.Reason)
	require.Equal(t, []string{"message.redact"}, grants.Request.Functions)
	require.False(t, grants.Request.CreatedAt.IsZero())

	roomAsked, err := peers.RequestGrants(ctx, localRoom, bot, appmofubot.PeerGrantRequest{Scope: "room", Functions: []string{"member.kick"}})
	require.NoError(t, err)
	require.NotNil(t, roomAsked.Request)
	require.Equal(t, "pending", roomAsked.Request.Status)
	require.NotEqual(t, asked.Request.CardID, roomAsked.Request.CardID)
	pendingUntil := func() *time.Time {
		list, err := peers.SharedRooms(ctx, []string{"site-a.example"}, bot, 10)
		require.NoError(t, err)
		require.Len(t, list["site-a.example"], 1)
		return list["site-a.example"][0].PendingUntil
	}
	require.Eventually(t, func() bool { return pendingUntil() != nil }, 12*time.Second, 100*time.Millisecond, "列表标出还有申请待答复的群")
	require.WithinDuration(t, roomAsked.Request.ExpiresAt, *pendingUntil(), time.Second)
	own, err := peers.GrantCard(ctx, roomAsked.Request.CardID, bot)
	require.NoError(t, err)
	require.NotNil(t, own)
	require.Equal(t, v1.FunctionScopeRoom, own.Content.Scope)
	own, err = peers.GrantCard(ctx, roomAsked.Request.CardID, preseedBot(t, b))
	require.NoError(t, err)
	require.Nil(t, own, "不返回别的机器人的卡片")
	require.NoError(t, peers.WithdrawRoomGrants(ctx, localRoom, bot))
	require.Eventually(t, func() bool { return pendingUntil() == nil }, 12*time.Second, 100*time.Millisecond, "撤回后不再标出，也不把全站申请算进来")
	roomGrants, err := peers.Grants(ctx, localRoom, bot)
	require.NoError(t, err)
	require.NotNil(t, roomGrants.Request)
	require.Equal(t, "withdrawn", roomGrants.Request.Status)
	require.Equal(t, roomAsked.Request.CardID, roomGrants.Request.CardID)
	grants, err = peers.SiteGrants(ctx, "site-a.example", bot)
	require.NoError(t, err)
	require.NotNil(t, grants.Request)
	require.Equal(t, "pending", grants.Request.Status, "撤回单群申请后，全站申请仍待答复")

	require.NoError(t, peers.WithdrawGrants(ctx, "site-a.example", bot))
	grants, err = peers.SiteGrants(ctx, "site-a.example", bot)
	require.NoError(t, err)
	require.Equal(t, "withdrawn", grants.Request.Status)

	t.Run("来源站站长不是群管，申请禁言自己", func(t *testing.T) {
		require.NoError(t, b.Exec("UPDATE users SET role = 'admin' WHERE id = ?", guest.UUID()).Error)
		pending := func(repo *ChatFederationRepository, room uuid.UUID, accept func(*appchat.FederationCard) bool) uuid.UUID {
			t.Helper()
			var id uuid.UUID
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
					c, err := repo.Card(ctx, room, id)
					if err == nil && c != nil && c.Content.Result == nil && accept(c) {
						return true
					}
				}
				return false
			}, 12*time.Second, 100*time.Millisecond, "待答复的卡片应跨站可见")
			return id
		}
		approve := func(repo *ChatFederationRepository, room, message uuid.UUID, actor shared.ID, values map[string]json.RawMessage) error {
			_, err := repo.RichAction(ctx, room, actor.UUID(), appchat.FederationRichAction{
				Kind: "card", TxnID: uuid.NewString(), TargetID: message.String(),
				Answer: &appchat.FederationCardAnswer{Action: v1.CardApprove, Values: values},
			})
			return err
		}
		const mute = "member.mute"
		ask, err := peers.RequestGrants(ctx, localRoom, bot, appmofubot.PeerGrantRequest{
			Scope: "room", RequestedBy: guest.String(), Functions: []string{mute},
		})
		require.NoError(t, err)
		require.NotNil(t, ask.Request)
		requestID := pending(repoA, room, func(c *appchat.FederationCard) bool { return c.ID == ask.Request.CardID })
		require.NoError(t, approve(repoA, room, requestID, owner, map[string]json.RawMessage{
			"functions": json.RawMessage(`["member.mute"]`), "duration": json.RawMessage(`"7d"`),
		}))
		var rev string
		require.Eventually(t, func() bool {
			state, err := peers.Grants(ctx, localRoom, bot)
			if err != nil || !state.CanRelease || len(state.Granted) != 1 || state.Granted[0].Name != mute || state.Granted[0].Delegated {
				return false
			}
			for _, f := range state.Functions {
				if f.Name == mute && f.Approval && f.Delegation {
					rev = f.Revision
				}
			}
			return rev != ""
		}, 12*time.Second, 200*time.Millisecond, "允许申请委托并不等于已经委托")

		msg, err := chat.NewTextMessage(localRoom, guest, "@(bot:"+bot.String()+") 把我禁言一分钟", "mute-me", time.Now(), nil)
		require.NoError(t, err)
		_, err = NewChatRepository(b).SaveMessage(ctx, msg, []shared.ID{guest, bot}, nil)
		require.NoError(t, err)
		var address string
		require.Eventually(t, func() bool {
			addr, err := peers.MessageAddress(ctx, localRoom, msg.ID())
			address = addr
			return err == nil && addr != ""
		}, 12*time.Second, 100*time.Millisecond)

		args, err := json.Marshal(map[string]any{"target": guest.String() + "@site-b.example", "muted": true, "minutes": 1})
		require.NoError(t, err)
		call, err := peers.Call(ctx, localRoom, bot, appmofubot.PeerCall{
			Function: mute, Arguments: args, MessageID: address, RequestApproval: true, Revision: rev, OperatorLocalUserID: guest.String(),
		})
		require.NoError(t, err)
		require.NotEmpty(t, call.Approver)
		forCall := func(c *appchat.FederationCard) bool { return c.ID == call.CardID }
		require.ErrorIs(t, approve(repoB, mirror, pending(repoB, mirror, forCall), guest, nil), federationForbidden)
		require.NoError(t, approve(repoA, room, pending(repoA, room, forCall), owner, nil))
		confirm := pending(repoB, mirror, func(c *appchat.FederationCard) bool {
			return c.ID != call.CardID && c.Content.Kind == v1.CardKindConfirm && c.Content.ReplyTo == address
		})
		muted := func() bool {
			members, err := repoB.Members(ctx, mirror)
			if err == nil {
				for _, m := range members.Items {
					if m.LocalUserID == guest.String() && m.Role == v1.MemberRoleMember {
						return m.Muted && m.MutedUntil != nil
					}
				}
			}
			return false
		}
		require.False(t, muted(), "单次审批后仍要等本人确认")
		require.NoError(t, approve(repoB, mirror, confirm, guest, nil))
		require.Eventually(t, muted, 12*time.Second, 100*time.Millisecond, "真实禁言回写，不提升群角色")
		released, err := peers.ReleaseGrants(ctx, "site-a.example", localRoom, bot, []string{mute})
		require.NoError(t, err)
		require.Empty(t, released.Granted)
	})
}

func TestChatFederationGrantRooms(t *testing.T) {
	ctx := t.Context()
	db := setupIntegrationDB(t)
	repo := NewChatFederationRepository(db, "site-b.example")
	owner, bot := preseedAuthor(t, db), preseedBot(t, db)
	const far, other, local = "site-a.example", "site-c.example", "site-b.example"
	at := time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC)
	addRoom := func(domain, title, kind, role string, readOnly, joined bool, left *time.Time) uuid.UUID {
		t.Helper()
		at = at.Add(time.Minute)
		id := uuid.New()
		require.NoError(t, db.Create(&model.ChatConversation{
			ID: id, Kind: kind, Title: title, OwnerID: owner.UUID(), UpdatedAt: at,
		}).Error)
		require.NoError(t, db.Exec(`INSERT INTO chat_federation_rooms (room_id, federation_id, owner_domain, role, read_only)
			VALUES (?, ?, ?, ?, ?)`, id, id.String()+"@"+domain, domain, role, readOnly).Error)
		if joined {
			require.NoError(t, db.Create(&model.ChatConversationMember{
				ConversationID: id, UserID: bot.UUID(), Role: "member", LeftAt: left,
			}).Error)
		}
		return id
	}
	older := addRoom(far, "旧群", "room", "mirror", false, true, nil)
	latest := addRoom(far, " ", "room", "mirror", false, true, nil)
	otherRoom := addRoom(other, "另一站的群", "room", "mirror", false, true, nil)
	leftAt := at.Add(time.Hour)
	left := addRoom(far, "已经退出", "room", "mirror", false, true, &leftAt)
	readOnly := addRoom(far, "只读群", "room", "mirror", true, true, nil)
	direct := addRoom(far, "私聊", "direct", "mirror", false, true, nil)
	nonMember := addRoom(far, "没有加入", "room", "mirror", false, false, nil)
	owned := addRoom(local, "自己站上的群", "room", "owner", false, true, nil)

	list, err := repo.SharedRooms(ctx, []string{far, other, local}, bot.UUID(), 1)
	require.NoError(t, err)
	require.Equal(t, map[string][]appmofubot.GrantRoom{
		far:   {{ID: latest.String(), Name: latest.String()}},
		other: {{ID: otherRoom.String(), Name: "另一站的群"}},
	}, list, "每个对端分别限制数量；只列出还在的、可写的对端群")
	list, err = repo.SharedRooms(ctx, []string{far}, bot.UUID(), 10)
	require.NoError(t, err)
	require.Equal(t, []appmofubot.GrantRoom{{ID: latest.String(), Name: latest.String()}, {ID: older.String(), Name: "旧群"}}, list[far])

	for _, test := range []struct {
		site string
		room uuid.UUID
		ok   bool
	}{
		{far, latest, true},
		{far, older, true},
		{far, otherRoom, false},
		{far, left, false},
		{far, readOnly, false},
		{far, direct, false},
		{far, nonMember, false},
		{local, owned, false},
	} {
		ok, err := repo.HasSharedRoom(ctx, test.site, test.room, bot.UUID())
		require.NoError(t, err)
		require.Equal(t, test.ok, ok, "site=%s room=%s", test.site, test.room)
	}
}
