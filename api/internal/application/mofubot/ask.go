package mofubot

import (
	"context"
	"regexp"
	"time"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

const (
	// confirmationPath 与前端路由和聊天里识别确认链接的规则一致。
	confirmationPath = "/chat/confirm/"
	confirmationText = "需要你确认："
	// askerWindow 只接受刚发的消息，避免翻出很久以前的话来代办。
	askerWindow = 15 * time.Minute
)

// askedBy 查出提出要求的消息，以站内记录为准。不能算数时返回 nil 和可以告诉对方的原因。
func (r *Rooms) askedBy(ctx context.Context, in Asker, now time.Time) (message *domainchat.Message, reason string, err error) {
	conversationID, err := shared.ParseID(in.RoomID)
	if err != nil {
		return nil, "只能在聊天室里代办", nil
	}
	messageID, err := shared.ParseID(in.MessageID)
	if err != nil {
		return nil, "找不到提出要求的消息", nil
	}
	bot, err := r.member(ctx, conversationID)
	if err != nil {
		return nil, "", err
	}
	if bot == nil {
		return nil, "MofuBot 不在这个聊天室", nil
	}
	message, err = r.Members.FindMessage(ctx, conversationID, messageID)
	if err != nil && !shared.IsDomainError(err, shared.CodeNotFound) {
		return nil, "", err
	}
	if err != nil || message.DeletedAt() != nil || now.Sub(message.CreatedAt()) > askerWindow {
		return nil, "找不到提出要求的消息，请对方重新说一次", nil
	}
	member, err := r.Members.FindMember(ctx, conversationID, message.SenderID())
	if err != nil && !shared.IsDomainError(err, shared.CodeNotFound) {
		return nil, "", err
	}
	if err != nil || !member.IsActive() {
		return nil, "对方已经离开聊天室", nil
	}
	return message, "", nil
}

// asker 查出聊天室里是谁提出了要求。不能代办时返回 nil 和可以告诉对方的原因。
func (r *Rooms) asker(ctx context.Context, in Asker, now time.Time) (user *domainuser.User, reason string, err error) {
	message, reason, err := r.askedBy(ctx, in, now)
	if err != nil || message == nil {
		return nil, reason, err
	}
	users, err := r.Users.FindByIDs(ctx, []shared.ID{message.SenderID()})
	if err != nil {
		return nil, "", err
	}
	if len(users) != 1 || !users[0].IsActive() || users[0].IsBot() || users[0].IsShadow() {
		return nil, "只有本站的用户可以让你代办，其他站点的成员不行", nil
	}
	return users[0], "", nil
}

var (
	confirmationMessage = regexp.MustCompile(`^` + confirmationText + `(.*)\n\S+` + confirmationPath + `\S+$`)
	actionMessage       = regexp.MustCompile(`^` + actionText + `(.*)\n\S+` + actionPath + `\S+$`)
)

// withoutLink 去掉确认链接和私聊交互卡片链接再交给 MofuBot，避免它在之后的对话里照着编一个。
func withoutLink(text string) string {
	text = confirmationMessage.ReplaceAllString(text, "（已发出确认卡片：$1）")
	return actionMessage.ReplaceAllString(text, "（已发出交互卡片：$1）")
}

// postConfirmation 在聊天室里回复提出要求的人。链接在本站显示为确认卡片，其他站点显示为普通链接。
func (r *Rooms) postConfirmation(ctx context.Context, asker Asker, title, link string) error {
	bot, err := r.account(ctx)
	if err != nil {
		return err
	}
	if bot == nil {
		return ErrChatDisabled
	}
	conversationID, err := shared.ParseID(asker.RoomID)
	if err != nil {
		return err
	}
	replyTo, err := shared.ParseID(asker.MessageID)
	if err != nil {
		return err
	}
	_, err = r.Chat.SendBotMessage(ctx, appchat.SendMessageInput{
		UserID: bot.UserID(), ConversationID: conversationID, Type: domainchat.MessageText, ReplyToID: replyTo,
		Content: confirmationText + title + "\n" + link, IdempotencyKey: messageID(link),
	})
	return err
}
