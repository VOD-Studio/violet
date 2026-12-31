package chat

import (
	"context"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
)

// VideoQualityDTO 视频的一档清晰度。
type VideoQualityDTO struct {
	Quality string `json:"quality"`
	// URL 还没传完时省略。
	URL string `json:"url,omitempty"`
	// Size 文件字节数，还没传完时省略。
	Size int64 `json:"size,omitempty"`
}

// VideoQualityInput 指明一条视频消息的一档清晰度。
type VideoQualityInput struct {
	UserID         domainshared.ID
	ConversationID domainshared.ID
	MessageID      domainshared.ID
	Quality        domainchat.VideoQuality
}

// AttachVideoQuality 给自己发的视频补上登记过的一档，重复提交同一个文件不变。
func (s *Service) AttachVideoQuality(ctx context.Context, in VideoQualityInput, mediaID domainshared.ID) error {
	message, rendition, err := s.ownVideoQuality(ctx, in)
	if err != nil {
		return err
	}
	if rendition.MediaID != nil {
		if rendition.MediaID.Equal(mediaID) {
			return nil
		}
		return domainshared.Conflict("这一档已经传好了")
	}
	if _, err := s.chatVideo(ctx, mediaID, in.UserID); err != nil {
		return err
	}
	rendition.MediaID = &mediaID
	if err := s.referenceVideoQuality(ctx, message, rendition); err != nil {
		return err
	}
	if err := s.repo.AttachVideoRendition(ctx, message.ID(), rendition); err != nil {
		// 上传途中消息可能刚被撤回，也可能被同时提交的另一份抢先，引用要跟回实际留下的文件。
		rendition.MediaID = nil
		if _, kept, readErr := s.ownVideoQuality(ctx, in); readErr == nil {
			rendition = kept
		}
		_ = s.referenceVideoQuality(ctx, message, rendition)
		if rendition.MediaID != nil && rendition.MediaID.Equal(mediaID) {
			return nil
		}
		return err
	}
	return s.notifyMessageUpdated(ctx, in.ConversationID, in.MessageID)
}

// DropVideoQuality 放弃还没传的一档，看的人不再等它；已经传好的不能去掉。
func (s *Service) DropVideoQuality(ctx context.Context, in VideoQualityInput) error {
	message, rendition, err := s.ownVideoQuality(ctx, in)
	if err != nil {
		return err
	}
	if rendition.MediaID != nil {
		return domainshared.Conflict("这一档已经传好了")
	}
	if err := s.repo.DropPendingVideoRendition(ctx, message.ID(), in.Quality); err != nil {
		return err
	}
	return s.notifyMessageUpdated(ctx, in.ConversationID, in.MessageID)
}

func (s *Service) ownVideoQuality(ctx context.Context, in VideoQualityInput) (*domainchat.Message, domainchat.VideoRendition, error) {
	none := domainchat.VideoRendition{}
	if _, err := s.repo.FindByIDForMember(ctx, in.ConversationID, in.UserID); err != nil {
		return nil, none, err
	}
	message, err := s.repo.FindMessage(ctx, in.ConversationID, in.MessageID)
	if err != nil {
		return nil, none, err
	}
	if message.DeletedAt() != nil {
		return nil, none, domainchat.ErrMessageNotFound
	}
	if !message.SenderID().Equal(in.UserID) {
		return nil, none, domainshared.Forbidden("只能补自己发的视频")
	}
	stored, err := s.repo.ListVideoRenditions(ctx, []domainshared.ID{message.ID()})
	if err != nil {
		return nil, none, err
	}
	for _, rendition := range stored[message.ID()] {
		if rendition.Quality == in.Quality {
			return message, rendition, nil
		}
	}
	return nil, none, domainshared.NotFound("清晰度")
}

// referenceVideoQuality 让一档的文件跟着消息保留；没有文件时取消引用。
func (s *Service) referenceVideoQuality(ctx context.Context, message *domainchat.Message, rendition domainchat.VideoRendition) error {
	if s.mediaRefs == nil {
		return nil
	}
	var target domainupload.ReferenceTarget
	if rendition.MediaID != nil {
		target.FileIDs = []domainshared.ID{*rendition.MediaID}
	}
	return s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerChatMessage,
		OwnerID:    message.ID().String(),
		Field:      domainupload.RefFieldChatVideo + string(rendition.Quality),
		Protection: domainupload.RefProtectionActive,
		OwnerTitle: "聊天消息 " + message.ID().String()[:8],
		OwnerHref:  "/chat",
	}, target, "视频清晰度没有补上")
}

// loadVideoRenditions 批量读取视频消息的各档清晰度。
func (s *Service) loadVideoRenditions(ctx context.Context, messages []*domainchat.Message) (map[domainshared.ID][]domainchat.VideoRendition, error) {
	var ids []domainshared.ID
	for _, message := range messages {
		if message != nil && message.DeletedAt() == nil && message.Type() == domainchat.MessageVideo {
			ids = append(ids, message.ID())
		}
	}
	if len(ids) == 0 {
		return nil, nil
	}
	return s.repo.ListVideoRenditions(ctx, ids)
}

func (s *Service) videoQualityDTOs(ctx context.Context, cache *messageHydrationCache, message *domainchat.Message) ([]VideoQualityDTO, error) {
	if message.Type() != domainchat.MessageVideo {
		return nil, nil
	}
	visible := message.VisibleVideoRenditions(cache.videos[message.ID()], s.now())
	out := make([]VideoQualityDTO, 0, len(visible))
	for _, rendition := range visible {
		item := VideoQualityDTO{Quality: string(rendition.Quality)}
		if rendition.MediaID != nil {
			media, err := s.mediaDTOFromCache(ctx, cache, message, *rendition.MediaID)
			if err != nil {
				return nil, err
			}
			item.URL, item.Size = media.URL, media.Size
		}
		out = append(out, item)
	}
	return out, nil
}
