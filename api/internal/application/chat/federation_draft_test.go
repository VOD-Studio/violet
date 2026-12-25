package chat

import (
	"context"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

func TestSaveBotReplySendsFederatedDrafts(t *testing.T) {
	svc, repo, conversationID, humanID, botID, _ := newBotReadService(t)
	room := v1.Room{Federated: true}
	svc.WithFederationRoom(func(context.Context, uuid.UUID) (v1.Room, error) { return room, nil })
	sent := make(chan FederationEphemeral, 4)
	svc.WithFederationEphemeral(func(_ context.Context, event FederationEphemeral) { sent <- event })
	next := func() FederationEphemeral {
		t.Helper()
		select {
		case event := <-sent:
			return event
		case <-time.After(5 * time.Second):
			t.Fatal("没有发给其他站点")
			return FederationEphemeral{}
		}
	}
	save := func(key string, status domainchat.BotReplyStatus, content string) {
		t.Helper()
		require.NoError(t, svc.SaveBotReply(t.Context(), BotReplyInput{
			UserID: botID, ConversationID: conversationID, IdempotencyKey: key, Status: status, Content: content,
			Steps: []domainchat.BotToolCall{{ID: "1", Kind: domainchat.BotStepThink, Name: "思考", Text: "先查一下", Status: domainchat.BotToolCallRunning}},
		}))
		repo.existing = repo.saved
	}

	save("draft", domainchat.BotReplyThinking, "")
	event := next()
	assert.Equal(t, v1.EphemeralKindTyping, event.Kind, "没有正文时只提示正在输入")
	assert.Empty(t, event.TxnID)

	emoji := domainshared.NewID().String()
	save("draft", domainchat.BotReplyStreaming, "@(human:"+humanID.String()+") 看 [普通][笑:"+emoji+"]![img:"+emoji+"]")
	event = next()
	assert.Equal(t, FederationEphemeral{
		RoomID: conversationID.String(), UserID: botID.String(), Kind: v1.EphemeralKindDraft, Active: true, TTLMS: 60000,
		TxnID: repo.saved.ID().String(), Rev: 2, Body: "@human 看 [普通][笑][图片]",
	}, event)

	save("draft", domainchat.BotReplyFailed, "看")
	event = next()
	assert.True(t, event.Cancelled, "失败的回复不会同步，要收回草稿")
	assert.False(t, event.Active)
	assert.EqualValues(t, 3, event.Rev)

	repo.existing = nil
	save("done", domainchat.BotReplyCompleted, "写完了")
	room.Federated = false
	repo.existing = nil
	save("local", domainchat.BotReplyStreaming, "只在本站")
	assert.Never(t, func() bool { return len(sent) > 0 }, 50*time.Millisecond, 10*time.Millisecond, "写完的走正常同步，没有互联的房间不发")
}

func TestPublishFederatedDraft(t *testing.T) {
	svc, _, _, humanID, _, _ := newBotReadService(t)
	notifier := svc.notifier.(*captureNotifier)
	room, sender := uuid.New(), uuid.New()
	recipients := []FederationEphemeralRecipient{{SenderID: sender, UserID: humanID.UUID()}}
	svc.PublishFederatedEphemeral(room, v1.EphemeralEventRequest{
		Kind: v1.EphemeralKindDraft, Active: true, TTLMS: 1 << 40, TxnID: "txn", Rev: 3, Body: "你好 @(x:1) [笑]",
	}, recipients)
	svc.PublishFederatedEphemeral(room, v1.EphemeralEventRequest{Kind: v1.EphemeralKindDraft, TxnID: "txn", Rev: 4, Cancelled: true}, recipients)
	require.Len(t, notifier.pushed, 2)
	dto := notifier.pushed[0].dto
	assert.Equal(t, "message.draft", dto.Type)
	assert.Empty(t, dto.ID, "不参与断线续传")
	assert.Equal(t, map[string]any{
		"conversation_id": room.String(), "user_id": sender.String(), "txn_id": "txn", "rev": int64(3),
		"cancelled": false, "ttl_ms": int64(60000), "content": "你好 @（x:1) ［笑]",
	}, dto.Data)
	assert.Equal(t, true, notifier.pushed[1].dto.Data["cancelled"])
	assert.NotContains(t, notifier.pushed[1].dto.Data, "content")
}
