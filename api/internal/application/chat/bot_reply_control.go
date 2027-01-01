package chat

import (
	"context"
	"errors"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

// BotDecision 是对一件等人同意的事的决定。
type BotDecision string

const (
	BotDecisionOnce   BotDecision = "once"
	BotDecisionAlways BotDecision = "always"
	BotDecisionReject BotDecision = "reject"
)

// ErrBotReplyGone 表示生成这条回复的服务已经不认识它，例如中途重启过。
var ErrBotReplyGone = errors.New("这条回复已经不在进行")

// BotReplyControl 把聊天里的操作交给正在写回复的服务。
type BotReplyControl interface {
	// StopReply 让它停下，reference 见 domainchat.BotReplyDetails。
	StopReply(ctx context.Context, conversationID domainshared.ID, reference string) error
	// DecideApproval 转达 userID 对一件事的决定。
	DecideApproval(ctx context.Context, conversationID, userID domainshared.ID, approvalID string, decision BotDecision) error
	// AnswerNext 让正在写的停下，先回应排队的 messageID；不再排队或正在回应别人时返回 ErrBotReplyGone。
	AnswerNext(ctx context.Context, conversationID, messageID domainshared.ID) error
}

// WithBotReplyControl 注入正在写回复的服务，没有时不能停下或表态。
func (s *Service) WithBotReplyControl(control BotReplyControl) *Service {
	s.botReplyControl = control
	return s
}

// StopBotReply 让灵伴停下正在写的回复。提出要求的人可以停，群里的房主和房管、站长也可以。
//
// 已经写完时什么也不做：点下去的时候它可能刚好说完。
func (s *Service) StopBotReply(ctx context.Context, userID, conversationID, messageID domainshared.ID, manage bool) error {
	message, asked, err := s.liveBotReply(ctx, userID, conversationID, messageID)
	if err != nil || message == nil {
		return err
	}
	if !asked && !manage {
		member, err := s.repo.FindMember(ctx, conversationID, userID)
		if err != nil {
			return err
		}
		if !member.Role().IsAdmin() {
			return domainshared.Forbidden("只有叫它的人和房间管理员可以让它停下")
		}
	}
	details := message.BotReply().Details()
	if err := s.botReplyControl.StopReply(ctx, conversationID, details.Reference); !errors.Is(err, ErrBotReplyGone) {
		return err
	}
	// 没有人会再更新这条回复，由本站收尾。
	details.StoppedByUser = true
	err = s.SaveBotReply(ctx, BotReplyInput{
		UserID: message.SenderID(), ConversationID: conversationID, IdempotencyKey: message.IdempotencyKey(),
		Content: message.Content(), Steps: message.BotReply().ToolCalls(), Status: domainchat.BotReplyFailed, Details: details,
	})
	if domainshared.IsDomainError(err, domainshared.CodeConflict) {
		return nil
	}
	return err
}

// DecideBotApproval 决定灵伴正在等的一件事，只有提出要求的人可以。
func (s *Service) DecideBotApproval(ctx context.Context, userID, conversationID, messageID domainshared.ID, approvalID string, decision BotDecision) error {
	switch decision {
	case BotDecisionOnce, BotDecisionAlways, BotDecisionReject:
	default:
		return domainshared.BadRequest("决定无效")
	}
	message, asked, err := s.liveBotReply(ctx, userID, conversationID, messageID)
	if err != nil {
		return err
	}
	expired := domainshared.Conflict("这件事已经不用决定了")
	if message == nil {
		return expired
	}
	approval := message.BotReply().Details().Approval
	if approval != nil && approval.UserID != "" {
		asked = approval.UserID == userID.String()
	}
	if !asked {
		return domainshared.Forbidden("只有提出要求的人可以决定")
	}
	if approval == nil || approval.ID != approvalID || !s.now().Before(approval.ExpiresAt) {
		return expired
	}
	err = s.botReplyControl.DecideApproval(ctx, conversationID, userID, approvalID, decision)
	if errors.Is(err, ErrBotReplyGone) {
		return expired
	}
	return err
}

// liveBotReply 读取还在写的回复，已经结束时返回 nil。asked 表示它是在回应 userID。
func (s *Service) liveBotReply(ctx context.Context, userID, conversationID, messageID domainshared.ID) (message *domainchat.Message, asked bool, err error) {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if err != nil {
		return nil, false, err
	}
	if message, err = s.repo.FindMessage(ctx, conversationID, messageID); err != nil {
		return nil, false, err
	}
	reply := message.BotReply()
	if reply == nil || s.botReplyControl == nil || (!reply.Settled() && reply.Details().Reference == "") {
		return nil, false, domainshared.BadRequest("这条消息不能这样操作")
	}
	if reply.Settled() || message.DeletedAt() != nil {
		return nil, false, nil
	}
	// 私聊里不引用对方的话，只可能是在回应对方。
	if conversation.Kind() == domainchat.ConversationDirect {
		return message, true, nil
	}
	if replyTo := message.ReplyToID(); replyTo != nil {
		target, err := s.repo.FindMessage(ctx, conversationID, *replyTo)
		if err != nil && !domainshared.IsDomainError(err, domainshared.CodeNotFound) {
			return nil, false, err
		}
		asked = err == nil && target.SenderID().Equal(userID)
	}
	return message, asked, nil
}
