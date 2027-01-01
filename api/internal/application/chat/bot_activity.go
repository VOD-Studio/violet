package chat

import (
	"context"
	"errors"
	"time"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

// botActivityTimeout 之后没有更新的排队和回复不再算数，说明 MofuBot 中断过。要比它一次回答的时限长。
const botActivityTimeout = 40 * time.Minute

// WithBotActivity 注入灵伴手上的事，没有时不显示排队和会话列表里的进度。
func (s *Service) WithBotActivity(activity domainchat.BotActivityRepository) *Service {
	s.botActivity = activity
	return s
}

// SetBotQueue 保存灵伴在会话里的排队清单，并告诉在线成员哪些消息排上了、哪些不排了。
func (s *Service) SetBotQueue(ctx context.Context, botUserID, conversationID domainshared.ID, messageIDs []domainshared.ID) error {
	if s.botActivity == nil {
		return nil
	}
	if _, err := s.repo.FindByIDForMember(ctx, conversationID, botUserID); err != nil {
		return err
	}
	changed, err := s.botActivity.ReplaceBotQueue(ctx, conversationID, messageIDs, s.now())
	if err != nil || len(changed) == 0 || s.notifier == nil {
		return err
	}
	queued := make(map[domainshared.ID]bool, len(messageIDs))
	for _, id := range messageIDs {
		queued[id] = true
	}
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err != nil {
		return err
	}
	at := s.now().Format(time.RFC3339Nano)
	for _, memberID := range memberIDs(members) {
		for _, messageID := range changed {
			s.notifier.Push(memberID, EventDTO{
				Type: string(domainchat.EventMessageUpdated), Version: 1, OccurredAt: at,
				Data: map[string]any{"conversation_id": conversationID.String(), "message_id": messageID.String(), "bot_queued": queued[messageID]},
			})
		}
	}
	return nil
}

// AnswerNext 让灵伴停下正在写的，先回应 userID 自己排队的一条。
func (s *Service) AnswerNext(ctx context.Context, userID, conversationID, messageID domainshared.ID) error {
	if _, err := s.repo.FindByIDForMember(ctx, conversationID, userID); err != nil {
		return err
	}
	message, err := s.repo.FindMessage(ctx, conversationID, messageID)
	if err != nil {
		return err
	}
	if !message.SenderID().Equal(userID) {
		return domainshared.Forbidden("只有发这条消息的人可以")
	}
	gone := domainshared.Conflict("这条已经不在排队了")
	queued, err := s.loadBotQueue(ctx, []*domainchat.Message{message})
	if err != nil {
		return err
	}
	if !queued[messageID] || s.botReplyControl == nil {
		return gone
	}
	if err = s.botReplyControl.AnswerNext(ctx, conversationID, messageID); errors.Is(err, ErrBotReplyGone) {
		return gone
	}
	return err
}

// loadBotQueue 查出 messages 里还在排队的。
func (s *Service) loadBotQueue(ctx context.Context, messages []*domainchat.Message) (map[domainshared.ID]bool, error) {
	var ids []domainshared.ID
	for _, message := range messages {
		if message != nil && message.DeletedAt() == nil && message.BotReply() == nil && message.Type() != domainchat.MessageSystem {
			ids = append(ids, message.ID())
		}
	}
	if s.botActivity == nil || len(ids) == 0 {
		return nil, nil
	}
	return s.botActivity.QueuedForBot(ctx, ids, s.now().Add(-botActivityTimeout))
}

// activeBotReplies 查出各会话里还在写的回复，被移出的人看不到。
func (s *Service) activeBotReplies(ctx context.Context, conversations []*domainchat.Conversation, members map[string][]*domainchat.Member, viewerID domainshared.ID) (map[string][]*domainchat.Message, error) {
	var ids []domainshared.ID
	for _, conversation := range conversations {
		for _, member := range members[conversation.ID().String()] {
			if member.UserID().Equal(viewerID) {
				ids = append(ids, conversation.ID())
			}
		}
	}
	if s.botActivity == nil || len(ids) == 0 {
		return nil, nil
	}
	now := s.now()
	replies, err := s.botActivity.ListActiveBotReplies(ctx, ids, now.Add(-botActivityTimeout))
	if err != nil {
		return nil, err
	}
	out := make(map[string][]*domainchat.Message)
	for _, reply := range replies {
		if reply.BotReply() != nil && reply.BotReply().StatusAt(now) != domainchat.BotReplyFailed {
			key := reply.ConversationID().String()
			out[key] = append(out[key], reply)
		}
	}
	return out, nil
}
