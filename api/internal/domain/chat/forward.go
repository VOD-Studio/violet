package chat

import (
	"strings"
	"time"

	"violet-api/internal/domain/shared"
)

// ForwardInput 把一条消息原样带到另一个会话时给出的信息。
type ForwardInput struct {
	// ConversationID 目标会话 ID。
	ConversationID shared.ID
	// SenderID 转发的人。
	SenderID shared.ID
	// Content 目标会话里能直接显示的正文；提及已换成普通文字。
	Content string
	// WithSource 是否写明最初是谁说的。
	WithSource bool
	// IdempotencyKey 本次转发到这个会话的幂等键。
	IdempotencyKey string
	// Now 转发时间。
	Now time.Time
}

// Forward 生成转发到另一个会话的新消息，不带引用、回应和生成过程。
//
// 转发一条转发来的消息时，来源仍是最初的作者。
func (m *Message) Forward(in ForwardInput) (*Message, error) {
	if m.deletedAt != nil || m.messageType == MessageSystem {
		return nil, shared.BadRequest("这条消息不能转发")
	}
	if m.messageType == MessageText && strings.TrimSpace(in.Content) == "" {
		return nil, shared.BadRequest("这条消息没有能转发的内容")
	}
	if err := validateIdempotencyKey(in.IdempotencyKey); err != nil {
		return nil, err
	}
	copied := newMessage(in.ConversationID, in.SenderID, m.messageType, in.Content, m.mediaIDs, m.sharedTweetID, nil, in.IdempotencyKey, in.Now)
	copied.sticker, copied.musicShare, copied.videoRenditions = m.sticker, m.musicShare, m.videoRenditions
	if in.WithSource {
		origin := m.senderID
		if m.forwardedFrom != nil {
			origin = *m.forwardedFrom
		}
		copied.forwardedFrom = &origin
	}
	return copied, nil
}

// ForwardedFrom 返回转发来源的作者；不是转发、或转发时没带来源时为 nil。
func (m *Message) ForwardedFrom() *shared.ID { return m.forwardedFrom }

// SetForwardedFrom 从持久化数据恢复转发来源。
func (m *Message) SetForwardedFrom(userID shared.ID) { m.forwardedFrom = &userID }

// IsRecalled 返回消息是否由发送者自己撤回。
func (m *Message) IsRecalled() bool {
	return m.deletedBy != nil && m.deletedBy.Equal(m.senderID)
}
