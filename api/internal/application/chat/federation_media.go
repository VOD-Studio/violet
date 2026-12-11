package chat

import (
	"context"
	"net/url"
	"strings"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"

	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

// FederationMediaFile is a local image referenced by a live federated message.
type FederationMediaFile struct {
	Path           string
	MIMEType       string
	UploadRelative bool `gorm:"-"`
}

func (s *Service) WithFederationMedia(lookup func(context.Context, uuid.UUID, uuid.UUID) ([]v1.MediaItem, error)) {
	s.federationMedia = lookup
}

// FederationMediaForMember authorizes an image on the same terms as the chat message it belongs to.
func (s *Service) FederationMediaForMember(ctx context.Context, viewer, room, message shared.ID, mediaID string) (v1.MediaItem, error) {
	if _, err := s.repo.FindByIDForMember(ctx, room, viewer); err != nil {
		return v1.MediaItem{}, err
	}
	if s.federationMedia != nil {
		items, err := s.federationMedia(ctx, room.UUID(), message.UUID())
		if err != nil {
			return v1.MediaItem{}, err
		}
		for _, item := range items {
			if item.MediaID == mediaID {
				return item, nil
			}
		}
	}
	return v1.MediaItem{}, shared.NotFound("联邦图片")
}

func (s *Service) federatedMediaDTOs(ctx context.Context, message *domainchat.Message) ([]MediaDTO, error) {
	items, err := s.federationMedia(ctx, message.ConversationID().UUID(), message.ID().UUID())
	if err != nil {
		return nil, err
	}
	base := "/api/v1/chat/conversations/" + message.ConversationID().String() + "/messages/" + message.ID().String() + "/federated-media/"
	media := make([]MediaDTO, 0, len(items))
	for _, item := range items {
		image := MediaDTO{ID: item.MediaID, URL: base + url.PathEscape(item.MediaID), MIMEType: item.MimeType, Size: item.Size, Alt: item.Alt}
		if _, size, ok := FederationEmojiMediaID(item.MediaID); ok {
			image.EmojiSize = size
		}
		if item.Width > 0 && item.Height > 0 && item.Width <= 32768 && item.Height <= 32768 {
			width, height := int(item.Width), int(item.Height)
			image.Width, image.Height = &width, &height
		}
		media = append(media, image)
	}
	return media, nil
}

// FederationEmojiMediaID identifies a chat emoji asset, optionally qualified with its origin domain.
func FederationEmojiMediaID(address string) (string, string, bool) {
	id, _, _ := strings.Cut(address, "@")
	for _, prefix := range []string{"emoji-", "sticker-"} {
		raw, ok := strings.CutPrefix(id, prefix)
		if !ok {
			continue
		}
		parsed, err := uuid.Parse(raw)
		if err == nil && parsed.String() == raw {
			return id, strings.TrimSuffix(prefix, "-"), true
		}
	}
	return "", "", false
}

// FederationImageMIME mirrors the supported raster formats in the v0.1.0 media proxy.
func FederationImageMIME(value string) bool {
	switch value {
	case "image/jpeg", "image/png", "image/gif", "image/webp", "image/avif":
		return true
	default:
		return false
	}
}
