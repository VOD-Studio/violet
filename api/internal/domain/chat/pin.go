package chat

import (
	"time"

	"violet-api/internal/domain/shared"
)

const (
	// MaxPinnedMessages 一个会话能置顶的消息数。
	MaxPinnedMessages = 50
	// MaxPinnedConversations 一个人能置顶的会话数。
	MaxPinnedConversations = 10
)

// MessagePin 会话里的一条置顶。
type MessagePin struct {
	// Message 被置顶的消息，不含已删除的。
	Message *Message
	// PinnedBy 置顶的人；账号清理后为 nil。
	PinnedBy *shared.ID
	// PinnedAt 置顶时间。
	PinnedAt time.Time
}

// MessageKind 按内容筛选消息的分类。
type MessageKind string

const (
	// MessageKindMedia 图片和视频，不含贴纸。
	MessageKindMedia MessageKind = "media"
	// MessageKindFile 文件，以及正文里带链接的消息。
	MessageKindFile MessageKind = "file"
)

// MessageQuery 在一个会话的全部历史里找消息，按时间倒序翻页，不含已删除的和系统消息。
type MessageQuery struct {
	// ConversationID 要找的会话。
	ConversationID shared.ID
	// Text 正文、配文或文件名里要有的字，不分大小写；空表示不限。
	Text string
	// Kind 只要这一类；空表示不限。
	Kind MessageKind
	// Cursor 上一页的末尾；空表示从最新的开始。
	Cursor *MessageCursor
	// Limit 至多返回几条。
	Limit int
}

// PinnedAt 返回本人把会话置顶的时间；没有置顶时为 nil。
func (m *Member) PinnedAt() *time.Time { return m.pinnedAt }

// SetPinnedAt 从持久化数据恢复置顶时间。
func (m *Member) SetPinnedAt(at *time.Time) { m.pinnedAt = at }
