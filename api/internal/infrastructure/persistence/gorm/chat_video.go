package gorm

import (
	"context"

	"github.com/google/uuid"
	"gorm.io/gorm"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func saveVideoRenditions(tx *gorm.DB, message *domainchat.Message) error {
	renditions := message.VideoRenditions()
	if len(renditions) == 0 {
		return nil
	}
	rows := make([]model.ChatMessageVideo, 0, len(renditions))
	for _, rendition := range renditions {
		row := model.ChatMessageVideo{MessageID: message.ID().UUID(), Quality: string(rendition.Quality)}
		if rendition.MediaID != nil {
			id := rendition.MediaID.UUID()
			row.MediaID = &id
		}
		rows = append(rows, row)
	}
	return tx.Create(&rows).Error
}

// ListVideoRenditions 批量读取视频消息的各档清晰度，没有分档的消息不在结果里。
func (r *ChatRepository) ListVideoRenditions(ctx context.Context, messageIDs []domainshared.ID) (map[domainshared.ID][]domainchat.VideoRendition, error) {
	ids := make([]uuid.UUID, 0, len(messageIDs))
	for _, id := range messageIDs {
		ids = append(ids, id.UUID())
	}
	var rows []model.ChatMessageVideo
	if err := r.db.WithContext(ctx).Where("message_id IN ?", ids).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make(map[domainshared.ID][]domainchat.VideoRendition)
	for _, row := range rows {
		rendition := domainchat.VideoRendition{Quality: domainchat.VideoQuality(row.Quality)}
		if row.MediaID != nil {
			id := domainshared.IDFromUUID(*row.MediaID)
			rendition.MediaID = &id
		}
		key := domainshared.IDFromUUID(row.MessageID)
		out[key] = append(out[key], rendition)
	}
	return out, nil
}

// AttachVideoRendition 补上还没传完的一档；消息已删除或这一档不再等待时返回未找到。
func (r *ChatRepository) AttachVideoRendition(ctx context.Context, messageID domainshared.ID, rendition domainchat.VideoRendition) error {
	result := r.db.WithContext(ctx).Model(&model.ChatMessageVideo{}).
		Where("message_id = ? AND quality = ? AND media_id IS NULL", messageID.UUID(), string(rendition.Quality)).
		Where("EXISTS (SELECT 1 FROM chat_messages m WHERE m.id = message_id AND m.deleted_at IS NULL)").
		Update("media_id", rendition.MediaID.UUID())
	if result.Error == nil && result.RowsAffected == 0 {
		return domainchat.ErrMessageNotFound
	}
	return result.Error
}

// DropPendingVideoRendition 去掉还没传完的一档，已经传好的不动。
func (r *ChatRepository) DropPendingVideoRendition(ctx context.Context, messageID domainshared.ID, quality domainchat.VideoQuality) error {
	return r.db.WithContext(ctx).
		Delete(&model.ChatMessageVideo{}, "message_id = ? AND quality = ? AND media_id IS NULL", messageID.UUID(), string(quality)).Error
}
