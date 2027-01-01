package chat

import (
	"context"
	"time"

	"violet-api/internal/domain/shared"
)

// BotActivityRepository 读写灵伴手上的事：哪些消息在排队，哪些会话里它还在写。
type BotActivityRepository interface {
	// ReplaceBotQueue 用完整的清单替换会话里的排队，返回刚排上或刚离开的消息。不属于该会话的 messageIDs 忽略。
	ReplaceBotQueue(ctx context.Context, conversationID shared.ID, messageIDs []shared.ID, now time.Time) (changed []shared.ID, err error)
	// QueuedForBot 返回 messageIDs 里 since 之后还在排队的。
	QueuedForBot(ctx context.Context, messageIDs []shared.ID, since time.Time) (map[shared.ID]bool, error)
	// ListActiveBotReplies 返回各会话里 since 之后更新过、还没写完的回复，先写的在前。
	ListActiveBotReplies(ctx context.Context, conversationIDs []shared.ID, since time.Time) ([]*Message, error)
}
