package gorm

import (
	"context"
	"net/http/httptest"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/VOD-Studio/kizuna/conformance"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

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
	message := model.ChatMessage{ID: uuid.New(), ConversationID: room, SenderID: actor, MessageType: "text",
		Content: "待定序的本站消息", IdempotencyKey: uuid.NewString()}
	require.NoError(t, db.Create(&message).Error)

	const secret = "kizuna-local-conformance-test-secret"
	const domain = "site-a.example"
	repo := NewChatFederationRepository(db, domain)
	server := httptest.NewServer(chathttp.FederationAdapter(repo, secret, t.TempDir(), nil, nil))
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
	_, err = federation.Enable(ctx, room.ID().UUID(), v1.EnableFederationRequest{ActorLocalUserID: owner.String(),
		FederationRoomID: "01J9Z8FORMERMEMBER@site-a.example", OwnerDomain: domain, Role: v1.FederationRoleOwner})
	require.NoError(t, err)
	require.NoError(t, rooms.LeaveMember(chat.WithFederationActor(ctx, formerMember), room.ID(), formerMember, time.Now()))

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
