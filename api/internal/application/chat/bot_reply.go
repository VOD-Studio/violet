package chat

import (
	"context"
	"errors"
	"time"

	"github.com/rs/zerolog/log"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

// BotReplyInput 是一条正在生成的回复到目前为止的完整内容。
type BotReplyInput struct {
	UserID         domainshared.ID
	ConversationID domainshared.ID
	// ReplyToID 被引用的消息；零值表示不引用。只在第一次提交时使用。
	ReplyToID domainshared.ID
	// IdempotencyKey 同一条回复每次提交都相同。
	IdempotencyKey string
	Content        string
	Steps          []domainchat.BotToolCall
	Status         domainchat.BotReplyStatus
	Details        domainchat.BotReplyDetails
}

// SaveBotReply 保存自动账号正在生成的回复，第一次提交时创建消息，结束后不能再提交。
//
// 开头和结束的事件可以断线补发，中途的更新只推给在线成员。浏览器通知、频道提及和
// MessageObserver 等到写完才触发，它们需要完整的正文。
func (s *Service) SaveBotReply(ctx context.Context, in BotReplyInput) error {
	conversation, err := s.repo.FindByIDForMember(ctx, in.ConversationID, in.UserID)
	if err != nil {
		return err
	}
	message, err := s.repo.FindMessageByIdempotency(ctx, in.ConversationID, in.UserID, in.IdempotencyKey)
	created := errors.Is(err, domainchat.ErrMessageNotFound)
	if err != nil && !created {
		return err
	}
	if created {
		if (in.Status == domainchat.BotReplyFailed && in.Details.Reason != domainchat.BotReasonLength) || (in.Status == domainchat.BotReplyCompleted && in.Content == "") {
			// 没有显示过就结束，也没有正文，不必留下一条空消息。
			return nil
		}
		if message, err = s.newBotReply(ctx, conversation, in); err != nil {
			return err
		}
	}
	if s.customEmojis != nil && in.Content != "" {
		if err := s.customEmojis.ValidateContent(ctx, in.Content, in.UserID); err != nil {
			return err
		}
	}
	mentioned, err := s.validateMentions(ctx, in.ConversationID, in.Content, conversation.Kind())
	if err != nil {
		return err
	}
	if err := message.AdvanceBotReply(domainchat.BotReplyUpdate{Content: in.Content, Steps: in.Steps, Status: in.Status, Details: in.Details}, s.now()); err != nil {
		return err
	}
	members, err := s.repo.ListMembers(ctx, in.ConversationID, false)
	if err != nil {
		return err
	}
	settled := message.BotReply().Settled()
	recipients := memberIDs(members)
	switch {
	case created:
		preview := "正在回复…"
		if settled {
			names, err := s.resolveMentions(ctx, message.Content())
			if err != nil {
				return err
			}
			preview = truncatePreview(humanizeMentionTokens(message.Content(), names), 120)
		}
		events, err := s.repo.SaveMessage(ctx, message, recipients, map[string]any{"preview": preview})
		if err != nil {
			return err
		}
		s.pushEvents(ctx, events)
	default:
		events, err := s.repo.UpdateBotReply(ctx, message, recipients)
		if err != nil {
			return err
		}
		if err := s.pushBotReply(ctx, message, recipients, events); err != nil {
			return err
		}
	}
	s.sendFederatedDraft(ctx, message)
	if !settled {
		return nil
	}
	if replyTo := message.ReplyToID(); replyTo != nil {
		if _, err := s.MarkRead(ctx, in.UserID, in.ConversationID, *replyTo); err != nil {
			log.Warn().Err(err).Str("message_id", message.ID().String()).Msg("回复已完成，但推进已读位置失败")
		}
	}
	// 写到长度上限时正文照常算作回答，该通知的人还是要通知。
	reply := message.BotReply()
	answered := reply.Status() == domainchat.BotReplyCompleted || reply.Details().Reason == domainchat.BotReasonLength
	if !answered || message.Content() == "" {
		return nil
	}
	return s.announceBotReply(ctx, conversation, message, members, mentioned)
}

func (s *Service) newBotReply(ctx context.Context, conversation *domainchat.Conversation, in BotReplyInput) (*domainchat.Message, error) {
	if conversation.IsArchived() {
		return nil, domainchat.ErrChannelArchived
	}
	if err := s.requireWritableFederationRoom(ctx, in.ConversationID); err != nil {
		return nil, err
	}
	var replyToID *domainshared.ID
	if !in.ReplyToID.IsZero() {
		target, err := s.repo.FindMessage(ctx, in.ConversationID, in.ReplyToID)
		if err != nil {
			return nil, err
		}
		if target.DeletedAt() != nil || target.Type() == domainchat.MessageSystem {
			return nil, domainshared.BadRequest("消息不可引用")
		}
		replyToID = &in.ReplyToID
	}
	return domainchat.NewBotReplyMessage(in.ConversationID, in.UserID, in.IdempotencyKey, s.now(), replyToID)
}

// pushBotReply 把最新内容推给在线成员；events 是结束时已经落库、可以补发的事件。
//
// 中途的更新不带 ID，SSE 不写 id 行，不影响断线后的续传位置。
func (s *Service) pushBotReply(ctx context.Context, message *domainchat.Message, recipients []domainshared.ID, events []domainchat.Event) error {
	if s.notifier == nil {
		return nil
	}
	dto, err := s.messageDTO(ctx, message, message.SenderID())
	if err != nil {
		return err
	}
	fill := func(frame EventDTO, recipient domainshared.ID) EventDTO {
		frame.Data["content"], frame.Data["bot_reply"] = dto.Content, dto.BotReply
		if len(dto.Mentions) > 0 {
			frame.Data["mentions"] = dto.Mentions
		}
		if len(dto.CustomEmote) > 0 {
			if emotes, emoteErr := s.resolveCustomEmote(ctx, dto.Content, recipient); emoteErr == nil && len(emotes) > 0 {
				frame.CustomEmote = emotes
			}
		}
		return frame
	}
	if message.BotReply().Settled() {
		for _, event := range events {
			s.notifier.Push(event.UserID, fill(eventEnvelope(event), event.UserID))
		}
		return nil
	}
	nowStr := s.now().Format(time.RFC3339Nano)
	for _, id := range recipients {
		frame := EventDTO{
			Type:       string(domainchat.EventMessageUpdated),
			Version:    1,
			OccurredAt: nowStr,
			Data: map[string]any{
				"conversation_id": message.ConversationID().String(),
				"message_id":      message.ID().String(),
			},
		}
		s.notifier.Push(id, fill(frame, id))
	}
	return nil
}

// announceBotReply 在写完后补上普通消息发送时的通知。
func (s *Service) announceBotReply(ctx context.Context, conversation *domainchat.Conversation, message *domainchat.Message, members []*domainchat.Member, mentioned []domainshared.ID) error {
	if hasMentionAll(message.Content()) {
		mentioned = nil
		for _, member := range members {
			if member.IsActive() && member.UserID() != message.SenderID() {
				mentioned = append(mentioned, member.UserID())
			}
		}
	}
	names, err := s.resolveMentions(ctx, message.Content())
	if err != nil {
		return err
	}
	preview := truncatePreview(humanizeMentionTokens(message.Content(), names), 120)
	payload := map[string]any{"conversation_id": message.ConversationID().String(), "message_id": message.ID().String(), "preview": preview}
	if len(mentioned) > 0 {
		payload["mentions"] = mentionIDStrings(mentioned)
	}
	var events []domainchat.Event
	for _, id := range withoutID(memberIDs(members), message.SenderID()) {
		events = append(events, domainchat.Event{UserID: id, Type: domainchat.EventMessageCreated, Payload: payload})
	}
	s.pushBrowser(ctx, events)
	if conversation.Kind() == domainchat.ConversationChannel {
		s.publishChannelMentions(ctx, conversation, message, mentioned, preview)
	}
	s.observeMessage(ctx, conversation, message, mentioned)
	return nil
}
