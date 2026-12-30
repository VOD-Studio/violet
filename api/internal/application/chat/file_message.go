package chat

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"slices"

	"github.com/google/uuid"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
)

func (s *Service) chatFile(ctx context.Context, mediaID, userID domainshared.ID) (*domainupload.File, error) {
	if mediaID.IsZero() {
		return nil, domainshared.BadRequest("文件不能为空")
	}
	file, err := s.files.FindByID(ctx, mediaID)
	if err != nil {
		return nil, err
	}
	if !file.OwnerID().Equal(userID) || file.Status() != domainupload.StatusReady || file.Purpose() != domainupload.PurposeChatFile {
		return nil, domainshared.Forbidden("文件不可用于聊天")
	}
	if file.Size() > domainupload.MaxChatFileSize {
		return nil, domainshared.BadRequest("文件过大（上限 50MB）")
	}
	return file, nil
}

// FileForViewer 返回文件消息的附件，可见范围与消息本身相同：会话成员，或频道预览里能看到这条消息的登录用户。
func (s *Service) FileForViewer(ctx context.Context, viewer, room, message, media domainshared.ID) (*domainupload.File, error) {
	conversation, err := s.readableConversation(ctx, room, viewer)
	if err == nil && conversation.Removal() != nil {
		if err := s.ensureShown(ctx, conversation, message); err != nil {
			return nil, err
		}
	}
	if err != nil {
		repo, channelErr := s.channelRepo()
		if channelErr != nil {
			return nil, err
		}
		if channel, channelErr := repo.FindChannel(ctx, room); channelErr != nil || channel.IsArchived() {
			return nil, err
		}
		preview, listErr := s.repo.ListMessages(ctx, room, nil, channelPreviewLimit)
		if listErr != nil {
			return nil, listErr
		}
		if !slices.ContainsFunc(preview, func(m *domainchat.Message) bool { return m.ID().Equal(message) }) {
			return nil, err
		}
	}
	return s.messageFile(ctx, room, message, media)
}

func (s *Service) messageFile(ctx context.Context, room, messageID, media domainshared.ID) (*domainupload.File, error) {
	message, err := s.repo.FindMessage(ctx, room, messageID)
	if err != nil {
		return nil, err
	}
	if message.DeletedAt() != nil || message.Type() != domainchat.MessageFile || !slices.Contains(message.MediaIDs(), media) {
		return nil, domainshared.NotFound("文件")
	}
	file, err := s.files.FindByID(ctx, media)
	if err != nil {
		return nil, err
	}
	if file.Status() != domainupload.StatusReady || file.Purpose() != domainupload.PurposeChatFile {
		return nil, domainshared.NotFound("文件")
	}
	return file, nil
}

// FileLinks 为跨站文件消息生成带签名的下载链接，供不认识文件消息的旧版本站点显示。
// 持有链接的人无需登录即可下载，消息删除后立即失效。
type FileLinks struct {
	origin string
	key    []byte
}

// NewFileLinks 的 domain 是本站的联邦域名，签名密钥由边车共享密钥派生。
func NewFileLinks(domain, secret string) *FileLinks {
	key := hmac.New(sha256.New, []byte(secret))
	_, _ = key.Write([]byte("violet-chat-file-link-v1|" + domain))
	return &FileLinks{origin: "https://" + domain, key: key.Sum(nil)}
}

// URL 返回某条消息附件的下载链接。
func (l *FileLinks) URL(room, message, file uuid.UUID) string {
	path := room.String() + "/" + message.String() + "/" + file.String()
	return l.origin + "/api/v1/chat/federation/files/" + path + "?sig=" + l.sign(path)
}

func (l *FileLinks) sign(path string) string {
	mac := hmac.New(sha256.New, l.key)
	_, _ = mac.Write([]byte(path))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// FileForLink 校验签名并返回附件。
func (s *Service) FileForLink(ctx context.Context, links *FileLinks, room, message, media domainshared.ID, sig string) (*domainupload.File, error) {
	path := room.String() + "/" + message.String() + "/" + media.String()
	if !hmac.Equal([]byte(sig), []byte(links.sign(path))) {
		return nil, domainshared.NotFound("文件")
	}
	return s.messageFile(ctx, room, message, media)
}
