package chat

import (
	"context"

	"violet-api/internal/domain/shared"
)

// ChannelSummary 频道目录里的一项：频道本身、在场人数与查看者的加入状态。
type ChannelSummary struct {
	Channel *Conversation
	// MemberCount 当前有效成员数（含 Bot）。
	MemberCount int
	// Joined 查看者是否已加入。
	Joined bool
	// Muted 查看者是否静音了该频道；未加入时为 false。
	Muted bool
}

// ChannelRepository 公开频道的目录与资料端口；成员读写复用 ConversationRepository。
type ChannelRepository interface {
	// ListChannels 按创建时间列出频道；includeArchived 为 false 时排除已归档。
	ListChannels(ctx context.Context, viewerID shared.ID, includeArchived bool) ([]ChannelSummary, error)
	// FindChannel 按 ID 查找频道（含已归档）；不是频道时返回 ErrConversationNotFound。
	FindChannel(ctx context.Context, channelID shared.ID) (*Conversation, error)
	// UpdateChannel 保存频道名称、简介与归档状态。
	UpdateChannel(ctx context.Context, channel *Conversation) error
}
