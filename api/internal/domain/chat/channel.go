package chat

import (
	"strings"
	"time"

	"violet-api/internal/domain/shared"
)

// MaxChannelDescriptionLength 频道简介最大字符数，与 chat_conversations.description 一致。
const MaxChannelDescriptionLength = 200

var (
	// ErrChannelArchived 归档的频道只读。
	ErrChannelArchived = shared.Forbidden("频道已归档，不能加入或发言")
	// ErrChannelManaged 频道的名称、成员与归档由站长在后台管理。
	ErrChannelManaged = shared.Forbidden("频道由站长在后台管理")
)

func normalizeChannelDescription(description string) (string, error) {
	description = strings.TrimSpace(description)
	if len([]rune(description)) > MaxChannelDescriptionLength {
		return "", shared.BadRequest("频道简介最多 200 字")
	}
	return description, nil
}

// NewChannel 创建公开频道；创建者只记录来源，不自动成为成员。
func NewChannel(creatorID shared.ID, title, description string, now time.Time) (*Conversation, error) {
	c, err := NewConversation(ConversationChannel, creatorID, title, now)
	if err != nil {
		return nil, err
	}
	if c.description, err = normalizeChannelDescription(description); err != nil {
		return nil, err
	}
	return c, nil
}

// RestoreChannelProfile 仓储重建频道时恢复简介与归档状态。
func (c *Conversation) RestoreChannelProfile(description string, archivedAt *time.Time) {
	c.description = description
	c.archivedAt = archivedAt
}

// UpdateChannelProfile 修改频道名称与简介。
func (c *Conversation) UpdateChannelProfile(title, description string, now time.Time) error {
	if c.kind != ConversationChannel {
		return shared.BadRequest("只有频道能设置简介")
	}
	title = strings.TrimSpace(title)
	if title == "" || len([]rune(title)) > MaxRoomTitleLength {
		return shared.BadRequest("频道名称需在 1 到 80 字之间")
	}
	desc, err := normalizeChannelDescription(description)
	if err != nil {
		return err
	}
	c.title, c.description, c.UpdatedAt = title, desc, now
	return nil
}

// SetArchived 归档或恢复频道；归档后保留历史消息，只是不再能加入与发言。
func (c *Conversation) SetArchived(archived bool, now time.Time) error {
	if c.kind != ConversationChannel {
		return shared.BadRequest("只有频道能归档")
	}
	if archived {
		if c.archivedAt == nil {
			c.archivedAt = &now
		}
	} else {
		c.archivedAt = nil
	}
	c.UpdatedAt = now
	return nil
}

// Description 返回频道简介。
func (c *Conversation) Description() string { return c.description }

// ArchivedAt 返回频道归档时间；未归档为 nil。
func (c *Conversation) ArchivedAt() *time.Time { return c.archivedAt }

// IsArchived 频道是否已归档。
func (c *Conversation) IsArchived() bool { return c.archivedAt != nil }
