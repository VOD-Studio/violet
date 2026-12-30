package chat

import (
	"context"
	"errors"
	"testing"
	"time"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

type botReadRepo struct {
	*receiptChatRepo
	existing     *domainchat.Message
	saved        *domainchat.Message
	saveErr      error
	readErr      error
	savedPayload map[string]any
}

func (r *botReadRepo) FindMessageByIdempotency(context.Context, domainshared.ID, domainshared.ID, string) (*domainchat.Message, error) {
	if r.existing != nil {
		return r.existing, nil
	}
	return nil, domainchat.ErrMessageNotFound
}

func (r *botReadRepo) SaveMessage(_ context.Context, message *domainchat.Message, _ []domainshared.ID, payload map[string]any) ([]domainchat.Event, error) {
	if r.saveErr != nil {
		return nil, r.saveErr
	}
	r.saved, r.savedPayload = message, payload
	r.messages[message.ID()] = message
	r.listed = append([]*domainchat.Message{message}, r.listed...)
	return nil, nil
}

func (r *botReadRepo) SaveReadPosition(ctx context.Context, position *domainchat.ReadPosition, recipientIDs []domainshared.ID, payload map[string]any) (bool, []domainchat.Event, error) {
	if r.readErr != nil {
		return false, nil, r.readErr
	}
	return r.receiptChatRepo.SaveReadPosition(ctx, position, recipientIDs, payload)
}

func newBotReadService(t *testing.T) (*Service, *botReadRepo, domainshared.ID, domainshared.ID, domainshared.ID, domainshared.ID) {
	t.Helper()
	now := time.Date(2026, 9, 23, 12, 0, 0, 0, time.UTC)
	conversationID, humanID, botID := domainshared.NewID(), domainshared.NewID(), domainshared.NewID()
	target, err := domainchat.NewTextMessage(conversationID, humanID, "先回答这条", "human-1", now.Add(-2*time.Minute), nil)
	if err != nil {
		t.Fatal(err)
	}
	later, err := domainchat.NewTextMessage(conversationID, humanID, "排队中的下一条", "human-2", now.Add(-time.Minute), nil)
	if err != nil {
		t.Fatal(err)
	}
	members := make([]*domainchat.Member, 0, 2)
	for _, userID := range []domainshared.ID{humanID, botID} {
		member, err := domainchat.NewMember(conversationID, userID, domainchat.MemberMember, now.Add(-time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		members = append(members, member)
	}
	repo := &botReadRepo{receiptChatRepo: &receiptChatRepo{
		conversation: domainchat.ReconstructConversation(conversationID, humanID, domainchat.ConversationDirect, "", nil, now.Add(-time.Hour), now.Add(-time.Hour)),
		members:      members,
		messages:     map[domainshared.ID]*domainchat.Message{target.ID(): target, later.ID(): later},
		listed:       []*domainchat.Message{later, target},
		positions:    map[domainshared.ID]*domainchat.ReadPosition{},
	}}
	users := &replyUserRepo{users: map[domainshared.ID]*domainuser.User{
		humanID: newReplyUser(humanID, "human"),
		botID:   newReplyUser(botID, "saber"),
	}}
	svc := NewService(repo, users, nil, &captureNotifier{}, nil, "", func() time.Time { return now }, nil, nil, nil, nil)
	return svc, repo, conversationID, humanID, botID, target.ID()
}

func TestSendBotMessageMarksOnlyRepliedMessageRead(t *testing.T) {
	svc, repo, conversationID, humanID, botID, targetID := newBotReadService(t)
	in := SendMessageInput{UserID: botID, ConversationID: conversationID, Type: domainchat.MessageText, Content: "第一段回复", ReplyToID: targetID, IdempotencyKey: "bot-reply"}
	if _, err := svc.SendBotMessage(context.Background(), in); err != nil {
		t.Fatal(err)
	}
	position := repo.positions[botID]
	if position == nil || position.LastMessageID() == nil || !position.LastMessageID().Equal(targetID) {
		t.Fatalf("bot 已读位置 = %+v, want 被回复的人类消息", position)
	}
	events := readAdvancedEvents(repo.receiptChatRepo)
	if len(events) != 1 || len(events[0].userIDs) != 1 || !events[0].userIDs[0].Equal(humanID) {
		t.Fatalf("已读事件接收者 = %+v, want 人类发送者", events)
	}
	if events[0].payload["last_message_id"] != targetID.String() {
		t.Fatalf("已读位置推进到了其他消息: %+v", events[0].payload)
	}

	repo.positions = map[domainshared.ID]*domainchat.ReadPosition{}
	repo.existing = repo.saved
	if _, err := svc.SendBotMessage(context.Background(), in); err != nil {
		t.Fatal(err)
	}
	if repo.positions[botID] == nil {
		t.Fatal("幂等重试也应补做已读推进")
	}
}

func TestSendBotMessageDoesNotMarkProactiveOrFailedSend(t *testing.T) {
	svc, repo, conversationID, _, botID, targetID := newBotReadService(t)
	in := SendMessageInput{UserID: botID, ConversationID: conversationID, Type: domainchat.MessageText, Content: "主动发言", IdempotencyKey: "proactive"}
	if _, err := svc.SendBotMessage(context.Background(), in); err != nil {
		t.Fatal(err)
	}
	if len(repo.positions) != 0 {
		t.Fatal("无引用的主动消息不应推进已读")
	}
	repo.saveErr = errors.New("写消息失败")
	in.ReplyToID, in.IdempotencyKey = targetID, "failed-reply"
	if _, err := svc.SendBotMessage(context.Background(), in); err == nil {
		t.Fatal("消息保存失败应返回错误")
	}
	if len(repo.positions) != 0 {
		t.Fatal("消息未保存时不应推进已读")
	}
	repo.saveErr = nil
	repo.readErr = errors.New("写已读失败")
	if _, err := svc.SendBotMessage(context.Background(), in); err != nil {
		t.Fatalf("回复已保存时已读写入失败不应让 bot 重试发送: %v", err)
	}
}

// 早先由外部程序生成的回复仍要能翻到：正文、工具调用照常返回，思考内容按账号当时的设置展示。
func TestHistoricalBotReplyKeepsThinkingPolicy(t *testing.T) {
	svc, repo, conversationID, humanID, botUserID, _ := newBotReadService(t)
	now := time.Date(2026, 9, 23, 12, 0, 0, 0, time.UTC)
	calls := []domainchat.BotToolCall{
		{ID: "think_1", Kind: domainchat.BotStepThink, Name: "思考", Text: "想一想", Status: domainchat.BotToolCallCompleted},
		{ID: "call_1", Name: "web_search", Status: domainchat.BotToolCallRunning},
	}
	reply := domainchat.ReconstructBotReply(domainchat.BotReplyFailed, "先查一下", calls, domainchat.BotReplyDetails{}, 3, now)
	message := domainchat.ReconstructMessage(domainshared.NewID(), conversationID, botUserID, domainchat.MessageText, "第一段",
		nil, nil, nil, "old-reply", nil, nil, nil, reply, nil, now, now)
	repo.listed = []*domainchat.Message{message}
	for _, visible := range []bool{true, false} {
		bot := domainchat.ReconstructBot(domainshared.NewID(), botUserID, "Saber", "", nil, false, visible, true, now, now)
		bots := newFakeBotRepo()
		bots.bots[bot.ID()] = bot
		svc.WithBotRepository(bots)
		page, err := svc.ListMessages(context.Background(), humanID, conversationID, "", 20)
		if err != nil || len(page.Items) != 1 {
			t.Fatalf("历史消息读取失败: %+v %v", page, err)
		}
		got := page.Items[0]
		want, steps := "", 1
		if visible {
			want, steps = "先查一下", 2
		}
		if got.Content != "第一段" || got.BotReply == nil || got.BotReply.Status != "failed" || got.BotReply.Thinking != want ||
			!got.BotReply.ThinkingDefaultExpanded || len(got.BotReply.ToolCalls) != steps {
			t.Fatalf("visible=%v 时历史回复错误: %+v %+v", visible, got, got.BotReply)
		}
	}
}
