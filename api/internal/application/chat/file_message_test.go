package chat

import (
	"context"
	"net/url"
	"strings"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/stretchr/testify/require"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
)

func newStoredFile(t *testing.T, owner domainshared.ID, purpose, name string, size int64) *domainupload.File {
	t.Helper()
	file, err := domainupload.NewFile(domainshared.NewID(), owner, purpose, name, "uploads/chat-file/a.pdf", "/uploads/chat-file/a.pdf", size, "application/pdf", "")
	require.NoError(t, err)
	return file
}

type strangerRepo struct{ *replyChatRepo }

func (strangerRepo) FindByIDForMember(context.Context, domainshared.ID, domainshared.ID) (*domainchat.Conversation, error) {
	return nil, domainchat.ErrConversationNotFound
}

type previewRepo struct {
	strangerRepo
	recent []*domainchat.Message
}

func (r previewRepo) ListMessages(context.Context, domainshared.ID, *domainchat.MessageCursor, int) ([]*domainchat.Message, error) {
	return r.recent, nil
}

type previewChannelRepo struct {
	domainchat.ChannelRepository
	channel *domainchat.Conversation
}

func (r previewChannelRepo) FindChannel(context.Context, domainshared.ID) (*domainchat.Conversation, error) {
	return r.channel, nil
}

func TestSendFileMessage(t *testing.T) {
	room, user := domainshared.NewID(), domainshared.NewID()
	file := newStoredFile(t, user, domainupload.PurposeChatFile, "报价单.pdf", 2048)
	public := newStoredFile(t, user, domainupload.PurposeMaterial, "素材.pdf", 2048)
	foreign := newStoredFile(t, domainshared.NewID(), domainupload.PurposeChatFile, "别人.pdf", 2048)
	big := newStoredFile(t, user, domainupload.PurposeChatFile, "大.pdf", domainupload.MaxChatFileSize+1)
	svc, repo := newImageCaptionService(t, user, room, file, public, foreign, big)
	send := func(kind domainchat.MessageType, media ...domainshared.ID) (MessageDTO, error) {
		return svc.SendMessage(t.Context(), SendMessageInput{UserID: user, ConversationID: room, Type: kind, MediaIDs: media, IdempotencyKey: "file-1"})
	}
	for _, media := range [][]domainshared.ID{nil, {public.ID()}, {foreign.ID()}, {big.ID()}, {file.ID(), file.ID()}} {
		_, err := send(domainchat.MessageFile, media...)
		require.Error(t, err)
	}
	_, err := send(domainchat.MessageImage, file.ID())
	require.Error(t, err, "聊天文件不能改作其他消息的附件")

	got, err := send(domainchat.MessageFile, file.ID())
	require.NoError(t, err)
	require.Equal(t, "file", got.Type)
	require.Len(t, got.Media, 1)
	require.Equal(t, "报价单.pdf", got.Media[0].Name)
	require.Equal(t, "/api/v1/chat/conversations/"+room.String()+"/messages/"+got.ID+"/files/"+file.ID().String(), got.Media[0].URL)
	require.Error(t, repo.saved.Edit("改一下", nil, repo.saved.CreatedAt()), "文件不可编辑")

	// 下载与消息同范围，消息删除后不能再下载。
	repo.target = repo.saved
	message := repo.saved.ID()
	found, err := svc.FileForViewer(t.Context(), user, room, message, file.ID())
	require.NoError(t, err)
	require.Equal(t, file.ID(), found.ID())
	_, err = svc.FileForViewer(t.Context(), user, room, message, public.ID())
	require.Error(t, err)
	svc.repo = strangerRepo{repo}
	_, err = svc.FileForViewer(t.Context(), domainshared.NewID(), room, message, file.ID())
	require.ErrorIs(t, err, domainchat.ErrConversationNotFound)

	// 未加入频道的人只能下载预览里还看得到的文件。
	channel := domainchat.ReconstructConversation(room, user, domainchat.ConversationChannel, "闲聊", nil, time.Now(), time.Now())
	svc.channels = previewChannelRepo{channel: channel}
	svc.repo = previewRepo{strangerRepo{repo}, []*domainchat.Message{repo.saved}}
	_, err = svc.FileForViewer(t.Context(), domainshared.NewID(), room, message, file.ID())
	require.NoError(t, err)
	svc.repo = previewRepo{strangerRepo{repo}, nil}
	_, err = svc.FileForViewer(t.Context(), domainshared.NewID(), room, message, file.ID())
	require.ErrorIs(t, err, domainchat.ErrConversationNotFound)

	links := NewFileLinks("a.example", "adapter-secret-for-tests-0123456789")
	link, err := url.Parse(links.URL(room.UUID(), message.UUID(), file.ID().UUID()))
	require.NoError(t, err)
	require.Equal(t, "a.example", link.Host)
	sig := link.Query().Get("sig")
	_, err = svc.FileForLink(t.Context(), links, room, message, file.ID(), sig)
	require.NoError(t, err)
	for _, bad := range []string{"", sig + "x", strings.ToUpper(sig)} {
		_, err = svc.FileForLink(t.Context(), links, room, message, file.ID(), bad)
		require.Error(t, err)
	}
	require.NoError(t, repo.saved.Delete(user, repo.saved.CreatedAt()))
	_, err = svc.FileForLink(t.Context(), links, room, message, file.ID(), sig)
	require.Error(t, err)
}

func TestFederatedFileDTO(t *testing.T) {
	message, err := domainchat.NewTextMessage(domainshared.NewID(), domainshared.NewID(), "占位", "k", time.Now(), nil)
	require.NoError(t, err)
	media := buildFederatedMediaDTOs(message, []v1.MediaItem{{MediaID: "f1@b.example", MimeType: FederationFileMIME, Size: 9, Alt: "../原图.png"}})
	require.Len(t, media, 1)
	require.Equal(t, "原图.png", media[0].Name)
	require.Equal(t, "image/png", media[0].MIMEType)
	require.Empty(t, media[0].Alt)
	require.Equal(t, domainchat.MessageFile, federatedMediaMessageType(media), "图片作为文件发来时仍是文件")
}
