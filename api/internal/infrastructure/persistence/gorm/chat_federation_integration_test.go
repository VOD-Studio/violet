package gorm

import (
	"context"
	"net/http/httptest"
	"testing"

	"github.com/VOD-Studio/kizuna/conformance"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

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
