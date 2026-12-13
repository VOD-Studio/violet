package chat

import (
	"context"
	"testing"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
)

func newChatVideoFile(t *testing.T, mediaID, ownerID domainshared.ID, size int64, mimeType string) *domainupload.File {
	t.Helper()
	file, err := domainupload.NewFile(
		mediaID, ownerID, domainupload.PurposeChat,
		"clip.mp4", "path/clip.mp4", "https://cdn.example.com/clip.mp4",
		size, mimeType, "hash-video",
	)
	require.NoError(t, err)
	return file
}

func TestSendVideoMessageAndCaptionEdit(t *testing.T) {
	conversationID := domainshared.NewID()
	userID := domainshared.NewID()
	mediaID := domainshared.NewID()
	svc, repo := newImageCaptionService(
		t, userID, conversationID,
		newChatVideoFile(t, mediaID, userID, 4<<20, "video/mp4"),
	)

	got, err := svc.SendMessage(context.Background(), SendMessageInput{
		UserID:         userID,
		ConversationID: conversationID,
		Type:           domainchat.MessageVideo,
		Content:        "  看看这段视频  ",
		MediaIDs:       []domainshared.ID{mediaID},
		IdempotencyKey: "video-1",
	})
	require.NoError(t, err)
	require.NotNil(t, repo.saved)
	require.Equal(t, domainchat.MessageVideo, repo.saved.Type())
	require.Equal(t, "看看这段视频", repo.saved.Content())
	require.Equal(t, "video", got.Type)
	require.Len(t, got.Media, 1)
	require.Equal(t, "video/mp4", got.Media[0].MIMEType)
}

func TestSendVideoMessageRejectsOversizeAndNonVideo(t *testing.T) {
	conversationID := domainshared.NewID()
	userID := domainshared.NewID()
	bigID := domainshared.NewID()
	imgID := domainshared.NewID()
	svc, _ := newImageCaptionService(
		t, userID, conversationID,
		newChatVideoFile(t, bigID, userID, maxChatVideoSize+1, "video/mp4"),
		newChatImageFile(t, imgID, userID),
	)

	_, err := svc.SendMessage(context.Background(), SendMessageInput{
		UserID:         userID,
		ConversationID: conversationID,
		Type:           domainchat.MessageVideo,
		MediaIDs:       []domainshared.ID{bigID},
		IdempotencyKey: "video-big",
	})
	require.Error(t, err)

	_, err = svc.SendMessage(context.Background(), SendMessageInput{
		UserID:         userID,
		ConversationID: conversationID,
		Type:           domainchat.MessageVideo,
		MediaIDs:       []domainshared.ID{imgID},
		IdempotencyKey: "video-wrong-mime",
	})
	require.Error(t, err)
}

func TestFederationMediaMIMEAndLimits(t *testing.T) {
	require.True(t, FederationImageMIME("IMAGE/PNG; charset=binary"))
	require.True(t, FederationVideoMIME("video/mp4"))
	require.True(t, FederationVideoMIME("VIDEO/WEBM"))
	require.False(t, FederationVideoMIME("video/x-msvideo"))
	require.Equal(t, MaxFederationImageSize, FederationMediaMaxBytes("image/webp"))
	require.Equal(t, MaxFederationVideoSize, FederationMediaMaxBytes("video/mp4"))
	require.Equal(t, int64(0), FederationMediaMaxBytes("application/octet-stream"))

	require.Equal(t, domainchat.MessageVideo, federatedMediaMessageType([]MediaDTO{
		{ID: "v1@peer.example", MIMEType: "video/mp4"},
	}))
	require.Equal(t, domainchat.MessageImage, federatedMediaMessageType([]MediaDTO{
		{ID: "i1@peer.example", MIMEType: "image/png"},
		{ID: "i2@peer.example", MIMEType: "image/jpeg"},
	}))

	// 确认 federatedMediaDTOs 为视频项构造正确的代理路径
	convID := domainshared.NewID()
	senderID := domainshared.NewID()
	msg, err := domainchat.NewTextMessage(convID, senderID, "[视频]", "fed-v-1", domainshared.Timestamps{}.CreatedAt, nil)
	require.NoError(t, err)
	svc := &Service{}
	svc.WithFederationMedia(func(context.Context, uuid.UUID, uuid.UUID) ([]v1.MediaItem, error) {
		return []v1.MediaItem{{MediaID: "vid1@peer.example", MimeType: "video/mp4", Size: 2048}}, nil
	})
	dtos, err := svc.federatedMediaDTOs(context.Background(), msg)
	require.NoError(t, err)
	require.Len(t, dtos, 1)
	require.Equal(t, domainchat.MessageVideo, federatedMediaMessageType(dtos))

	emojiID, ok := ParseFederationReactionEmojiMediaID("react-emoji-42@xunrua.top")
	require.True(t, ok)
	require.Equal(t, int32(42), emojiID)
	_, ok = ParseFederationReactionEmojiMediaID("react-emoji-0")
	require.False(t, ok)
	_, ok = ParseFederationReactionEmojiMediaID("react-emoji-abc")
	require.False(t, ok)
}
