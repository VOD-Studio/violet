package gorm

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
	chathttp "violet-api/internal/interfaces/http/handler/chat"
)

func TestChatFederationBotRoomNotifications(t *testing.T) {
	db := setupIntegrationDB(t)
	const domain, secret = "violet.example", "test-federation-bot-function-secret"
	repo := NewChatFederationRepository(db, domain)
	owner, member, outsider, bot := preseedAuthor(t, db), preseedAuthor(t, db), preseedAuthor(t, db), preseedBot(t, db)
	remote, _, err := repo.UpsertShadow(t.Context(), v1.UpsertShadowUserRequest{FederationID: "shadow@peer.example", DisplayName: "隔壁站成员"})
	require.NoError(t, err)
	shadow := shared.MustParseID(remote.LocalUserID)
	room := uuid.New()
	require.NoError(t, db.Create(&model.ChatConversation{ID: room, Kind: "room", Title: "海边", OwnerID: owner.UUID()}).Error)
	for id, role := range map[shared.ID]string{owner: "owner", member: "member", bot: "member", shadow: "member"} {
		require.NoError(t, db.Create(&model.ChatConversationMember{ConversationID: room, UserID: id.UUID(), Role: role}).Error)
	}
	_, err = repo.Enable(t.Context(), room, v1.EnableFederationRequest{
		ActorLocalUserID: owner.String(), FederationRoomID: "01J9Z8NOTIFYROOM@" + domain, OwnerDomain: domain, Role: v1.FederationRoleOwner,
	})
	require.NoError(t, err)
	isMuted := func(actor shared.ID) bool {
		t.Helper()
		var m model.ChatConversationMember
		require.NoError(t, db.Take(&m, "conversation_id = ? AND user_id = ?", room, actor.UUID()).Error)
		return m.IsMuted
	}
	var observed []bool
	publish := func(_ context.Context, events []domainchat.Event) {
		require.Len(t, events, 1)
		event := events[0]
		require.Equal(t, domainchat.EventMemberChanged, event.Type)
		require.Equal(t, member, event.UserID)
		require.Equal(t, room.String(), event.Payload["conversation_id"])
		require.Equal(t, member.String(), event.Payload["user_id"])
		observed = append(observed, isMuted(member))
	}
	functions := appchat.NewFederationBotFunctions(repo, nil, nil, nil, true)
	adapter := chathttp.FederationAdapter(repo, secret, t.TempDir(), publish, nil, nil, nil, functions)
	botAddress := "bot@peer.example"
	call := func(action, callID string, actor shared.ID, muted bool, status int) *httptest.ResponseRecorder {
		t.Helper()
		arguments, err := json.Marshal(map[string]bool{"muted": muted})
		require.NoError(t, err)
		payload, err := json.Marshal(v1.BotFunctionCall{
			CallID: callID + "@peer.example", BotFederationID: botAddress,
			ActorLocalUserID: actor.String(), LocalRoomID: room.String(), Arguments: arguments,
		})
		require.NoError(t, err)
		req := httptest.NewRequest(http.MethodPost, "/adapter/v1/bot-functions/violet.room_notifications/"+action, bytes.NewReader(payload))
		req.Header.Set("Authorization", "Bearer "+secret)
		res := httptest.NewRecorder()
		adapter.ServeHTTP(res, req)
		require.Equal(t, status, res.Code, res.Body.String())
		return res
	}
	const first, second, third = "01J9Z8NOTIFYFIRST", "01J9Z8NOTIFYSECOND", "01J9Z8NOTIFYTHIRD"

	preview := call("preview", first, member, true, http.StatusOK)
	require.Contains(t, preview.Body.String(), "仅确认者自己的通知")
	require.False(t, isMuted(member), "preview is read-only")
	for _, notHumanMember := range []shared.ID{bot, shadow, outsider} {
		call("preview", first, notHumanMember, true, http.StatusForbidden)
		call("execute", first, notHumanMember, true, http.StatusForbidden)
	}

	applied := call("execute", first, member, true, http.StatusOK)
	require.Contains(t, applied.Body.String(), `"status":"done"`)
	require.True(t, isMuted(member))
	require.False(t, isMuted(owner), "changes only the confirming member")
	call("execute", second, member, false, http.StatusOK)
	retry := call("execute", first, member, true, http.StatusOK)
	require.JSONEq(t, applied.Body.String(), retry.Body.String())
	require.False(t, isMuted(member), "replaying a completed call must not undo a later change")

	call("preview", third, member, true, http.StatusOK)
	require.NoError(t, db.Exec("UPDATE users SET is_active = false WHERE id = ?", member.UUID()).Error)
	call("execute", third, member, true, http.StatusForbidden)
	require.False(t, isMuted(member), "execution rechecks identity even after successful preview")
	retry = call("execute", first, member, true, http.StatusOK)
	require.JSONEq(t, applied.Body.String(), retry.Body.String(), "a committed operation survives loss of membership eligibility")
	call("execute", first, member, false, http.StatusConflict)
	call("execute", first, owner, true, http.StatusConflict)
	botAddress = "another@peer.example"
	call("execute", first, member, true, http.StatusConflict)
	botAddress = "bot@peer.example"
	require.False(t, isMuted(member), "neither retries nor conflicts may overwrite a later choice")

	require.NoError(t, db.Exec("UPDATE chat_federation_rooms SET read_only = true WHERE room_id = ?", room).Error)
	call("preview", third, owner, true, http.StatusConflict)
	call("execute", third, owner, true, http.StatusConflict)
	retry = call("execute", first, member, true, http.StatusOK)
	require.JSONEq(t, applied.Body.String(), retry.Body.String())
	require.False(t, isMuted(owner), "archived room cannot be changed")
	require.Equal(t, []bool{true, false}, observed, "only committed changes notify the confirming member")
	var recipients []uuid.UUID
	require.NoError(t, db.Model(&model.ChatEvent{}).
		Where("event_type = ? AND payload->>'conversation_id' = ?", domainchat.EventMemberChanged, room.String()).
		Pluck("user_id", &recipients).Error)
	require.Equal(t, []uuid.UUID{member.UUID(), member.UUID()}, recipients, "reconnects must not replay duplicate or private events to other members")
}
