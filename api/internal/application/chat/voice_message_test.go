package chat

import (
	"testing"

	"github.com/stretchr/testify/require"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

func TestSendVoiceMessage(t *testing.T) {
	room, user := domainshared.NewID(), domainshared.NewID()
	voice, big, picture := domainshared.NewID(), domainshared.NewID(), domainshared.NewID()
	svc, repo := newImageCaptionService(t, user, room,
		newChatVideoFile(t, voice, user, 2<<20, "audio/mpeg"),
		newChatVideoFile(t, big, user, MaxFederationAudioSize+1, "audio/mpeg"),
		newChatImageFile(t, picture, user),
	)
	send := func(key string, media ...domainshared.ID) (MessageDTO, error) {
		return svc.SendMessage(t.Context(), SendMessageInput{
			UserID: user, ConversationID: room, Type: domainchat.MessageVoice, Content: " 晚安 ", MediaIDs: media, IdempotencyKey: key,
		})
	}
	for _, media := range [][]domainshared.ID{nil, {big}, {picture}, {voice, picture}} {
		_, err := send("voice-bad", media...)
		require.Error(t, err)
	}
	got, err := send("voice-1", voice)
	require.NoError(t, err)
	require.Equal(t, "voice", got.Type)
	require.Equal(t, "晚安", got.Content)
	require.Len(t, got.Media, 1)
	require.Error(t, repo.saved.Edit("改一下", nil, repo.saved.CreatedAt()), "语音不可编辑")
}
