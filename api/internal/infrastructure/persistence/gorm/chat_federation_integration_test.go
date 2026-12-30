package gorm

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/VOD-Studio/kizuna/conformance"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/upload"
	"violet-api/internal/infrastructure/persistence/gorm/model"
	chathttp "violet-api/internal/interfaces/http/handler/chat"
)

func TestChatFederationAdapterConformance(t *testing.T) {
	db := setupIntegrationDB(t)
	actor := preseedAuthor(t, db).UUID()
	room := uuid.New()
	require.NoError(t, db.Create(&model.ChatConversation{ID: room, Kind: "room", Title: "联邦验收", OwnerID: actor}).Error)
	require.NoError(t, db.Create(&model.ChatConversationMember{ConversationID: room, UserID: actor, Role: "owner"}).Error)
	message := model.ChatMessage{
		ID: uuid.New(), ConversationID: room, SenderID: actor, MessageType: "text",
		Content: "待定序的本站消息", IdempotencyKey: uuid.NewString(),
	}
	require.NoError(t, db.Create(&message).Error)

	const secret = "kizuna-local-conformance-test-secret"
	const domain = "site-a.example"
	repo := NewChatFederationRepository(db, domain)
	functions := appchat.NewFederationBotFunctions(repo, nil, nil, nil, true)
	server := httptest.NewServer(chathttp.FederationAdapter(repo, secret, t.TempDir(), nil, nil, nil, nil, functions))
	defer server.Close()
	ctx := context.Background()
	outbox, err := repo.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)
	require.Empty(t, outbox.Events, "站内消息不进入发件箱")

	// The upstream suite exercises ack before room activation and takes a pre-existing pending fixture.
	require.NoError(t, db.Exec("INSERT INTO chat_federation_rooms (room_id, federation_id, owner_domain, role) VALUES (?, ?, ?, 'owner')",
		room, "01J9Z8ROOMVIOLET@"+domain, domain).Error)
	require.NoError(t, db.Exec(`INSERT INTO chat_federation_messages (message_id, room_id, event_type, txn_id, content, fallback_text)
		VALUES (?, ?, 'kizuna.message.text', ?, '{"body":"待定序的本站消息"}', '待定序的本站消息')`, message.ID, room, message.ID.String()).Error)
	report, err := conformance.Run(ctx, conformance.Config{
		TargetURL: server.URL + "/adapter/v1", Secret: secret, RoomID: room.String(), LocalUserID: actor.String(),
		PendingTxnID: message.ID.String(), SiteDomain: domain, RunID: "violet",
	})
	require.NoError(t, err)
	for _, result := range report.Results {
		t.Logf("%s %s %s", result.Status, result.ID, result.Reason)
	}
	require.Zero(t, report.Summary.Failed)
	require.Greater(t, report.Summary.Passed, 20)
}

func TestChatFederationAccountDeletionAfterLeaving(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner, formerMember, localOnly := preseedAuthor(t, db), preseedAuthor(t, db), preseedAuthor(t, db)
	const domain = "site-a.example"
	rooms := NewChatRepository(db)
	users := NewUserRepository(db)
	federation := NewChatFederationRepository(db, domain)
	room, err := chat.NewConversation(chat.ConversationRoom, owner, "联邦群聊", time.Now())
	require.NoError(t, err)
	roomOwner, err := chat.NewMember(room.ID(), owner, chat.MemberOwner, time.Now())
	require.NoError(t, err)
	member, err := chat.NewMember(room.ID(), formerMember, chat.MemberMember, time.Now())
	require.NoError(t, err)
	require.NoError(t, rooms.SaveConversation(ctx, room, []*chat.Member{roomOwner, member}))
	_, err = federation.Enable(ctx, room.ID().UUID(), v1.EnableFederationRequest{
		ActorLocalUserID: owner.String(),
		FederationRoomID: "01J9Z8FORMERMEMBER@site-a.example", OwnerDomain: domain, Role: v1.FederationRoleOwner,
	})
	require.NoError(t, err)
	require.NoError(t, rooms.LeaveMember(chat.WithFederationActor(ctx, formerMember), room.ID(), formerMember, chat.MemberMember, time.Now()))

	before, err := federation.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)
	require.NoError(t, db.Exec("UPDATE users SET display_name = ? WHERE id = ?", "退出后使用的昵称", formerMember.UUID()).Error)
	local, err := users.FindByID(ctx, localOnly)
	require.NoError(t, err)
	local.Delete(time.Now())
	require.NoError(t, users.Save(ctx, local))

	afterProfile, err := federation.Outbox(ctx, before.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Empty(t, afterProfile.Events, "已退出成员的资料更新与从未参与联邦的账号注销均留在本站")

	former, err := users.FindByID(ctx, formerMember)
	require.NoError(t, err)
	former.Delete(time.Now())
	require.NoError(t, users.Save(ctx, former))
	require.NoError(t, users.Save(ctx, former), "重试注销写入")
	afterDeletion, err := federation.Outbox(ctx, before.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, afterDeletion.Events, 1)
	require.Equal(t, v1.EventUserDeleted, afterDeletion.Events[0].EventType)
	require.Equal(t, formerMember.String(), afterDeletion.Events[0].ActorLocalUserID)
}

func TestChatFederationRedactionClearsMediaReferences(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	sender := preseedAuthor(t, db)
	federation := NewChatFederationRepository(db, "site-a.example")
	mirror, err := federation.UpsertMirror(ctx, v1.UpsertMirrorRoomRequest{
		FederationRoomID: "01J9Z8MEDIA@site-b.example", OwnerDomain: "site-b.example", Name: "联邦群聊", Kind: v1.RoomKindGroup,
	})
	require.NoError(t, err)
	roomID := shared.MustParseID(mirror.LocalRoomID)
	_, _, err = federation.ChangeMember(ctx, roomID.UUID(), sender.String()+"@site-a.example",
		v1.MemberChangeRequest{EventFederationID: "01J9Z8JOIN@site-b.example", Action: v1.MemberActionJoin, Role: v1.MemberRoleMember, Seq: 1})
	require.NoError(t, err)

	files := NewFileRepository(db)
	refs := NewMediaReferenceRepository(db, "/uploads/")
	fileID := shared.NewID()
	file, err := upload.NewFile(fileID, sender, upload.PurposeChat, "image.webp", "/tmp/image.webp",
		"/uploads/chat/image.webp", 16, "image/webp", fileID.String())
	require.NoError(t, err)
	require.NoError(t, files.Save(ctx, file))
	message, err := chat.NewImageMessage(roomID, sender, []shared.ID{fileID}, "图片", "send-image", time.Now(), nil)
	require.NoError(t, err)
	require.NoError(t, refs.SyncOwnerField(ctx, upload.ReferenceSource{
		OwnerType: upload.RefOwnerChatMessage, OwnerID: message.ID().String(), Field: "media",
	}, upload.ReferenceTarget{FileIDs: message.MediaIDs()}, ""))
	chatRepo := NewChatRepository(db)
	_, err = chatRepo.SaveMessage(ctx, message, []shared.ID{sender}, nil)
	require.NoError(t, err)
	const messageAddress = "01J9Z8IMAGE@site-a.example"
	_, _, err = federation.Ack(ctx, roomID.UUID(), v1.AckMessageRequest{
		TxnID: message.ID().String(), FederationID: messageAddress, Seq: 2,
	})
	require.NoError(t, err)

	in := v1.RedactMessageRequest{
		RedactFederationID: "01J9Z8REDACT@site-b.example", SenderFederationID: "owner@site-b.example", Seq: 3,
	}
	require.NoError(t, db.Exec(`CREATE FUNCTION reject_reference_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'reference cleanup unavailable'; END;
		$$;
		CREATE TRIGGER reject_reference_cleanup BEFORE DELETE ON media_references
		FOR EACH ROW EXECUTE FUNCTION reject_reference_cleanup();`).Error)
	_, _, err = federation.Redact(ctx, roomID.UUID(), messageAddress, in)
	require.Error(t, err, "素材清理失败必须阻止撤回提交")
	stored, err := chatRepo.FindMessage(ctx, roomID, message.ID())
	require.NoError(t, err)
	require.Nil(t, stored.DeletedAt())
	require.Equal(t, []shared.ID{fileID}, stored.MediaIDs())
	require.NoError(t, db.Exec("DROP TRIGGER reject_reference_cleanup ON media_references").Error)

	record, _, err := federation.Redact(ctx, roomID.UUID(), messageAddress, in)
	require.NoError(t, err, "同一撤回事件可以在清理恢复后重试")
	require.True(t, record.Redacted)
	stored, err = chatRepo.FindMessage(ctx, roomID, message.ID())
	require.NoError(t, err)
	require.Empty(t, stored.MediaIDs())
	remaining, err := refs.ListByFileID(ctx, fileID)
	require.NoError(t, err)
	require.Empty(t, remaining)
	file, err = files.FindByID(ctx, fileID)
	require.NoError(t, err)
	require.Zero(t, file.RefCount())
	require.NotNil(t, file.LastDereferencedAt())
}

func TestChatFederationRichActionSerializesOutboxCursor(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner := preseedAuthor(t, db)
	const domain = "site-a.example"
	rooms := NewChatRepository(db)
	federation := NewChatFederationRepository(db, domain)

	createFederatedRoom := func(title, fedID string) shared.ID {
		room, err := chat.NewConversation(chat.ConversationRoom, owner, title, time.Now())
		require.NoError(t, err)
		roomOwner, err := chat.NewMember(room.ID(), owner, chat.MemberOwner, time.Now())
		require.NoError(t, err)
		require.NoError(t, rooms.SaveConversation(ctx, room, []*chat.Member{roomOwner}))
		_, err = federation.Enable(ctx, room.ID().UUID(), v1.EnableFederationRequest{
			ActorLocalUserID: owner.String(),
			FederationRoomID: fedID,
			OwnerDomain:      domain,
			Role:             v1.FederationRoleOwner,
		})
		require.NoError(t, err)
		return room.ID()
	}

	roomA := createFederatedRoom("联邦群A", "01J9Z8OUTBOXA@site-a.example")
	roomB := createFederatedRoom("联邦群B", "01J9Z8OUTBOXB@site-a.example")
	before, err := federation.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)

	// 事务 A 先在 roomA 触发 chat_federation_emit，拿到咨询锁 704155907 与较小游标但暂不提交。
	txA := db.WithContext(ctx).Begin()
	require.NoError(t, txA.Error)
	committedA := false
	defer func() {
		if !committedA {
			_ = txA.Rollback().Error
		}
	}()
	require.NoError(t, txA.Exec("SET CONSTRAINTS ALL IMMEDIATE").Error)
	msgA := model.ChatMessage{
		ID:             uuid.New(),
		ConversationID: roomA.UUID(),
		SenderID:       owner.UUID(),
		MessageType:    "text",
		Content:        "先分配游标但稍后提交的消息",
		IdempotencyKey: uuid.NewString(),
		CreatedAt:      time.Now().UTC(),
	}
	require.NoError(t, txA.Create(&msgA).Error)

	// 并发在另一个房间 roomB 发起 RichAction，必须等待同一把咨询锁，不能抢先提交更大的游标。
	richCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	richDone := make(chan error, 1)
	go func() {
		_, actionErr := federation.RichAction(richCtx, roomB.UUID(), owner.UUID(), appchat.FederationRichAction{
			Kind:     "poll",
			Question: "并发投票游标顺序",
			Options:  []string{"选项一", "选项二"},
			TxnID:    uuid.NewString(),
		})
		richDone <- actionErr
	}()

	var richCompletedEarly bool
	var richErr error
	require.Eventually(t, func() bool {
		select {
		case richErr = <-richDone:
			richCompletedEarly = true
			return true
		default:
		}
		var waiting int64
		if err := db.Raw(`SELECT count(*) FROM pg_locks
			WHERE locktype = 'advisory' AND objsubid = 1 AND classid = 0 AND objid = 704155907 AND NOT granted`).
			Scan(&waiting).Error; err != nil {
			return false
		}
		return waiting > 0
	}, 3*time.Second, 20*time.Millisecond, "RichAction 应等待与 chat_federation_emit 相同的咨询锁")
	require.False(t, richCompletedEarly, "RichAction 在持锁事务提交前就结束了 (err=%v)，可能跳过更小游标的 outbox 事件", richErr)

	mid, err := federation.Outbox(ctx, before.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Empty(t, mid.Events, "持锁事务提交前不应提前暴露更大游标的 RichAction 事件")

	require.NoError(t, txA.Commit().Error)
	committedA = true
	require.NoError(t, <-richDone)

	after, err := federation.Outbox(ctx, before.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, after.Events, 2)
	require.Equal(t, v1.EventMessageText, after.Events[0].EventType)
	require.Equal(t, roomA.String(), after.Events[0].LocalRoomID)
	require.Equal(t, v1.EventExtPollCreate, after.Events[1].EventType)
	require.Equal(t, roomB.String(), after.Events[1].LocalRoomID)
}

func TestChatFederationMediaBodyMentionsAndReactions(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner := preseedAuthor(t, db)
	const domain = "site-a.example"
	rooms := NewChatRepository(db)
	federation := NewChatFederationRepository(db, domain)

	room, err := chat.NewConversation(chat.ConversationRoom, owner, "联邦互通验收", time.Now())
	require.NoError(t, err)
	roomOwner, err := chat.NewMember(room.ID(), owner, chat.MemberOwner, time.Now())
	require.NoError(t, err)
	require.NoError(t, rooms.SaveConversation(ctx, room, []*chat.Member{roomOwner}))
	_, err = federation.Enable(ctx, room.ID().UUID(), v1.EnableFederationRequest{
		ActorLocalUserID: owner.String(),
		FederationRoomID: "01J9Z8INTEROP@site-a.example",
		OwnerDomain:      domain,
		Role:             v1.FederationRoleOwner,
	})
	require.NoError(t, err)

	shadow, shadowEvents, err := federation.UpsertShadow(ctx, v1.UpsertShadowUserRequest{
		FederationID: "1@lxq.info",
		DisplayName:  "我为超管",
	})
	require.NoError(t, err)
	require.Empty(t, shadowEvents)
	_, _, err = federation.ChangeMember(ctx, room.ID().UUID(), "1@lxq.info", v1.MemberChangeRequest{
		EventFederationID: "01J9Z8JOINLXQ@site-a.example",
		Action:            v1.MemberActionJoin,
		Role:              v1.MemberRoleMember,
		Seq:               1,
	})
	require.NoError(t, err)

	// 1. 对端纯图片消息入站应存为 image 且不带转义后的「［图片]」文案。
	mediaRec, _, err := federation.WriteMessage(ctx, room.ID().UUID(), v1.WriteMessageRequest{
		FederationID:       "01J9Z8PEERIMG@lxq.info",
		Seq:                2,
		SenderFederationID: "1@lxq.info",
		EventType:          v1.EventMessageMedia,
		Content:            json.RawMessage(`{"items":[{"media_id":"lxq-4dc485ed-925b-4366-ba40-c0cfc8ee123d@lxq.info","mime_type":"image/png","size":40738}]}`),
		FallbackText:       "[图片]",
	})
	require.NoError(t, err)
	storedMedia, err := rooms.FindMessage(ctx, room.ID(), shared.MustParseID(mediaRec.LocalMessageID))
	require.NoError(t, err)
	require.Equal(t, chat.MessageImage, storedMedia.Type())
	require.Empty(t, storedMedia.Content())

	before, err := federation.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)

	// 2. 出站 @远端影子用户与 @全体成员 应转为人类可读的 @显示名，不得输出非标 <@1@lxq.info> 或 remote_*。
	var shadowUsername string
	require.NoError(t, db.Raw("SELECT username FROM users WHERE id = ?", shadow.LocalUserID).Scan(&shadowUsername).Error)
	mentionText := "@(" + shadowUsername + ":" + shadow.LocalUserID + ") @(all:all) 看一下"
	mentionMsg, err := chat.NewTextMessage(room.ID(), owner, mentionText, "mention-outbox", time.Now(), nil)
	require.NoError(t, err)
	_, err = rooms.SaveMessage(ctx, mentionMsg, []shared.ID{owner}, nil)
	require.NoError(t, err)

	// 3. 出站表情回应应携带非空 fallback_text，避免被 Kizuna 拒收进死信队列。
	var emojiID int32
	require.NoError(t, db.Raw("SELECT id FROM emojis WHERE url LIKE '/emoji-defaults/%.svg' ORDER BY id LIMIT 1").Scan(&emojiID).Error)
	require.NotZero(t, emojiID)
	require.NoError(t, db.Exec(
		"INSERT INTO chat_message_reactions (message_id, user_id, emoji_id) VALUES (?, ?, ?)",
		mediaRec.LocalMessageID, owner.UUID(), emojiID,
	).Error)
	require.NoError(t, db.Exec(
		"DELETE FROM chat_message_reactions WHERE message_id = ? AND user_id = ? AND emoji_id = ?",
		mediaRec.LocalMessageID, owner.UUID(), emojiID,
	).Error)

	outbox, err := federation.Outbox(ctx, before.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, outbox.Events, 3)

	require.Equal(t, v1.EventMessageText, outbox.Events[0].EventType)
	require.Equal(t, "@我为超管 @所有人 看一下", outbox.Events[0].FallbackText)
	var payload v1.TextMessageContent
	require.NoError(t, json.Unmarshal(outbox.Events[0].Payload, &payload))
	require.Equal(t, "@我为超管 @所有人 看一下", payload.Body)
	require.Equal(t, []string{"1@lxq.info"}, payload.Mentions.Users)

	// 编辑时重新列出提及，本站成员带上域名，不在房间里的人不算。
	require.NoError(t, db.Exec("UPDATE chat_federation_messages SET federation_id = 'edited@site.example' WHERE message_id = ?", mentionMsg.ID().UUID()).Error)
	require.NoError(t, db.Exec("UPDATE chat_messages SET content = ? WHERE id = ?",
		"@(someone:"+owner.String()+") @(ghost:"+uuid.NewString()+") 改一下", mentionMsg.ID().UUID()).Error)
	edited, err := federation.Outbox(ctx, outbox.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, edited.Events, 1)
	var edit struct{ Content v1.TextMessageContent }
	require.NoError(t, json.Unmarshal(edited.Events[0].Payload, &edit))
	require.Equal(t, []string{owner.String() + "@" + federation.domain}, edit.Content.Mentions.Users)

	require.Equal(t, v1.EventExtReactionSet, outbox.Events[1].EventType)
	require.NotEmpty(t, outbox.Events[1].FallbackText)
	require.Equal(t, v1.EventExtReactionSet, outbox.Events[2].EventType)
	require.NotEmpty(t, outbox.Events[2].FallbackText)
}

func TestChatFederationBidirectionalAvatars(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner := preseedAuthor(t, db)
	stranger := preseedAuthor(t, db)
	const domain = "site-a.example"

	uploadDir := t.TempDir()
	avatarRel := filepath.Join("avatar", "2026", "12", "owner.png")
	require.NoError(t, os.MkdirAll(filepath.Dir(filepath.Join(uploadDir, avatarRel)), 0o755))
	pngBytes := []byte{
		0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n',
		0x00, 0x00, 0x00, 0x0d, 'I', 'H', 'D', 'R',
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
	}
	require.NoError(t, os.WriteFile(filepath.Join(uploadDir, avatarRel), pngBytes, 0o644))

	rooms := NewChatRepository(db)
	users := NewUserRepository(db)
	federation := NewChatFederationRepository(db, domain)
	federation.WithUploadConfig(uploadDir, "/uploads")

	room, err := chat.NewConversation(chat.ConversationRoom, owner, "头像联邦测试", time.Now())
	require.NoError(t, err)
	roomOwner, err := chat.NewMember(room.ID(), owner, chat.MemberOwner, time.Now())
	require.NoError(t, err)
	require.NoError(t, rooms.SaveConversation(ctx, room, []*chat.Member{roomOwner}))
	_, err = federation.Enable(ctx, room.ID().UUID(), v1.EnableFederationRequest{
		ActorLocalUserID: owner.String(),
		FederationRoomID: "01J9Z8AVATAR@site-a.example",
		OwnerDomain:      domain,
		Role:             v1.FederationRoleOwner,
	})
	require.NoError(t, err)

	before, err := federation.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)

	// 1. 出站：更新本地用户头像触发 kizuna.user.profile 并携带与 LocalUser 一致的 avatar_media_id，LocalMedia 可读取真实文件。
	const localAvatarURL = "/uploads/avatar/2026/12/owner.png"
	require.NoError(t, db.Exec("UPDATE users SET avatar_url = ? WHERE id = ?", localAvatarURL, owner.UUID()).Error)

	localUser, err := federation.LocalUser(ctx, owner.UUID())
	require.NoError(t, err)
	expectedMediaID := appchat.FormatFederationAvatarMediaID(owner.UUID(), localAvatarURL)
	require.Equal(t, expectedMediaID, localUser.AvatarMediaID)

	mediaFile, err := federation.LocalMedia(ctx, expectedMediaID)
	require.NoError(t, err)
	require.Equal(t, "avatar/2026/12/owner.png", mediaFile.Path)
	require.Equal(t, "image/png", mediaFile.MIMEType)
	require.True(t, mediaFile.UploadRelative)

	outbox, err := federation.Outbox(ctx, before.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, outbox.Events, 1)
	require.Equal(t, v1.EventUserProfile, outbox.Events[0].EventType)
	var profile v1.UserProfilePayload
	require.NoError(t, json.Unmarshal(outbox.Events[0].Payload, &profile))
	require.Equal(t, expectedMediaID, profile.AvatarMediaID)

	// 1b. 出站（自定义 upload_path_prefix）：使用 /assets 前缀同样触发 profile 并携带一致的 avatar_media_id。
	federation.WithUploadConfig(uploadDir, "/assets")
	const customAvatarURL = "/assets/avatar/2026/12/owner.png"
	require.NoError(t, db.Exec("UPDATE users SET avatar_url = ? WHERE id = ?", customAvatarURL, owner.UUID()).Error)

	customUser, err := federation.LocalUser(ctx, owner.UUID())
	require.NoError(t, err)
	expectedCustomMediaID := appchat.FormatFederationAvatarMediaID(owner.UUID(), customAvatarURL)
	require.Equal(t, expectedCustomMediaID, customUser.AvatarMediaID)

	customOutbox, err := federation.Outbox(ctx, outbox.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, customOutbox.Events, 1)
	require.Equal(t, v1.EventUserProfile, customOutbox.Events[0].EventType)
	var customProfile v1.UserProfilePayload
	require.NoError(t, json.Unmarshal(customOutbox.Events[0].Payload, &customProfile))
	require.Equal(t, expectedCustomMediaID, customProfile.AvatarMediaID)

	// 2. 入站：UpsertShadow 保留边车原始 URL（满足 Kizuna v1 契约），UserRepository 读取时映射为同源代理路径，仅同室成员通过 ShadowAvatarMedia 鉴权。
	const remoteMediaID = "avatar-137-f07ba8b6dbc03c6480263d895a25b0a6@lxq.info"
	const rawSidecarAvatarURL = "http://kizuna-local:8449/local/v1/media/" + remoteMediaID + "?exp=1797066397&sig=deadbeef"
	shadow, _, err := federation.UpsertShadow(ctx, v1.UpsertShadowUserRequest{
		FederationID: "137@lxq.info",
		DisplayName:  "万煊佳",
		AvatarURL:    rawSidecarAvatarURL,
	})
	require.NoError(t, err)
	require.Equal(t, rawSidecarAvatarURL, shadow.AvatarURL)

	expectedProxyURL := appchat.FederatedAvatarProxyURL(remoteMediaID)
	loadedShadow, err := users.FindByID(ctx, shared.MustParseID(shadow.LocalUserID))
	require.NoError(t, err)
	require.Equal(t, expectedProxyURL, loadedShadow.AvatarURL())

	_, _, err = federation.ChangeMember(ctx, room.ID().UUID(), "137@lxq.info", v1.MemberChangeRequest{
		EventFederationID: "01J9Z8JOINAVATAR@site-a.example",
		Action:            v1.MemberActionJoin,
		Role:              v1.MemberRoleMember,
		Seq:               1,
	})
	require.NoError(t, err)

	allowedID, err := federation.ShadowAvatarMedia(ctx, owner.UUID(), remoteMediaID)
	require.NoError(t, err)
	require.Equal(t, remoteMediaID, allowedID)

	_, err = federation.ShadowAvatarMedia(ctx, stranger.UUID(), remoteMediaID)
	require.Error(t, err)
}

func TestChatFederationEmojiOutboundCleanCaptions(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner := preseedAuthor(t, db)
	const domain = "site-a.example"

	uploadDir := t.TempDir()
	smallRel := filepath.Join("emojis", "tv", "cute.png")
	largeRel := filepath.Join("emojis", "2233", "laugh.png")
	require.NoError(t, os.MkdirAll(filepath.Dir(filepath.Join(uploadDir, smallRel)), 0o755))
	require.NoError(t, os.MkdirAll(filepath.Dir(filepath.Join(uploadDir, largeRel)), 0o755))
	pngBytes := []byte{
		0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n',
		0x00, 0x00, 0x00, 0x0d, 'I', 'H', 'D', 'R',
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
	}
	require.NoError(t, os.WriteFile(filepath.Join(uploadDir, smallRel), pngBytes, 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(uploadDir, largeRel), pngBytes, 0o644))

	var groupID int32
	require.NoError(t, db.Raw(
		`INSERT INTO emoji_groups (name, source, cover_url, sort_order, is_enabled, type, meta)
		 VALUES ('小电视测试', 'bilibili', '/uploads/emojis/tv/cute.png', 100, true, 0, '{"size":1}'::jsonb)
		 RETURNING id`,
	).Scan(&groupID).Error)
	require.NoError(t, db.Exec(
		`INSERT INTO emojis (group_id, name, url, sort_order, meta)
		 VALUES (?, '[tv_可爱]', '/uploads/emojis/tv/cute.png', 1, '{"size":1}'::jsonb),
		        (?, '[2233娘_大笑]', '/uploads/emojis/2233/laugh.png', 2, '{"size":2}'::jsonb)`,
		groupID, groupID,
	).Error)

	rooms := NewChatRepository(db)
	rooms.WithFederationEmojiFiles(uploadDir, "/uploads")
	federation := NewChatFederationRepository(db, domain)

	room, err := chat.NewConversation(chat.ConversationRoom, owner, "表情联邦测试", time.Now())
	require.NoError(t, err)
	roomOwner, err := chat.NewMember(room.ID(), owner, chat.MemberOwner, time.Now())
	require.NoError(t, err)
	require.NoError(t, rooms.SaveConversation(ctx, room, []*chat.Member{roomOwner}))
	_, err = federation.Enable(ctx, room.ID().UUID(), v1.EnableFederationRequest{
		ActorLocalUserID: owner.String(),
		FederationRoomID: "01J9Z8EMOJI@site-a.example",
		OwnerDomain:      domain,
		Role:             v1.FederationRoleOwner,
	})
	require.NoError(t, err)

	before, err := federation.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)

	// 1. 连续发送 5 个相同小表情：出站为 kizuna.message.media，展开 5 项且 caption 为空（不泄露 :violet.emoji-...:）。
	fiveSmall, err := chat.NewTextMessage(room.ID(), owner, "[tv_可爱][tv_可爱][tv_可爱][tv_可爱][tv_可爱]", "emoji-five", time.Now(), nil)
	require.NoError(t, err)
	_, err = rooms.SaveMessage(ctx, fiveSmall, []shared.ID{owner}, nil)
	require.NoError(t, err)

	// 2. 图文混排：caption 使用可读 :tv_可爱:，且 Violet 入站可无损还原为内联图片占位符。
	mixed, err := chat.NewTextMessage(room.ID(), owner, "哈哈[tv_可爱]真好看[tv_可爱]", "emoji-mixed", time.Now(), nil)
	require.NoError(t, err)
	_, err = rooms.SaveMessage(ctx, mixed, []shared.ID{owner}, nil)
	require.NoError(t, err)

	// 3. 单个大表情：保持 kizuna.ext.sticker。
	oneLarge, err := chat.NewTextMessage(room.ID(), owner, "[2233娘_大笑]", "emoji-large-one", time.Now(), nil)
	require.NoError(t, err)
	_, err = rooms.SaveMessage(ctx, oneLarge, []shared.ID{owner}, nil)
	require.NoError(t, err)

	// 4. 连发两个大表情：退化为 kizuna.message.media，展开 2 项且 caption 为空。
	twoLarge, err := chat.NewTextMessage(room.ID(), owner, "[2233娘_大笑][2233娘_大笑]", "emoji-large-two", time.Now(), nil)
	require.NoError(t, err)
	_, err = rooms.SaveMessage(ctx, twoLarge, []shared.ID{owner}, nil)
	require.NoError(t, err)

	outbox, err := federation.Outbox(ctx, before.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, outbox.Events, 4)

	// 验证 1：5 个小表情
	require.Equal(t, v1.EventMessageMedia, outbox.Events[0].EventType)
	require.Equal(t, ":tv_可爱::tv_可爱::tv_可爱::tv_可爱::tv_可爱:", outbox.Events[0].FallbackText)
	require.NotContains(t, string(outbox.Events[0].Payload), ":violet.")
	var fivePayload v1.MediaMessageContent
	require.NoError(t, json.Unmarshal(outbox.Events[0].Payload, &fivePayload))
	require.Empty(t, fivePayload.Caption)
	require.Len(t, fivePayload.Items, 5)
	for _, item := range fivePayload.Items {
		require.Equal(t, "tv_可爱", item.Alt)
		require.True(t, len(item.MediaID) > 6 && item.MediaID[:6] == "emoji-")
	}

	// 验证 2：图文混排 + 入站回环还原
	require.Equal(t, v1.EventMessageMedia, outbox.Events[1].EventType)
	require.Equal(t, "哈哈:tv_可爱:真好看:tv_可爱:", outbox.Events[1].FallbackText)
	require.NotContains(t, string(outbox.Events[1].Payload), ":violet.")
	var mixedPayload v1.MediaMessageContent
	require.NoError(t, json.Unmarshal(outbox.Events[1].Payload, &mixedPayload))
	require.Equal(t, "哈哈:tv_可爱:真好看:tv_可爱:", mixedPayload.Caption)
	require.Len(t, mixedPayload.Items, 1)
	// 模拟经 Kizuna 边车补全 @domain 后的入站解析
	qualified := mixedPayload
	qualified.Items[0].MediaID += "@" + domain
	rawQualified, err := json.Marshal(qualified)
	require.NoError(t, err)
	restoredBody, restoredType, err := federationBody(v1.EventMessageMedia, rawQualified, outbox.Events[1].FallbackText)
	require.NoError(t, err)
	require.Equal(t, "image", restoredType)
	require.Equal(t, "哈哈![img:"+qualified.Items[0].MediaID+"]真好看![img:"+qualified.Items[0].MediaID+"]", restoredBody)

	// 验证 3：单个大表情 -> kizuna.ext.sticker
	require.Equal(t, v1.EventExtSticker, outbox.Events[2].EventType)
	require.Equal(t, "[贴纸] 2233娘_大笑", outbox.Events[2].FallbackText)

	// 验证 4：两个大表情 -> kizuna.message.media (2 项，无 caption)
	require.Equal(t, v1.EventMessageMedia, outbox.Events[3].EventType)
	var twoPayload v1.MediaMessageContent
	require.NoError(t, json.Unmarshal(outbox.Events[3].Payload, &twoPayload))
	require.Empty(t, twoPayload.Caption)
	require.Len(t, twoPayload.Items, 2)
}

// 自动账号发送的图片（表情包）须连同媒体出站，且对端能按原类型还原、读到原文件。
func TestChatFederationBotImageOutbound(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner, bot := preseedAuthor(t, db), preseedAuthor(t, db)
	const domain = "site-a.example"
	require.NoError(t, db.Exec("UPDATE users SET email = username || '@bot.violet.invalid' WHERE id = ?", bot.UUID()).Error)
	require.NoError(t, db.Exec("INSERT INTO chat_bots (id, user_id, name) VALUES (gen_random_uuid(), ?, 'Mofu')", bot.UUID()).Error)

	rooms := NewChatRepository(db)
	federation := NewChatFederationRepository(db, domain)
	room, err := chat.NewConversation(chat.ConversationRoom, owner, "机器人表情", time.Now())
	require.NoError(t, err)
	roomOwner, err := chat.NewMember(room.ID(), owner, chat.MemberOwner, time.Now())
	require.NoError(t, err)
	botMember, err := chat.NewMember(room.ID(), bot, chat.MemberMember, time.Now())
	require.NoError(t, err)
	require.NoError(t, rooms.SaveConversation(ctx, room, []*chat.Member{roomOwner, botMember}))
	_, err = federation.Enable(ctx, room.ID().UUID(), v1.EnableFederationRequest{
		ActorLocalUserID: owner.String(), FederationRoomID: "01J9Z8BOTIMG@site-a.example", OwnerDomain: domain, Role: v1.FederationRoleOwner,
	})
	require.NoError(t, err)
	before, err := federation.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)

	file, err := upload.NewFile(shared.NewID(), bot, upload.PurposeChat, "sticker.webp", "/srv/uploads/chat/a.webp", "/uploads/chat/a.webp", 1024, "image/webp", "hash")
	require.NoError(t, err)
	file.SetDimensions(240, 240)
	require.NoError(t, NewFileRepository(db).Save(ctx, file))
	image, err := chat.NewImageMessage(room.ID(), bot, []shared.ID{file.ID()}, "", "bot-sticker", time.Now(), nil)
	require.NoError(t, err)
	image.MarkSticker()
	_, err = rooms.SaveMessage(ctx, image, []shared.ID{owner}, nil)
	require.NoError(t, err)
	saved, err := rooms.FindMessage(ctx, room.ID(), image.ID())
	require.NoError(t, err)
	require.True(t, saved.IsSticker())

	outbox, err := federation.Outbox(ctx, before.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, outbox.Events, 1)
	require.Equal(t, v1.EventMessageMedia, outbox.Events[0].EventType)
	local, err := federation.LocalMedia(ctx, file.ID().String())
	require.NoError(t, err)
	require.Equal(t, "image/webp", local.MIMEType)

	// 语音连同文字一起同步，不认识语音的站点显示备用文字。
	sound, err := upload.NewFile(shared.NewID(), bot, upload.PurposeChat, "voice.mp3", "/srv/uploads/chat/a.mp3", "/uploads/chat/a.mp3", 2048, "audio/mpeg", "hash-voice")
	require.NoError(t, err)
	require.NoError(t, NewFileRepository(db).Save(ctx, sound))
	voice, err := chat.NewVoiceMessage(room.ID(), bot, sound.ID(), "晚安", "bot-voice", time.Now(), nil)
	require.NoError(t, err)
	_, err = rooms.SaveMessage(ctx, voice, []shared.ID{owner}, nil)
	require.NoError(t, err)
	outbox, err = federation.Outbox(ctx, outbox.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, outbox.Events, 1)
	require.Equal(t, v1.EventMessageMedia, outbox.Events[0].EventType)
	require.Equal(t, "[语音] 晚安", outbox.Events[0].FallbackText)
	var media v1.MediaMessageContent
	require.NoError(t, json.Unmarshal(outbox.Events[0].Payload, &media))
	require.Equal(t, "晚安", media.Caption)
	require.Len(t, media.Items, 1)
	require.Equal(t, "audio/mpeg", media.Items[0].MimeType)

	// 正在写的回复只在本站显示，写完才同步；只留下过程的不同步。
	next := outbox.NextCursor
	steps := []chat.BotToolCall{{ID: "1", Kind: chat.BotStepThink, Name: "思考", Text: "先查\x00一下", Status: chat.BotToolCallCompleted}}
	for i, content := range []string{"可以，它耐阴", ""} {
		reply, err := chat.NewBotReplyMessage(room.ID(), bot, fmt.Sprintf("bot-reply-%d", i), time.Now(), nil)
		require.NoError(t, err)
		require.NoError(t, reply.AdvanceBotReply(chat.BotReplyUpdate{Content: "", Steps: steps, Status: chat.BotReplyThinking}, time.Now()))
		_, err = rooms.SaveMessage(ctx, reply, []shared.ID{owner}, nil)
		require.NoError(t, err)
		require.NoError(t, reply.AdvanceBotReply(chat.BotReplyUpdate{Content: "可以，", Steps: steps, Status: chat.BotReplyStreaming}, time.Now()))
		_, err = rooms.UpdateBotReply(ctx, reply, nil)
		require.NoError(t, err)
		outbox, err = federation.Outbox(ctx, next, 50, 0)
		require.NoError(t, err)
		require.Empty(t, outbox.Events)

		require.NoError(t, reply.AdvanceBotReply(chat.BotReplyUpdate{Content: content, Steps: steps, Status: chat.BotReplyCompleted, Details: chat.BotReplyDetails{Model: "模\x00型", Tokens: 12}}, time.Now()))
		_, err = rooms.UpdateBotReply(ctx, reply, nil)
		require.NoError(t, err)
		_, err = rooms.UpdateBotReply(ctx, reply, nil)
		require.True(t, shared.IsDomainError(err, shared.CodeConflict), "结束后不能再保存")
		stored, err := rooms.FindMessage(ctx, room.ID(), reply.ID())
		require.NoError(t, err)
		require.Equal(t, content, stored.Content())
		require.Equal(t, chat.BotReplyCompleted, stored.BotReply().Status())
		require.Equal(t, chat.BotReplyDetails{Model: "模型", Tokens: 12}, stored.BotReply().Details())
		require.Equal(t, "先查一下", stored.BotReply().ToolCalls()[0].Text)
		outbox, err = federation.Outbox(ctx, next, 50, 0)
		require.NoError(t, err)
		if content == "" {
			require.Empty(t, outbox.Events)
			continue
		}
		require.Len(t, outbox.Events, 1)
		require.Equal(t, content, outbox.Events[0].FallbackText)
		next = outbox.NextCursor
	}
}

// 文件消息从一个站点到另一个站点：线上格式、旧版本站点看到的文字、下载范围与删除。
func TestChatFederationFileMessage(t *testing.T) {
	a, b := setupIntegrationDB(t), setupIntegrationDB(t)
	ctx := t.Context()
	owner := preseedAuthor(t, a)
	const roomAddress = "01J9Z8FILE@site-a.example"
	rooms, federation, peer := NewChatRepository(a), NewChatFederationRepository(a, "site-a.example"), NewChatFederationRepository(b, "site-b.example")
	room, err := chat.NewConversation(chat.ConversationRoom, owner, "发文件", time.Now())
	require.NoError(t, err)
	member, err := chat.NewMember(room.ID(), owner, chat.MemberOwner, time.Now())
	require.NoError(t, err)
	require.NoError(t, rooms.SaveConversation(ctx, room, []*chat.Member{member}))
	_, err = federation.Enable(ctx, room.ID().UUID(), v1.EnableFederationRequest{
		ActorLocalUserID: owner.String(), FederationRoomID: roomAddress, OwnerDomain: "site-a.example", Role: v1.FederationRoleOwner,
	})
	require.NoError(t, err)
	mirrored, err := peer.UpsertMirror(ctx, v1.UpsertMirrorRoomRequest{FederationRoomID: roomAddress, OwnerDomain: "site-a.example", Name: "发文件", Kind: v1.RoomKindGroup})
	require.NoError(t, err)
	mirror := uuid.MustParse(mirrored.LocalRoomID)
	rooms.WithFederationFileLinks(func(_, message, _ uuid.UUID) string { return "https://site-a.example/f/" + message.String() })
	before, err := federation.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)

	files := NewFileRepository(a)
	file, err := upload.NewFile(shared.NewID(), owner, upload.PurposeChatFile, "原图.png", "/srv/uploads/chat-file/a.png", "/uploads/chat-file/a.png", 2048, "image/png", "hash-file")
	require.NoError(t, err)
	require.NoError(t, files.Save(ctx, file))
	_, err = files.FindByHash(ctx, "hash-file", owner)
	require.ErrorIs(t, err, upload.ErrFileNotFound, "秒传不复用聊天文件")
	page, err := files.FindPage(ctx, upload.FileListFilter{OwnerID: &owner}, shared.PageQuery{Page: 1, Limit: 10})
	require.NoError(t, err)
	require.Empty(t, page.Items, "素材列表不含聊天文件")

	message, err := chat.NewFileMessage(room.ID(), owner, file.ID(), "请查收", "file-1", time.Now(), nil)
	require.NoError(t, err)
	_, err = rooms.SaveMessage(ctx, message, []shared.ID{owner}, nil)
	require.NoError(t, err)
	outbox, err := federation.Outbox(ctx, before.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, outbox.Events, 1)
	event := outbox.Events[0]
	require.Equal(t, v1.EventMessageMedia, event.EventType)
	require.Equal(t, "文件：原图.png（2048 bytes）\n请查收\nhttps://site-a.example/f/"+message.ID().String(), event.FallbackText)

	// 边车按 v1 类型重新编码，结构里没有的字段会丢失，所以只能用现有字段。
	var wire v1.MediaMessageContent
	require.NoError(t, json.Unmarshal(event.Payload, &wire))
	encoded, err := json.Marshal(wire)
	require.NoError(t, err)
	require.JSONEq(t, string(event.Payload), string(encoded))
	require.Len(t, wire.Items, 1)
	require.Equal(t, v1.MediaItem{MediaID: file.ID().String(), MimeType: "application/octet-stream", Size: 2048, Alt: "原图.png"}, wire.Items[0])
	local, err := federation.LocalMedia(ctx, file.ID().String())
	require.NoError(t, err)
	require.Equal(t, "application/octet-stream", local.MIMEType)

	sender := owner.String() + "@site-a.example"
	_, _, err = peer.UpsertShadow(ctx, v1.UpsertShadowUserRequest{FederationID: sender, DisplayName: "甲"})
	require.NoError(t, err)
	wire.Items[0].MediaID += "@site-a.example"
	content, err := json.Marshal(wire)
	require.NoError(t, err)
	record, _, err := peer.WriteMessage(ctx, mirror, v1.WriteMessageRequest{
		FederationID: "01J9Z8FILEMSG@site-a.example", Seq: 1, SenderFederationID: sender, EventType: event.EventType, Content: content, FallbackText: event.FallbackText,
	})
	require.NoError(t, err)
	received := uuid.MustParse(record.LocalMessageID)
	var row model.ChatMessage
	require.NoError(t, b.First(&row, "id = ?", received).Error)
	require.Equal(t, "file", row.MessageType)
	require.Equal(t, "请查收", row.Content)
	items, err := peer.RemoteMedia(ctx, mirror, received)
	require.NoError(t, err)
	require.Len(t, items, 1)
	require.Equal(t, "原图.png", items[0].Alt)

	_, _, err = peer.Redact(ctx, mirror, record.FederationID, v1.RedactMessageRequest{
		RedactFederationID: "01J9Z8FILEDEL@site-a.example", SenderFederationID: sender, Seq: 2,
	})
	require.NoError(t, err)
	items, err = peer.RemoteMedia(ctx, mirror, received)
	require.NoError(t, err)
	require.Empty(t, items)
	_, _, err = federation.Ack(ctx, room.ID().UUID(), v1.AckMessageRequest{TxnID: message.ID().String(), FederationID: record.FederationID, Seq: 1})
	require.NoError(t, err)
	require.NoError(t, a.Exec("UPDATE chat_messages SET deleted_at = now() WHERE id = ?", message.ID().UUID()).Error)
	_, err = federation.LocalMedia(ctx, file.ID().String())
	require.Error(t, err, "删除后对端不能再取文件")
}

// iPhone 直接发出的视频多是 QuickTime。两个方向都要按视频传递，旧版本降级成文字的来件由迁移恢复。
func TestChatFederationQuickTimeVideo(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := t.Context()
	owner := preseedAuthor(t, db)
	const roomAddress = "01J9Z8CLIP@site-a.example"
	rooms, federation := NewChatRepository(db), NewChatFederationRepository(db, "site-a.example")
	room, err := chat.NewConversation(chat.ConversationRoom, owner, "发视频", time.Now())
	require.NoError(t, err)
	member, err := chat.NewMember(room.ID(), owner, chat.MemberOwner, time.Now())
	require.NoError(t, err)
	require.NoError(t, rooms.SaveConversation(ctx, room, []*chat.Member{member}))
	_, err = federation.Enable(ctx, room.ID().UUID(), v1.EnableFederationRequest{
		ActorLocalUserID: owner.String(), FederationRoomID: roomAddress, OwnerDomain: "site-a.example", Role: v1.FederationRoleOwner,
	})
	require.NoError(t, err)
	before, err := federation.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)

	file, err := upload.NewFile(shared.NewID(), owner, upload.PurposeChat, "clip.mov", "/srv/uploads/chat/clip.mov", "/uploads/chat/clip.mov", 4096, "video/quicktime", "hash-clip")
	require.NoError(t, err)
	require.NoError(t, NewFileRepository(db).Save(ctx, file))
	message, err := chat.NewVideoMessage(room.ID(), owner, []shared.ID{file.ID()}, "", "clip-1", time.Now(), nil)
	require.NoError(t, err)
	_, err = rooms.SaveMessage(ctx, message, []shared.ID{owner}, nil)
	require.NoError(t, err)
	outbox, err := federation.Outbox(ctx, before.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, outbox.Events, 1)
	require.Equal(t, v1.EventMessageMedia, outbox.Events[0].EventType)
	var wire v1.MediaMessageContent
	require.NoError(t, json.Unmarshal(outbox.Events[0].Payload, &wire))
	require.Len(t, wire.Items, 1)
	require.Equal(t, "video/quicktime", wire.Items[0].MimeType)

	const sender = "peer@site-b.example"
	_, _, err = federation.UpsertShadow(ctx, v1.UpsertShadowUserRequest{FederationID: sender, DisplayName: "乙"})
	require.NoError(t, err)
	content, err := json.Marshal(v1.MediaMessageContent{Items: []v1.MediaItem{{MediaID: "clip@site-b.example", MimeType: "video/quicktime", Size: 4096}}})
	require.NoError(t, err)
	record, _, err := federation.WriteMessage(ctx, room.ID().UUID(), v1.WriteMessageRequest{
		FederationID: "01J9Z8CLIPMSG@site-b.example", Seq: 2, SenderFederationID: sender, EventType: v1.EventMessageMedia, Content: content, FallbackText: "[视频]",
	})
	require.NoError(t, err)
	received := func() (row model.ChatMessage) {
		require.NoError(t, db.First(&row, "id = ?", record.LocalMessageID).Error)
		return row
	}
	require.Equal(t, "video", received().MessageType)

	runMigration := func(name string) {
		script, err := os.ReadFile(filepath.Join(strings.TrimPrefix(migrationsAbsDir(t), "file:"), name))
		require.NoError(t, err)
		require.NoError(t, db.Exec(string(script)).Error)
	}
	// 回滚后与旧版本写入的一致：没有配文时是占位文字，有配文时是配文。重新升级都要恢复成视频。
	latest, err := federation.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)
	for _, tc := range []struct{ caption, fallback string }{{"", appchat.SanitizeFederationText("[视频]")}, {"海边", "海边"}} {
		require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
			if err := tx.Exec("SELECT set_config('violet.kizuna_apply', 'yes', true)").Error; err != nil {
				return err
			}
			return tx.Exec("UPDATE chat_messages SET content = ? WHERE id = ?", tc.caption, record.LocalMessageID).Error
		}))
		runMigration("206_federate_quicktime_video.down.sql")
		require.Equal(t, "text", received().MessageType)
		require.Equal(t, tc.fallback, received().Content)
		runMigration("206_federate_quicktime_video.up.sql")
		require.Equal(t, "video", received().MessageType)
		require.Equal(t, tc.caption, received().Content)
	}
	// 一条消息里有多个视频也要恢复；全部超限的仍无法播放，保留文字。
	for i, tc := range []struct {
		sizes []int64
		want  string
	}{{[]int64{(50 << 20) + 1, 4096}, "video"}, {[]int64{(50 << 20) + 1}, "text"}} {
		media := v1.MediaMessageContent{}
		for j, size := range tc.sizes {
			media.Items = append(media.Items, v1.MediaItem{MediaID: fmt.Sprintf("many%d-%d@site-b.example", i, j), MimeType: "video/quicktime", Size: size})
		}
		content, err := json.Marshal(media)
		require.NoError(t, err)
		record, _, err = federation.WriteMessage(ctx, room.ID().UUID(), v1.WriteMessageRequest{
			FederationID: fmt.Sprintf("01J9Z8MANY%d@site-b.example", i), Seq: int64(3 + i), SenderFederationID: sender, EventType: v1.EventMessageMedia, Content: content, FallbackText: "[视频]",
		})
		require.NoError(t, err)
		require.Equal(t, tc.want, received().MessageType)
		runMigration("206_federate_quicktime_video.down.sql")
		require.Equal(t, "text", received().MessageType)
		runMigration("206_federate_quicktime_video.up.sql")
		require.Equal(t, tc.want, received().MessageType)
	}
	after, err := federation.Outbox(ctx, latest.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Empty(t, after.Events, "恢复来件不能产生对外编辑事件")
}

// 机器人的头像从媒体库选取，不在头像目录里也要能被对端读到，停用后不再提供。
func TestChatFederationBotAvatar(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner, bot := preseedAuthor(t, db), preseedBot(t, db)
	const domain = "site-a.example"
	federation := NewChatFederationRepository(db, domain)
	room := uuid.New()
	require.NoError(t, db.Create(&model.ChatConversation{ID: room, Kind: "room", Title: "群聊", OwnerID: owner.UUID()}).Error)
	require.NoError(t, db.Create(&model.ChatConversationMember{ConversationID: room, UserID: owner.UUID(), Role: "owner"}).Error)
	require.NoError(t, db.Create(&model.ChatConversationMember{ConversationID: room, UserID: bot.UUID(), Role: "member"}).Error)
	_, err := federation.Enable(ctx, room, v1.EnableFederationRequest{
		ActorLocalUserID: owner.String(), FederationRoomID: "01J9Z8BOTAVA@site-a.example", OwnerDomain: domain, Role: v1.FederationRoleOwner,
	})
	require.NoError(t, err)
	before, err := federation.Outbox(ctx, "", 50, 0)
	require.NoError(t, err)

	file, err := upload.NewFile(shared.NewID(), owner, upload.PurposeChat, "mofu.png", "/srv/uploads/media/mofu.png", "/uploads/media/mofu.png", 1024, "image/png", "hash")
	require.NoError(t, err)
	require.NoError(t, NewFileRepository(db).Save(ctx, file))
	require.NoError(t, db.Exec("UPDATE users SET avatar_url = ? WHERE id = ?", file.URL(), bot.UUID()).Error)

	local, err := federation.LocalUser(ctx, bot.UUID())
	require.NoError(t, err)
	require.NotEmpty(t, local.AvatarMediaID)
	require.False(t, local.CanLogin)
	outbox, err := federation.Outbox(ctx, before.NextCursor, 50, 0)
	require.NoError(t, err)
	require.Len(t, outbox.Events, 1)
	require.Equal(t, "kizuna.user.profile", outbox.Events[0].EventType)
	require.Contains(t, string(outbox.Events[0].Payload), local.AvatarMediaID)
	media, err := federation.LocalMedia(ctx, local.AvatarMediaID)
	require.NoError(t, err)
	require.Equal(t, "image/png", media.MIMEType)
	require.Equal(t, file.Path(), media.Path)

	require.NoError(t, db.Exec("UPDATE chat_bots SET enabled = false WHERE user_id = ?", bot.UUID()).Error)
	_, err = federation.LocalMedia(ctx, local.AvatarMediaID)
	require.Error(t, err)
}
