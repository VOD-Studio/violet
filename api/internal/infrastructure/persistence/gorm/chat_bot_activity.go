package gorm

import (
	"context"
	"slices"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

var _ domainchat.BotActivityRepository = (*ChatRepository)(nil)

func rawUUIDs(ids []domainshared.ID) []uuid.UUID {
	out := make([]uuid.UUID, len(ids))
	for i, id := range ids {
		out[i] = id.UUID()
	}
	return out
}

// ReplaceBotQueue 见 BotActivityRepository。
func (r *ChatRepository) ReplaceBotQueue(ctx context.Context, conversationID domainshared.ID, messageIDs []domainshared.ID, now time.Time) ([]domainshared.ID, error) {
	var changed []domainshared.ID
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var before, after []uuid.UUID
		if err := tx.Model(&model.ChatBotQueue{}).Where("conversation_id = ?", conversationID.UUID()).Pluck("message_id", &before).Error; err != nil {
			return err
		}
		if len(messageIDs) > 0 {
			if err := tx.Model(&model.ChatMessage{}).
				Where("conversation_id = ? AND id IN ? AND deleted_at IS NULL", conversationID.UUID(), rawUUIDs(messageIDs)).
				Pluck("id", &after).Error; err != nil {
				return err
			}
		}
		if err := tx.Where("conversation_id = ?", conversationID.UUID()).Delete(&model.ChatBotQueue{}).Error; err != nil {
			return err
		}
		for _, id := range after {
			if !slices.Contains(before, id) {
				changed = append(changed, domainshared.IDFromUUID(id))
			}
		}
		for _, id := range before {
			if !slices.Contains(after, id) {
				changed = append(changed, domainshared.IDFromUUID(id))
			}
		}
		if len(after) == 0 {
			return nil
		}
		rows := make([]model.ChatBotQueue, len(after))
		for i, id := range after {
			rows[i] = model.ChatBotQueue{MessageID: id, ConversationID: conversationID.UUID(), UpdatedAt: now}
		}
		return tx.Create(&rows).Error
	})
	return changed, err
}

// QueuedForBot 见 BotActivityRepository。
func (r *ChatRepository) QueuedForBot(ctx context.Context, messageIDs []domainshared.ID, since time.Time) (map[domainshared.ID]bool, error) {
	var rows []uuid.UUID
	if err := r.db.WithContext(ctx).Model(&model.ChatBotQueue{}).
		Where("message_id IN ? AND updated_at > ?", rawUUIDs(messageIDs), since).Pluck("message_id", &rows).Error; err != nil {
		return nil, err
	}
	out := make(map[domainshared.ID]bool, len(rows))
	for _, id := range rows {
		out[domainshared.IDFromUUID(id)] = true
	}
	return out, nil
}

// ListActiveBotReplies 见 BotActivityRepository。
func (r *ChatRepository) ListActiveBotReplies(ctx context.Context, conversationIDs []domainshared.ID, since time.Time) ([]*domainchat.Message, error) {
	var rows []model.ChatMessage
	if err := r.db.WithContext(ctx).
		Where("conversation_id IN ? AND bot_status IN ('pending', 'thinking', 'streaming') AND deleted_at IS NULL AND bot_updated_at > ?", rawUUIDs(conversationIDs), since).
		Order("created_at ASC, id ASC").Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]*domainchat.Message, len(rows))
	for i, row := range rows {
		out[i] = messageToDomain(row, nil)
	}
	return out, nil
}
