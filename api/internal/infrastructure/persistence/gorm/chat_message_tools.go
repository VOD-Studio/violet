package gorm

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// SearchMessages 在一个会话的全部历史里找消息。
func (r *ChatRepository) SearchMessages(ctx context.Context, query domainchat.MessageQuery) ([]*domainchat.Message, error) {
	var rows []model.ChatMessage
	q := r.db.WithContext(ctx).
		Where("conversation_id = ? AND deleted_at IS NULL AND message_type <> ?", query.ConversationID.UUID(), string(domainchat.MessageSystem)).
		Order("created_at DESC, id DESC").Limit(query.Limit)
	switch query.Kind {
	case domainchat.MessageKindMedia:
		q = q.Where("message_type IN ? AND NOT sticker", []string{string(domainchat.MessageImage), string(domainchat.MessageVideo)})
	case domainchat.MessageKindFile:
		q = q.Where("message_type = ? OR (message_type <> ? AND (content LIKE '%http://%' OR content LIKE '%https://%'))",
			string(domainchat.MessageFile), string(domainchat.MessageMusicShare))
	}
	if query.Text != "" {
		pattern := "%" + likeEscaper.Replace(query.Text) + "%"
		q = q.Where(`content ILIKE ? OR (message_type = ? AND EXISTS (
			SELECT 1 FROM chat_message_media mm JOIN files f ON f.id = mm.media_id
			WHERE mm.message_id = chat_messages.id AND f.original_name ILIKE ?))`, pattern, string(domainchat.MessageFile), pattern)
	}
	if cursor := query.Cursor; cursor != nil {
		q = q.Where("(created_at, id) < (?, ?)", cursor.CreatedAt, cursor.ID.UUID())
	}
	if err := q.Find(&rows).Error; err != nil {
		return nil, err
	}
	return r.messagesToDomain(ctx, rows)
}

// FindSaved 查找用户的收藏会话。
func (r *ChatRepository) FindSaved(ctx context.Context, userID domainshared.ID) (*domainchat.Conversation, error) {
	var row model.ChatConversation
	err := r.db.WithContext(ctx).Where("owner_id = ? AND kind = ?", userID.UUID(), string(domainchat.ConversationSaved)).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainchat.ErrConversationNotFound
	}
	if err != nil {
		return nil, err
	}
	return conversationToDomain(row), nil
}

// SetMemberPinned 置顶会话或取消。
func (r *ChatRepository) SetMemberPinned(ctx context.Context, conversationID, userID domainshared.ID, at *time.Time) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if at != nil {
			// 同一个人的置顶依次进行，后一个才数得到前一个新增的。
			if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 214))", userID.String()).Error; err != nil {
				return err
			}
			var others int64
			if err := tx.Model(&model.ChatConversationMember{}).
				Where("user_id = ? AND left_at IS NULL AND pinned_at IS NOT NULL AND conversation_id <> ?", userID.UUID(), conversationID.UUID()).
				Count(&others).Error; err != nil {
				return err
			}
			if others >= domainchat.MaxPinnedConversations {
				return domainshared.Conflict("最多置顶 10 个会话，先取消一个再试")
			}
		}
		result := tx.Model(&model.ChatConversationMember{}).
			Where("conversation_id = ? AND user_id = ? AND left_at IS NULL", conversationID.UUID(), userID.UUID()).
			Update("pinned_at", at)
		if result.Error == nil && result.RowsAffected == 0 {
			return domainchat.ErrMemberNotFound
		}
		return result.Error
	})
}

// PinMessage 置顶一条消息。
func (r *ChatRepository) PinMessage(ctx context.Context, message *domainchat.Message, userID domainshared.ID, now time.Time) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		conversationID, pinnedBy := message.ConversationID().UUID(), userID.UUID()
		// 同一会话的置顶依次进行，上限才数得准。
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").Take(&model.ChatConversation{}, "id = ?", conversationID).Error; err != nil {
			return err
		}
		var count int64
		if err := tx.Model(&model.ChatMessagePin{}).Where("conversation_id = ? AND message_id <> ?", conversationID, message.ID().UUID()).Count(&count).Error; err != nil {
			return err
		}
		if count >= domainchat.MaxPinnedMessages {
			return domainshared.Conflict("最多置顶 50 条，先取消几条再试")
		}
		return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&model.ChatMessagePin{
			MessageID: message.ID().UUID(), ConversationID: conversationID, PinnedBy: &pinnedBy, PinnedAt: now,
		}).Error
	})
}

// UnpinMessages 取消置顶。
func (r *ChatRepository) UnpinMessages(ctx context.Context, conversationID domainshared.ID, messageIDs []domainshared.ID) error {
	q := r.db.WithContext(ctx).Where("conversation_id = ?", conversationID.UUID())
	if len(messageIDs) > 0 {
		ids := make([]uuid.UUID, 0, len(messageIDs))
		for _, id := range messageIDs {
			ids = append(ids, id.UUID())
		}
		q = q.Where("message_id IN ?", ids)
	}
	return q.Delete(&model.ChatMessagePin{}).Error
}

// ListPins 按消息时间正序列出会话的置顶。
func (r *ChatRepository) ListPins(ctx context.Context, conversationID domainshared.ID) ([]domainchat.MessagePin, error) {
	var pins []model.ChatMessagePin
	if err := r.db.WithContext(ctx).Where("conversation_id = ?", conversationID.UUID()).Find(&pins).Error; err != nil || len(pins) == 0 {
		return nil, err
	}
	byID := make(map[uuid.UUID]model.ChatMessagePin, len(pins))
	ids := make([]uuid.UUID, 0, len(pins))
	for _, pin := range pins {
		byID[pin.MessageID] = pin
		ids = append(ids, pin.MessageID)
	}
	var rows []model.ChatMessage
	if err := r.db.WithContext(ctx).Where("id IN ? AND deleted_at IS NULL", ids).Order("created_at, id").Find(&rows).Error; err != nil {
		return nil, err
	}
	messages, err := r.messagesToDomain(ctx, rows)
	if err != nil {
		return nil, err
	}
	out := make([]domainchat.MessagePin, 0, len(messages))
	for _, message := range messages {
		pin := byID[message.ID().UUID()]
		item := domainchat.MessagePin{Message: message, PinnedAt: pin.PinnedAt}
		if pin.PinnedBy != nil {
			id := domainshared.IDFromUUID(*pin.PinnedBy)
			item.PinnedBy = &id
		}
		out = append(out, item)
	}
	return out, nil
}
