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
	server := httptest.NewServer(chathttp.FederationAdapter(repo, secret, nil))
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
