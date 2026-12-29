package chat

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

type observedMessage struct {
	content   string
	mentioned int
	edited    bool
}

type captureObserver struct {
	saved     []observedMessage
	removed   []domainshared.ID
	moderated []MemberModerationEvent
}

func (o *captureObserver) MessageSaved(_ *domainchat.Conversation, message MessageDTO, mentioned []domainshared.ID, edited bool) {
	o.saved = append(o.saved, observedMessage{message.Content, len(mentioned), edited})
}

func (o *captureObserver) MessageRemoved(_, messageID domainshared.ID) {
	o.removed = append(o.removed, messageID)
}

func (o *captureObserver) MemberModerated(ev MemberModerationEvent) {
	o.moderated = append(o.moderated, ev)
}

// 站内助手要能跟上跨站群聊的上下文，并知道自己有没有被 @。
func TestPublishFederatedEventsFeedsObserver(t *testing.T) {
	now := time.Date(2026, 1, 1, 10, 0, 0, 0, time.UTC)
	remote, local, other := domainshared.NewID(), domainshared.NewID(), domainshared.NewID()
	conversation, err := domainchat.NewConversation(domainchat.ConversationRoom, local, "跨站群", now)
	require.NoError(t, err)
	message, err := domainchat.NewTextMessage(conversation.ID(), remote, "今天好冷 @(local:"+local.String()+")", "k", now, nil)
	require.NoError(t, err)
	users := newFakeUserStore()
	email, _ := domainuser.ParseEmail("remote@example.com")
	username, _ := domainuser.ParseUsername("remote")
	users.users[remote] = domainuser.NewUser(remote, email, username, domainuser.NewPasswordHash("x"))
	observer := &captureObserver{}
	svc := NewService(&replyChatRepo{conversation: conversation, target: message}, users, nil, nil, nil, "", func() time.Time { return now }, nil, nil, nil, nil).
		WithMessageObserver(observer)

	event := func(kind domainchat.ChatEventType, user domainshared.ID, mentions any) domainchat.Event {
		payload := map[string]any{"conversation_id": conversation.ID().String(), "message_id": message.ID().String()}
		if mentions != nil {
			payload["mentions"] = mentions
		}
		return domainchat.Event{UserID: user, Type: kind, Payload: payload}
	}
	publish := func(kind domainchat.ChatEventType, mentions any) {
		// 每名本站成员各有一条事件，同一条消息只转交一次。
		svc.PublishFederatedEvents(context.Background(), []domainchat.Event{event(kind, local, mentions), event(kind, other, mentions)})
	}

	publish(domainchat.EventMessageCreated, nil)
	assert.Equal(t, []observedMessage{{message.Content(), 0, false}}, observer.saved)

	publish(domainchat.EventMessageCreated, []string{local.String()})
	assert.Equal(t, observedMessage{message.Content(), 1, false}, observer.saved[1])

	publish(domainchat.EventMessageUpdated, nil)
	assert.Equal(t, observedMessage{message.Content(), 0, true}, observer.saved[2])
	publish(domainchat.EventMessageDeleted, nil)
	assert.Equal(t, []domainshared.ID{message.ID()}, observer.removed)

	// 跨站禁言/踢出事件按 event_federation_id 去重后只通知观察者一次。
	modPayload := map[string]any{
		"conversation_id":     conversation.ID().String(),
		"user_id":             remote.String(),
		"moderation_action":   "mute",
		"event_federation_id": "01MBMODTEST@peer.example",
		"actor_federation_id": "owner@peer.example",
		"reason":              "test",
	}
	svc.PublishFederatedEvents(context.Background(), []domainchat.Event{
		{UserID: local, Type: domainchat.EventMemberChanged, Payload: modPayload},
		{UserID: other, Type: domainchat.EventMemberChanged, Payload: modPayload},
	})
	require.Len(t, observer.moderated, 1)
	assert.Equal(t, "mute", observer.moderated[0].Action)
	assert.Equal(t, "01MBMODTEST@peer.example", observer.moderated[0].EventID)
	assert.Equal(t, remote, observer.moderated[0].TargetUserID)
}
