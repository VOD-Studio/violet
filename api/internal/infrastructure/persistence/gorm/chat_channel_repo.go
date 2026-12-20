package gorm

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"gorm.io/gorm"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

var _ domainchat.ChannelRepository = (*ChatRepository)(nil)

type channelSummaryRow struct {
	model.ChatConversation
	MemberCount int
	Joined      bool
	Muted       bool
}

// ListChannels 按创建时间列出频道，附在场人数与查看者的加入、静音状态。
func (r *ChatRepository) ListChannels(ctx context.Context, viewerID domainshared.ID, includeArchived bool) ([]domainchat.ChannelSummary, error) {
	viewer := uuid.Nil
	if !viewerID.IsZero() {
		viewer = viewerID.UUID()
	}
	q := r.db.WithContext(ctx).Table("chat_conversations c").
		Select(`c.*,
			(SELECT count(*) FROM chat_conversation_members m WHERE m.conversation_id = c.id AND m.left_at IS NULL) AS member_count,
			(me.user_id IS NOT NULL) AS joined,
			COALESCE(me.is_muted, false) AS muted`).
		Joins("LEFT JOIN chat_conversation_members me ON me.conversation_id = c.id AND me.user_id = ? AND me.left_at IS NULL", viewer).
		Where("c.kind = ?", string(domainchat.ConversationChannel)).
		Order("c.created_at ASC, c.id ASC")
	if !includeArchived {
		q = q.Where("c.archived_at IS NULL")
	}
	var rows []channelSummaryRow
	if err := q.Scan(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]domainchat.ChannelSummary, len(rows))
	for i, row := range rows {
		out[i] = domainchat.ChannelSummary{
			Channel: conversationToDomain(row.ChatConversation), MemberCount: row.MemberCount,
			Joined: row.Joined, Muted: row.Muted,
		}
	}
	return out, nil
}

// FindChannel 按 ID 查找频道（含已归档）。
func (r *ChatRepository) FindChannel(ctx context.Context, channelID domainshared.ID) (*domainchat.Conversation, error) {
	var po model.ChatConversation
	err := r.db.WithContext(ctx).
		Where("id = ? AND kind = ?", channelID.UUID(), string(domainchat.ConversationChannel)).
		Take(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainchat.ErrConversationNotFound
	}
	if err != nil {
		return nil, err
	}
	return conversationToDomain(po), nil
}

// UpdateChannel 保存频道名称、简介与归档状态。
func (r *ChatRepository) UpdateChannel(ctx context.Context, channel *domainchat.Conversation) error {
	return r.db.WithContext(ctx).Model(&model.ChatConversation{}).
		Where("id = ? AND kind = ?", channel.ID().UUID(), string(domainchat.ConversationChannel)).
		Updates(map[string]any{
			"title": channel.Title(), "description": channel.Description(),
			"archived_at": channel.ArchivedAt(), "updated_at": channel.UpdatedAt,
		}).Error
}
