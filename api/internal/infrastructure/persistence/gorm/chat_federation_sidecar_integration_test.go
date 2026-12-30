package gorm

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color/palette"
	"image/gif"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	appchat "violet-api/internal/application/chat"
	chat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/upload"
	"violet-api/internal/infrastructure/persistence/gorm/model"
	chathttp "violet-api/internal/interfaces/http/handler/chat"
)

const sidecarTestSecret = "adapter-secret-for-violet-integration"

func TestChatFederationSidecarInterop(t *testing.T) {
	binary := os.Getenv("KIZUNA_TEST_BIN")
	if binary == "" {
		t.Skip("set KIZUNA_TEST_BIN to the Kizuna executable")
	}
	ctx := context.Background()
	a, b := setupIntegrationDB(t), setupIntegrationDB(t)
	owner, guest := preseedAuthor(t, a), preseedAuthor(t, b)
	room := uuid.New()
	require.NoError(t, a.Create(&model.ChatConversation{ID: room, Kind: "room", Title: "跨站群聊", OwnerID: owner.UUID()}).Error)
	require.NoError(t, a.Create(&model.ChatConversationMember{ConversationID: room, UserID: owner.UUID(), Role: "owner"}).Error)
	addrA, addrB := startFederationTestSidecar(t, binary, a, "site-a.example", t.TempDir()), startFederationTestSidecar(t, binary, b, "site-b.example", t.TempDir())
	sidecarTestRequest(t, addrA.local, "/local/v1/peers", map[string]any{
		"domain": "site-b.example", "endpoint": addrB.public, "allow_insecure_http": true,
	}, new(map[string]any))
	sidecarTestRequest(t, addrB.local, "/local/v1/peers", map[string]any{
		"domain": "site-a.example", "endpoint": addrA.public, "allow_insecure_http": true,
	}, new(map[string]any))

	var federated v1.Room
	sidecarTestRequest(t, addrA.local, "/local/v1/rooms/"+room.String()+"/federate",
		map[string]string{"actor_local_user_id": owner.String()}, &federated)
	repoA, repoB := NewChatFederationRepository(a, "site-a.example"), NewChatFederationRepository(b, "site-b.example")
	_, err := repoA.Invite(ctx, room, v1.InviteRemoteUserRequest{ActorLocalUserID: owner.String(),
		TargetFederationID: guest.String() + "@site-b.example", TxnID: "invite-guest"})
	require.NoError(t, err)

	var mirrorID shared.ID
	require.Eventually(t, func() bool {
		mirror, err := repoB.Mirror(ctx, federated.FederationRoomID)
		if err != nil {
			return false
		}
		mirrorID, _ = shared.ParseID(mirror.LocalRoomID)
		_, err = NewChatRepository(b).FindByIDForMember(ctx, mirrorID, guest)
		return err == nil
	}, 12*time.Second, 100*time.Millisecond, "remote room and local membership")

	hostRepo := NewChatRepository(a)
	message, err := chat.NewTextMessage(shared.IDFromUUID(room), owner, "你好，远端用户", "host-message", time.Now(), nil)
	require.NoError(t, err)
	_, err = hostRepo.SaveMessage(ctx, message, []shared.ID{owner}, nil)
	require.NoError(t, err)
	var remote v1.MessageRecord
	require.Eventually(t, func() bool {
		page, err := repoB.Messages(ctx, mirrorID.UUID(), "", "", 20)
		if err != nil || len(page.Items) != 1 {
			return false
		}
		remote = page.Items[0]
		return remote.FallbackText == "你好，远端用户" && remote.FederationID != ""
	}, 12*time.Second, 100*time.Millisecond, "federated text delivery")
	require.NoError(t, message.Delete(owner, time.Now()))
	_, err = hostRepo.DeleteMessage(ctx, message, nil)
	require.NoError(t, err)
	require.Eventually(t, func() bool {
		page, err := repoB.Messages(ctx, mirrorID.UUID(), remote.FederationID, "", 20)
		return err == nil && len(page.Items) == 1 && page.Items[0].Redacted && string(page.Items[0].Content) == "{}"
	}, 12*time.Second, 100*time.Millisecond, "federated redaction")

	var dm v1.Room
	sidecarTestRequest(t, addrA.local, "/local/v1/direct-messages", map[string]string{
		"initiator_local_user_id": owner.String(), "target_federation_id": guest.String() + "@site-b.example", "txn_id": "direct-message",
	}, &dm)
	require.Equal(t, v1.RoomKindDirect, dm.Kind)
	require.Eventually(t, func() bool {
		mirror, err := repoB.Mirror(ctx, dm.FederationRoomID)
		if err != nil {
			return false
		}
		id, err := shared.ParseID(mirror.LocalRoomID)
		if err != nil {
			return false
		}
		_, err = NewChatRepository(b).FindByIDForMember(ctx, id, guest)
		return err == nil
	}, 12*time.Second, 100*time.Millisecond, "private room reaches the accepting user")

	privateRoom, err := repoB.Mirror(ctx, dm.FederationRoomID)
	require.NoError(t, err)
	privateMessage, err := chat.NewTextMessage(shared.MustParseID(privateRoom.LocalRoomID), guest, "私聊回复", "guest-dm", time.Now(), nil)
	require.NoError(t, err)
	_, err = NewChatRepository(b).SaveMessage(ctx, privateMessage, []shared.ID{guest}, nil)
	require.NoError(t, err)
	require.Eventually(t, func() bool {
		page, err := repoA.Messages(ctx, uuid.MustParse(dm.LocalRoomID), "", "", 20)
		return err == nil && len(page.Items) == 1 && page.Items[0].FallbackText == "私聊回复"
	}, 12*time.Second, 100*time.Millisecond, "private text returns from the mirror to its owner")

	require.NoError(t, a.Exec("UPDATE users SET display_name = ? WHERE id = ?", "联邦新昵称", owner.UUID()).Error)
	require.Eventually(t, func() bool {
		profile, err := repoB.Shadow(ctx, owner.String()+"@site-a.example")
		return err == nil && profile.DisplayName == "联邦新昵称"
	}, 12*time.Second, 100*time.Millisecond, "profile changes propagate after commit")

	guestRepo := NewChatRepository(b)
	guestCtx := chat.WithFederationActor(ctx, guest)
	require.NoError(t, guestRepo.LeaveMember(guestCtx, shared.MustParseID(privateRoom.LocalRoomID), guest, chat.MemberMember, time.Now()))
	require.NoError(t, guestRepo.LeaveMember(guestCtx, mirrorID, guest, chat.MemberMember, time.Now()))
	guestAddress := guest.String() + "@site-b.example"
	for _, localRoom := range []uuid.UUID{room, uuid.MustParse(dm.LocalRoomID)} {
		require.Eventually(t, func() bool {
			members, err := repoA.Members(ctx, localRoom)
			if err != nil {
				return false
			}
			for _, member := range members.Items {
				if member.FederationID == guestAddress {
					return !member.Active
				}
			}
			return false
		}, 12*time.Second, 100*time.Millisecond, "leaving reaches the room owner")
	}
	guestUsers := NewUserRepository(b)
	guestAccount, err := guestUsers.FindByID(ctx, guest)
	require.NoError(t, err)
	guestAccount.Delete(time.Now())
	require.NoError(t, guestUsers.Save(ctx, guestAccount))
	require.Eventually(t, func() bool {
		profile, err := repoA.Shadow(ctx, guestAddress)
		return err == nil && profile.Anonymized && profile.DisplayName == "已注销用户"
	}, 12*time.Second, 100*time.Millisecond, "former federated members are anonymized on the peer")
}

// 自动账号的表情图片要能在对端显示：两个方向都核对附件元数据，并从对端边车读回原图。
func TestChatFederationSidecarBotImage(t *testing.T) {
	binary := os.Getenv("KIZUNA_TEST_BIN")
	if binary == "" {
		t.Skip("set KIZUNA_TEST_BIN to the Kizuna executable")
	}
	ctx := context.Background()
	var animation bytes.Buffer
	frame := image.NewPaletted(image.Rect(0, 0, 8, 8), palette.Plan9)
	require.NoError(t, gif.EncodeAll(&animation, &gif.GIF{Image: []*image.Paletted{frame, frame}, Delay: []int{10, 10}}))
	picture := animation.Bytes()
	a, b := setupIntegrationDB(t), setupIntegrationDB(t)
	uploadsA, uploadsB := t.TempDir(), t.TempDir()
	owner, guest := preseedAuthor(t, a), preseedAuthor(t, b)
	botA, botB := preseedBot(t, a), preseedBot(t, b)
	room := uuid.New()
	require.NoError(t, a.Create(&model.ChatConversation{ID: room, Kind: "room", Title: "跨站群聊", OwnerID: owner.UUID()}).Error)
	require.NoError(t, a.Create(&model.ChatConversationMember{ConversationID: room, UserID: owner.UUID(), Role: "owner"}).Error)
	require.NoError(t, a.Create(&model.ChatConversationMember{ConversationID: room, UserID: botA.UUID(), Role: "member"}).Error)
	addrA, addrB := startFederationTestSidecar(t, binary, a, "site-a.example", uploadsA), startFederationTestSidecar(t, binary, b, "site-b.example", uploadsB)
	sidecarTestRequest(t, addrA.local, "/local/v1/peers", map[string]any{"domain": "site-b.example", "endpoint": addrB.public, "allow_insecure_http": true}, new(map[string]any))
	sidecarTestRequest(t, addrB.local, "/local/v1/peers", map[string]any{"domain": "site-a.example", "endpoint": addrA.public, "allow_insecure_http": true}, new(map[string]any))
	var federated v1.Room
	sidecarTestRequest(t, addrA.local, "/local/v1/rooms/"+room.String()+"/federate", map[string]string{"actor_local_user_id": owner.String()}, &federated)
	repoA, repoB := NewChatFederationRepository(a, "site-a.example"), NewChatFederationRepository(b, "site-b.example")
	_, err := repoA.Invite(ctx, room, v1.InviteRemoteUserRequest{ActorLocalUserID: owner.String(), TargetFederationID: guest.String() + "@site-b.example", TxnID: "invite-guest"})
	require.NoError(t, err)
	var mirror uuid.UUID
	require.Eventually(t, func() bool {
		found, err := repoB.Mirror(ctx, federated.FederationRoomID)
		if err != nil {
			return false
		}
		mirror = uuid.MustParse(found.LocalRoomID)
		_, err = NewChatRepository(b).FindByIDForMember(ctx, shared.IDFromUUID(mirror), guest)
		return err == nil
	}, 12*time.Second, 100*time.Millisecond)
	guestCtx := chat.WithFederationActor(ctx, guest)
	member, err := chat.NewMember(shared.IDFromUUID(mirror), botB, chat.MemberMember, time.Now())
	require.NoError(t, err)
	require.NoError(t, NewChatRepository(b).SaveMember(guestCtx, member))

	check := func(from *gorm.DB, bot shared.ID, uploads string, local uuid.UUID, to *ChatFederationRepository, remote uuid.UUID, sidecar string) {
		path := filepath.Join(uploads, "chat", uuid.NewString()+".gif")
		require.NoError(t, os.MkdirAll(filepath.Dir(path), 0o755))
		require.NoError(t, os.WriteFile(path, picture, 0o644))
		file, err := upload.NewFile(shared.NewID(), bot, upload.PurposeChat, "sticker.gif", path, "/uploads/chat/x.gif", int64(len(picture)), "image/gif", "hash")
		require.NoError(t, err)
		require.NoError(t, NewFileRepository(from).Save(ctx, file))
		message, err := chat.NewImageMessage(shared.IDFromUUID(local), bot, []shared.ID{file.ID()}, "", uuid.NewString(), time.Now(), nil)
		require.NoError(t, err)
		_, err = NewChatRepository(from).SaveMessage(ctx, message, []shared.ID{bot}, nil)
		require.NoError(t, err)
		var record v1.MessageRecord
		require.Eventually(t, func() bool {
			page, err := to.Messages(ctx, remote, "", "", 20)
			for _, m := range page.Items {
				if err == nil && m.EventType == v1.EventMessageMedia && bytes.Contains(m.Content, []byte(file.ID().String())) {
					record = m
					return true
				}
			}
			return false
		}, 12*time.Second, 100*time.Millisecond, "image reaches the peer")
		items, err := to.RemoteMedia(ctx, remote, uuid.MustParse(record.LocalMessageID))
		require.NoError(t, err)
		require.Len(t, items, 1)
		req, err := http.NewRequest(http.MethodGet, sidecar+"/local/v1/media/"+items[0].MediaID, nil)
		require.NoError(t, err)
		req.Header.Set("Authorization", "Bearer "+sidecarTestSecret)
		response, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		defer response.Body.Close()
		body, err := io.ReadAll(response.Body)
		require.NoError(t, err)
		require.Equal(t, http.StatusOK, response.StatusCode, "%s", body[:min(len(body), 300)])
		require.Equal(t, picture, body)
	}
	check(a, botA, uploadsA, room, repoB, mirror, addrB.local)
	check(b, botB, uploadsB, mirror, repoA, room, addrA.local)
}

// 机器人在别的站点也要认得出来：能进群、能查到命令、说话时逐步显示，歌曲和文件不降级成文字。
func TestChatFederationSidecarBotMember(t *testing.T) {
	binary := os.Getenv("KIZUNA_TEST_BIN")
	if binary == "" {
		t.Skip("set KIZUNA_TEST_BIN to the Kizuna executable")
	}
	ctx := context.Background()
	a, b := setupIntegrationDB(t), setupIntegrationDB(t)
	owner, guest := preseedAuthor(t, a), preseedAuthor(t, b)
	bot := preseedBot(t, b)
	room := uuid.New()
	require.NoError(t, a.Create(&model.ChatConversation{ID: room, Kind: "room", Title: "跨站群聊", OwnerID: owner.UUID()}).Error)
	require.NoError(t, a.Create(&model.ChatConversationMember{ConversationID: room, UserID: owner.UUID(), Role: "owner"}).Error)
	repoA, repoB := NewChatFederationRepository(a, "site-a.example"), NewChatFederationRepository(b, "site-b.example")

	drafts := make(chan v1.EphemeralEventRequest, 16)
	received := func(_ uuid.UUID, in v1.EphemeralEventRequest, recipients []appchat.FederationEphemeralRecipient) {
		if len(recipients) > 0 {
			drafts <- in
		}
	}
	commands := func(_ context.Context, asked, _ shared.ID) ([]appchat.BotCommand, error) {
		require.Equal(t, bot, asked)
		return []appchat.BotCommand{{Name: "点歌", Aliases: []string{"song"}, Description: "从歌单里唱一首"}}, nil
	}
	addrA := startFederationTestSite(t, binary, "site-a.example", chathttp.FederationAdapter(repoA, sidecarTestSecret, t.TempDir(), nil, received, nil, nil, nil))
	addrB := startFederationTestSite(t, binary, "site-b.example", chathttp.FederationAdapter(repoB, sidecarTestSecret, t.TempDir(), nil, nil, nil, commands, nil))
	sidecarTestRequest(t, addrA.local, "/local/v1/peers", map[string]any{"domain": "site-b.example", "endpoint": addrB.public, "allow_insecure_http": true}, new(map[string]any))
	sidecarTestRequest(t, addrB.local, "/local/v1/peers", map[string]any{"domain": "site-a.example", "endpoint": addrA.public, "allow_insecure_http": true}, new(map[string]any))
	var federated v1.Room
	sidecarTestRequest(t, addrA.local, "/local/v1/rooms/"+room.String()+"/federate", map[string]string{"actor_local_user_id": owner.String()}, &federated)
	_, err := repoA.Invite(ctx, room, v1.InviteRemoteUserRequest{ActorLocalUserID: owner.String(), TargetFederationID: guest.String() + "@site-b.example", TxnID: "invite-guest"})
	require.NoError(t, err)
	var mirror shared.ID
	require.Eventually(t, func() bool {
		found, err := repoB.Mirror(ctx, federated.FederationRoomID)
		if err != nil {
			return false
		}
		mirror = shared.MustParseID(found.LocalRoomID)
		_, err = NewChatRepository(b).FindByIDForMember(ctx, mirror, guest)
		return err == nil
	}, 12*time.Second, 100*time.Millisecond)

	// 升级前互联的群没有上报过准入策略，机器人进不来，由迁移补发。
	require.NoError(t, a.Exec(`SELECT chat_federation_emit('kizuna.room.access', ?, ?, ?, gen_random_uuid()::text, '{"join_rule":"invite","listed":false,"bot_admission":false}', '')`,
		room.String(), federated.FederationRoomID, owner.UUID()).Error)
	for _, direction := range []string{"down", "up"} {
		script, err := os.ReadFile(filepath.Join(strings.TrimPrefix(migrationsAbsDir(t), "file:"), "207_federate_bot_identity."+direction+".sql"))
		require.NoError(t, err)
		require.NoError(t, a.Exec(string(script)).Error)
	}
	outbox, err := repoA.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)
	var policies []string
	for _, event := range outbox.Events {
		if event.EventType == v1.EventRoomAccess {
			policies = append(policies, string(event.Payload))
		}
	}
	require.Len(t, policies, 2)
	require.JSONEq(t, `{"join_rule":"invite","listed":false,"bot_admission":true}`, policies[1])
	time.Sleep(time.Second)

	member, err := chat.NewMember(mirror, bot, chat.MemberMember, time.Now())
	require.NoError(t, err)
	require.NoError(t, NewChatRepository(b).SaveMember(chat.WithFederationActor(ctx, guest), member))
	address := bot.String() + "@site-b.example"
	require.Eventually(t, func() bool {
		members, err := repoA.Members(ctx, room)
		if err != nil {
			return false
		}
		for _, m := range members.Items {
			if m.FederationID == address {
				return m.Active && m.IsBot
			}
		}
		return false
	}, 12*time.Second, 100*time.Millisecond, "bot joins with its identity")
	shadow, err := repoA.Shadow(ctx, address)
	require.NoError(t, err)
	require.True(t, shadow.IsBot)
	account, err := NewUserRepository(a).FindByID(ctx, shared.MustParseID(shadow.LocalUserID))
	require.NoError(t, err)
	require.True(t, account.IsBot())

	request, err := http.NewRequest(http.MethodGet, addrA.local+"/local/v1/rooms/"+room.String()+"/members/"+address+"/commands", nil)
	require.NoError(t, err)
	request.Header.Set("Authorization", "Bearer "+sidecarTestSecret)
	response, err := http.DefaultClient.Do(request)
	require.NoError(t, err)
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, response.StatusCode, "%s", body)
	require.Contains(t, string(body), `"点歌"`)

	push := func(event appchat.FederationEphemeral) {
		data, err := json.Marshal(event)
		require.NoError(t, err)
		request, err := http.NewRequest(http.MethodPost, addrB.local+"/local/v1/ephemeral", bytes.NewReader(data))
		require.NoError(t, err)
		request.Header.Set("Authorization", "Bearer "+sidecarTestSecret)
		response, err := http.DefaultClient.Do(request)
		require.NoError(t, err)
		require.NoError(t, response.Body.Close())
		require.Less(t, response.StatusCode, 300)
	}
	rooms := NewChatRepository(b)
	reply, err := chat.NewBotReplyMessage(mirror, bot, "bot-draft", time.Now(), nil)
	require.NoError(t, err)
	require.NoError(t, reply.AdvanceBotReply(chat.BotReplyUpdate{Content: "可以，", Status: chat.BotReplyStreaming}, time.Now()))
	_, err = rooms.SaveMessage(ctx, reply, []shared.ID{guest}, nil)
	require.NoError(t, err)
	draft := appchat.FederationEphemeral{RoomID: mirror.String(), UserID: bot.String(), Kind: v1.EphemeralKindDraft, Active: true, TTLMS: 60000, TxnID: reply.ID().String(), Rev: 1, Body: "可以，"}
	push(draft)
	select {
	case got := <-drafts:
		require.Equal(t, v1.EphemeralEventRequest{Kind: v1.EphemeralKindDraft, SenderFederationID: address, Active: true, TTLMS: 60000, TxnID: draft.TxnID, Rev: 1, Body: "可以，"}, got)
	case <-time.After(5 * time.Second):
		t.Fatal("草稿没有到达对方")
	}
	require.NoError(t, reply.AdvanceBotReply(chat.BotReplyUpdate{Content: "可以，它耐阴", Status: chat.BotReplyCompleted}, time.Now()))
	_, err = rooms.UpdateBotReply(ctx, reply, nil)
	require.NoError(t, err)
	arrived := func(text string) (record v1.MessageRecord) {
		require.Eventually(t, func() bool {
			page, err := repoA.Messages(ctx, room, "", "", 50)
			for _, m := range page.Items {
				if err == nil && m.FallbackText == text {
					record = m
					return true
				}
			}
			return false
		}, 12*time.Second, 100*time.Millisecond, text)
		return record
	}
	require.Equal(t, draft.TxnID, arrived("可以，它耐阴").TxnID)
	late, err := repoA.EphemeralAudience(ctx, room, address, draft.TxnID)
	require.NoError(t, err)
	require.Empty(t, late, "正式消息已经到达，晚到的草稿不再显示")
	others, err := repoA.EphemeralAudience(ctx, room, address, "another")
	require.NoError(t, err)
	require.Len(t, others, 1)

	for _, tc := range []struct{ purpose, name, mime, kind, fallback string }{
		{upload.PurposeChat, "song.mp3", "audio/mpeg", "voice", "[语音] 《晴天》"},
		{upload.PurposeChatFile, "歌词.txt", "text/plain", "file", ""},
	} {
		file, err := upload.NewFile(shared.NewID(), bot, tc.purpose, tc.name, "/srv/"+tc.name, "/uploads/"+tc.name, 2048, tc.mime, "hash-"+tc.name)
		require.NoError(t, err)
		require.NoError(t, NewFileRepository(b).Save(ctx, file))
		var message *chat.Message
		if tc.kind == "voice" {
			message, err = chat.NewVoiceMessage(mirror, bot, file.ID(), "《晴天》", tc.name, time.Now(), nil)
		} else {
			message, err = chat.NewFileMessage(mirror, bot, file.ID(), "", tc.name, time.Now(), nil)
		}
		require.NoError(t, err)
		_, err = rooms.SaveMessage(ctx, message, []shared.ID{guest}, nil)
		require.NoError(t, err)
		if tc.fallback == "" {
			tc.fallback = "文件：歌词.txt（2048 bytes）"
		}
		var row model.ChatMessage
		require.NoError(t, a.First(&row, "id = ?", arrived(tc.fallback).LocalMessageID).Error)
		require.Equal(t, tc.kind, row.MessageType)
	}
}

func preseedBot(t *testing.T, db *gorm.DB) shared.ID {
	t.Helper()
	bot := preseedAuthor(t, db)
	require.NoError(t, db.Exec("UPDATE users SET email = username || '@bot.violet.invalid' WHERE id = ?", bot.UUID()).Error)
	require.NoError(t, db.Exec("INSERT INTO chat_bots (id, user_id, name) VALUES (gen_random_uuid(), ?, 'Mofu')", bot.UUID()).Error)
	return bot
}

type federationSidecarAddresses struct{ public, local string }

func startFederationTestSidecar(t *testing.T, binary string, db *gorm.DB, domain, uploads string) federationSidecarAddresses {
	t.Helper()
	return startFederationTestSite(t, binary, domain, chathttp.FederationAdapter(NewChatFederationRepository(db, domain), sidecarTestSecret, uploads, nil, nil, nil, nil, nil))
}

func startFederationTestSite(t *testing.T, binary, domain string, handler http.Handler) federationSidecarAddresses {
	t.Helper()
	adapter := httptest.NewServer(handler)
	t.Cleanup(adapter.Close)
	address := func() string {
		listener, err := net.Listen("tcp", "127.0.0.1:0")
		require.NoError(t, err)
		defer listener.Close()
		return listener.Addr().String()
	}
	public := address()
	local := address()
	folder := t.TempDir()
	cfg := filepath.Join(folder, "config.json")
	keys := filepath.Join(folder, "keys.json")
	data, err := json.Marshal(map[string]any{
		"server":  map[string]string{"domain": domain, "public_url": "http://" + public, "listen": public, "local_listen": local},
		"site":    map[string]string{"adapter_url": adapter.URL + "/adapter/v1"},
		"storage": map[string]string{"path": filepath.Join(folder, "db.sqlite")},
		"keys":    map[string]string{"file": keys},
		"media":   map[string]any{"allowed_mime": []string{"image/gif", "audio/mpeg", "application/octet-stream"}},
	})
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(cfg, data, 0600))
	output, err := exec.Command(binary, "keys", "init", "--file", keys).CombinedOutput()
	require.NoError(t, err, "%s", output)
	child := exec.Command(binary, "serve", "--config", cfg)
	child.Env = append(os.Environ(), "KIZUNA_ADAPTER_SECRET="+sidecarTestSecret)
	log, err := os.Create(filepath.Join(folder, "sidecar.log"))
	require.NoError(t, err)
	child.Stdout, child.Stderr = log, log
	require.NoError(t, child.Start())
	t.Cleanup(func() {
		_ = child.Process.Kill()
		_ = child.Wait()
		_ = log.Close()
		if t.Failed() {
			data, _ := os.ReadFile(log.Name())
			t.Logf("%s sidecar:\n%s", domain, data)
		}
	})
	localURL := "http://" + local
	httpClient := http.Client{Timeout: time.Second}
	require.Eventually(t, func() bool {
		response, err := httpClient.Get(localURL + "/readyz")
		if err != nil {
			return false
		}
		defer response.Body.Close()
		return response.StatusCode == http.StatusOK
	}, 5*time.Second, 100*time.Millisecond)
	return federationSidecarAddresses{public: "http://" + public, local: localURL}
}

func sidecarTestRequest(t *testing.T, origin, path string, in, out any) {
	t.Helper()
	data, err := json.Marshal(in)
	require.NoError(t, err)
	req, err := http.NewRequest(http.MethodPost, origin+path, bytes.NewReader(data))
	require.NoError(t, err)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+sidecarTestSecret)
	client := http.Client{Timeout: 5 * time.Second}
	response, err := client.Do(req)
	require.NoError(t, err)
	defer response.Body.Close()
	result, err := io.ReadAll(response.Body)
	require.NoError(t, err)
	require.True(t, response.StatusCode >= 200 && response.StatusCode < 300, "%s: %s", path, result)
	require.NoError(t, json.Unmarshal(result, out))
}

// sidecarTestCall 返回边车的状态码，用于没有响应体或不用 POST 的接口。
func sidecarTestCall(t *testing.T, method, address string, body []byte) int {
	t.Helper()
	req, err := http.NewRequest(method, address, bytes.NewReader(body))
	require.NoError(t, err)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+sidecarTestSecret)
	response, err := (&http.Client{Timeout: 5 * time.Second}).Do(req)
	require.NoError(t, err)
	defer response.Body.Close()
	return response.StatusCode
}
