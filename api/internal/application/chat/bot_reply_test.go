package chat

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

type savedMessage struct {
	message   MessageDTO
	mentioned []domainshared.ID
}

type recordingObserver struct{ saved []savedMessage }

func (o *recordingObserver) MessageSaved(_ *domainchat.Conversation, message MessageDTO, mentioned []domainshared.ID, _ bool) {
	o.saved = append(o.saved, savedMessage{message, mentioned})
}

func (o *recordingObserver) MessageRemoved(_, _ domainshared.ID) {}

type countingPush struct{ sent []PushPayload }

func (p *countingPush) Send(_ context.Context, _ *domainchat.PushSubscription, payload PushPayload) error {
	p.sent = append(p.sent, payload)
	return nil
}

func (r *botReadRepo) UpdateBotReply(ctx context.Context, message *domainchat.Message, recipientIDs []domainshared.ID) ([]domainchat.Event, error) {
	r.saved = message
	if !message.BotReply().Settled() {
		return nil, nil
	}
	return r.SaveEvent(ctx, recipientIDs, domainchat.EventMessageUpdated, map[string]any{"conversation_id": message.ConversationID().String(), "message_id": message.ID().String()})
}

func (r *botReadRepo) FindMember(_ context.Context, _, userID domainshared.ID) (*domainchat.Member, error) {
	for _, m := range r.members {
		if m.UserID().Equal(userID) {
			return m, nil
		}
	}
	return nil, domainchat.ErrMemberNotFound
}

func (r *botReadRepo) ListPushSubscriptions(_ context.Context, userID domainshared.ID) ([]*domainchat.PushSubscription, error) {
	return []*domainchat.PushSubscription{{UserID: userID, ShowPreview: true}}, nil
}

func TestSaveBotReply(t *testing.T) {
	svc, repo, conversationID, humanID, botID, targetID := newBotReadService(t)
	observer, push := &recordingObserver{}, &countingPush{}
	svc.observer, svc.push = observer, push
	notifier := svc.notifier.(*captureNotifier)
	in := BotReplyInput{UserID: botID, ConversationID: conversationID, ReplyToID: targetID, IdempotencyKey: "reply", Status: domainchat.BotReplyFailed}
	ctx := context.Background()

	require.NoError(t, svc.SaveBotReply(ctx, in))
	require.Nil(t, repo.saved, "没有显示过就停下时不留空消息")

	in.Status = domainchat.BotReplyThinking
	in.Steps = []domainchat.BotToolCall{{ID: "1", Kind: domainchat.BotStepThink, Name: "思考", Text: "先查一下", Status: domainchat.BotToolCallRunning}}
	require.NoError(t, svc.SaveBotReply(ctx, in))
	require.NotNil(t, repo.saved)
	assert.Equal(t, domainchat.BotReplyThinking, repo.saved.BotReply().Status())
	repo.existing = repo.saved
	assert.Empty(t, repo.positions, "写完之前不算已读")

	in.Status, in.Content = domainchat.BotReplyStreaming, "可以，"
	require.NoError(t, svc.SaveBotReply(ctx, in))
	require.Len(t, notifier.pushed, 2)
	live := notifier.pushed[0].dto
	assert.Empty(t, live.ID, "中途的更新不参与断线续传")
	assert.Empty(t, repo.savedEvents)
	assert.Equal(t, "可以，", live.Data["content"])
	reply := live.Data["bot_reply"].(*BotReplyDTO)
	assert.Equal(t, "先查一下", reply.ToolCalls[0].Text)
	assert.EqualValues(t, 2, reply.Revision)
	assert.Empty(t, observer.saved)
	assert.Empty(t, push.sent)

	notifier.pushed = nil
	in.Status, in.Content = domainchat.BotReplyCompleted, "可以，它耐阴 @(human:"+humanID.String()+")"
	require.NoError(t, svc.SaveBotReply(ctx, in))
	require.NotEmpty(t, repo.savedEvents)
	assert.Equal(t, domainchat.EventMessageUpdated, repo.savedEvents[0].kind)
	assert.Equal(t, in.Content, notifier.pushed[0].dto.Data["content"])
	require.Len(t, observer.saved, 1)
	assert.Equal(t, []domainshared.ID{humanID}, observer.saved[0].mentioned)
	require.Len(t, push.sent, 1, "写完后才通知，不通知自己")
	assert.Equal(t, "有人提到了你", push.sent[0].Title)
	assert.Contains(t, push.sent[0].Body, "可以，它耐阴")
	assert.True(t, repo.positions[botID].LastMessageID().Equal(targetID))

	assert.True(t, domainshared.IsDomainError(svc.SaveBotReply(ctx, in), domainshared.CodeConflict), "结束后不能再更新")
	assert.Len(t, observer.saved, 1)
}

func TestSaveBotReplyInOneGo(t *testing.T) {
	svc, repo, conversationID, _, botID, _ := newBotReadService(t)
	observer, push := &recordingObserver{}, &countingPush{}
	svc.observer, svc.push = observer, push
	require.NoError(t, svc.SaveBotReply(context.Background(), BotReplyInput{
		UserID: botID, ConversationID: conversationID, IdempotencyKey: "short", Status: domainchat.BotReplyCompleted, Content: "在呢",
		Steps: []domainchat.BotToolCall{{ID: "1", Kind: domainchat.BotStepThink, Name: "思考", Text: "打个招呼"}},
	}))
	assert.Equal(t, "在呢", repo.savedPayload["preview"], "已经写完的不能预览成正在回复")
	assert.Equal(t, "打个招呼", repo.saved.BotReply().ToolCalls()[0].Text)
	assert.Len(t, observer.saved, 1)
	assert.Len(t, push.sent, 1)
}

func TestSaveBotReplyCutShort(t *testing.T) {
	svc, repo, conversationID, _, botID, _ := newBotReadService(t)
	observer, push := &recordingObserver{}, &countingPush{}
	svc.observer, svc.push = observer, push
	require.NoError(t, svc.SaveBotReply(context.Background(), BotReplyInput{
		UserID: botID, ConversationID: conversationID, IdempotencyKey: "long", Status: domainchat.BotReplyFailed, Content: "先说前半",
		Details: domainchat.BotReplyDetails{Reason: domainchat.BotReasonLength},
	}))
	require.NotNil(t, repo.saved)
	assert.Equal(t, domainchat.BotReasonLength, repo.saved.BotReply().Details().Reason)
	assert.Len(t, observer.saved, 1, "写到长度上限也算回答过")
	assert.Len(t, push.sent, 1)
}
