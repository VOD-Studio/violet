package gorm

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strings"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"gorm.io/gorm"

	appchat "violet-api/internal/application/chat"
)

const maxFederationMediaItems = 12
const maxFederationImageSize = 10 << 20

func (r *ChatFederationRepository) LocalMedia(ctx context.Context, id string) (appchat.FederationMediaFile, error) {
	var file appchat.FederationMediaFile
	if emojiID, _, ok := appchat.FederationEmojiMediaID(id); ok && emojiID == id {
		err := r.db.WithContext(ctx).Table("chat_federation_emoji_media e").Select("e.path, e.mime_type").
			Joins("JOIN chat_messages m ON m.id = e.message_id AND m.deleted_at IS NULL").
			Joins("JOIN chat_federation_messages f ON f.message_id = m.id").
			Joins("LEFT JOIN custom_emojis custom ON custom.id = e.custom_emoji_id").
			Where("custom.deleted_at IS NULL").
			Where("e.media_id = ?", id).Take(&file).Error
		file.UploadRelative = true
		return file, federationError(err)
	}
	fileID, err := federationID(id)
	if err != nil {
		return file, err
	}
	err = r.db.WithContext(ctx).Table("files file").Select("file.path, file.mime_type").
		Where("file.id = ? AND file.status = 'ready' AND file.deleted_at IS NULL", fileID).
		Where(`(EXISTS (SELECT 1 FROM chat_message_media attachment
			JOIN chat_messages message ON message.id = attachment.message_id
			JOIN chat_federation_messages f ON f.message_id = message.id
			JOIN users sender ON sender.id = message.sender_id
			WHERE attachment.media_id = file.id AND message.deleted_at IS NULL
			AND sender.federation_id IS NULL AND f.event_type = ?)
		OR EXISTS (SELECT 1 FROM chat_federation_messages f
			JOIN chat_messages message ON message.id = f.message_id AND message.deleted_at IS NULL
			JOIN users sender ON sender.id = message.sender_id AND sender.federation_id IS NULL
			JOIN custom_emojis sticker ON sticker.id::text = f.content->>'sticker_id' AND sticker.deleted_at IS NULL
			WHERE f.event_type = ? AND split_part(f.content->>'media_id', '@', 1) = file.id::text))`, v1.EventMessageMedia, v1.EventExtSticker).
		Take(&file).Error
	return file, federationError(err)
}

func (r *ChatFederationRepository) RemoteMedia(ctx context.Context, room, message uuid.UUID) ([]v1.MediaItem, error) {
	var row struct {
		Content   json.RawMessage
		EventType string
	}
	err := r.db.WithContext(ctx).Table("chat_federation_messages f").Select("f.content, f.event_type").
		Joins("JOIN chat_messages m ON m.id = f.message_id AND m.deleted_at IS NULL").
		Joins("JOIN users u ON u.id = m.sender_id AND u.federation_id IS NOT NULL").
		Where("f.room_id = ? AND f.message_id = ? AND (f.event_type IN ? OR jsonb_typeof(f.content->'items') = 'array')",
			room, message, []string{v1.EventMessageMedia, v1.EventExtSticker}).Take(&row).Error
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
	if row.EventType == v1.EventExtSticker && len(content.Items) == 0 {
		if item, ok := federationStickerItem(row.Content); ok {
			return []v1.MediaItem{item}, nil
		}
	}
	items := make([]v1.MediaItem, 0, min(len(content.Items), maxFederationMediaItems))
	for _, item := range content.Items[:min(len(content.Items), maxFederationMediaItems)] {
		if validFederatedImage(item) && item.Size > 0 && item.Size <= maxFederationImageSize {
			items = append(items, item)
		}
	}
	return items, nil
}

func validFederatedImage(item v1.MediaItem) bool {
	return userAddress.MatchString(item.MediaID) && appchat.FederationImageMIME(item.MimeType)
}

func hasValidFederatedMedia(items []v1.MediaItem) bool {
	for _, item := range items[:min(len(items), maxFederationMediaItems)] {
		if validFederatedImage(item) && item.Size > 0 && item.Size <= maxFederationImageSize {
			return true
		}
	}
	return false
}

func federationStickerItem(content json.RawMessage) (v1.MediaItem, bool) {
	var sticker v1.StickerContent
	if json.Unmarshal(content, &sticker) != nil {
		return v1.MediaItem{}, false
	}
	item := v1.MediaItem{MediaID: sticker.MediaID, MimeType: sticker.MimeType, Width: sticker.Width, Height: sticker.Height, Alt: sticker.Alt}
	return item, validFederatedImage(item)
}

var federationEmojiMarker = regexp.MustCompile(`:violet\.((?:emoji|sticker)-[0-9a-f-]{36}):`)

// Restore inline placement only for emoji IDs declared in the media payload.
func renderFederationEmojiTokens(body string, items []v1.MediaItem) string {
	if len(items) == 0 || !strings.Contains(body, ":violet.") {
		return body
	}
	ids := make(map[string]string, len(items))
	for _, item := range items[:min(len(items), maxFederationMediaItems)] {
		if id, _, ok := appchat.FederationEmojiMediaID(item.MediaID); ok && validFederatedImage(item) &&
			item.Size > 0 && item.Size <= maxFederationImageSize {
			ids[id] = item.MediaID
		}
	}
	return federationEmojiMarker.ReplaceAllStringFunc(body, func(marker string) string {
		id := strings.TrimSuffix(strings.TrimPrefix(marker, ":violet."), ":")
		if address := ids[id]; address != "" {
			return "![img:" + address + "]"
		}
		return marker
	})
}
