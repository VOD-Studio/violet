package gorm

import (
	"context"
	"encoding/json"
	"errors"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"gorm.io/gorm"

	appchat "violet-api/internal/application/chat"
)

func (r *ChatFederationRepository) LocalMedia(ctx context.Context, id uuid.UUID) (appchat.FederationMediaFile, error) {
	var file appchat.FederationMediaFile
	err := r.db.WithContext(ctx).Table("files file").Select("file.path, file.mime_type").
		Where("file.id = ? AND file.status = 'ready' AND file.deleted_at IS NULL", id).
		Where(`EXISTS (SELECT 1 FROM chat_message_media attachment
			JOIN chat_messages message ON message.id = attachment.message_id
			JOIN chat_federation_messages f ON f.message_id = message.id
			JOIN users sender ON sender.id = message.sender_id
			WHERE attachment.media_id = file.id AND message.deleted_at IS NULL
			AND sender.federation_id IS NULL AND f.event_type = ?)`, v1.EventMessageMedia).
		Take(&file).Error
	return file, federationError(err)
}

func (r *ChatFederationRepository) RemoteMedia(ctx context.Context, room, message uuid.UUID) ([]v1.MediaItem, error) {
	var row struct{ Content json.RawMessage }
	err := r.db.WithContext(ctx).Table("chat_federation_messages f").Select("f.content").
		Joins("JOIN chat_messages m ON m.id = f.message_id AND m.deleted_at IS NULL").
		Joins("JOIN users u ON u.id = m.sender_id AND u.federation_id IS NOT NULL").
		Where("f.room_id = ? AND f.message_id = ? AND f.event_type = ?", room, message, v1.EventMessageMedia).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var content v1.MediaMessageContent
	if json.Unmarshal(row.Content, &content) != nil {
		return nil, nil
	}
	items := make([]v1.MediaItem, 0, min(len(content.Items), 12))
	for _, item := range content.Items[:min(len(content.Items), 12)] {
		if userAddress.MatchString(item.MediaID) && item.Size > 0 && appchat.FederationImageMIME(item.MimeType) {
			items = append(items, item)
		}
	}
	return items, nil
}
