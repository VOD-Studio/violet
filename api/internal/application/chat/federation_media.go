package chat

import (
	"cmp"
	"context"
	"crypto/md5"
	"encoding/hex"
	"mime"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"

	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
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

func (s *Service) WithFederationReactionMedia(lookup func(context.Context, uuid.UUID, uuid.UUID, string) (v1.MediaItem, bool, error)) {
	s.federationReactionMedia = lookup
}

// FederationMediaForMember authorizes a message attachment or reaction media on the same terms as the chat message it belongs to.
func (s *Service) FederationMediaForMember(ctx context.Context, viewer, room, message shared.ID, mediaID string) (v1.MediaItem, error) {
	conversation, err := s.readableConversation(ctx, room, viewer)
	if err != nil {
		return v1.MediaItem{}, err
	}
	if conversation.Removal() != nil {
		if err := s.ensureShown(ctx, conversation, message); err != nil {
			return v1.MediaItem{}, err
		}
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
	if item, ok, err := s.federationCardMedia(ctx, room, message, mediaID); err != nil || ok {
		return item, err
	}
	if s.federationReactionMedia != nil {
		item, ok, err := s.federationReactionMedia(ctx, room.UUID(), message.UUID(), mediaID)
		if err != nil {
			return v1.MediaItem{}, err
		}
		if ok {
			return item, nil
		}
	}
	return v1.MediaItem{}, shared.NotFound("联邦媒体")
}

func (s *Service) federatedMediaDTOsFromCache(ctx context.Context, cache *messageHydrationCache, message *domainchat.Message) ([]MediaDTO, error) {
	if cache != nil && cache.hasFedBatch {
		return buildFederatedMediaDTOs(message, cache.federatedMedia[message.ID().UUID()]), nil
	}
	return s.federatedMediaDTOs(ctx, message)
}

func (s *Service) federatedMediaDTOs(ctx context.Context, message *domainchat.Message) ([]MediaDTO, error) {
	items, err := s.federationMedia(ctx, message.ConversationID().UUID(), message.ID().UUID())
	if err != nil {
		return nil, err
	}
	return buildFederatedMediaDTOs(message, items), nil
}

func buildFederatedMediaDTOs(message *domainchat.Message, items []v1.MediaItem) []MediaDTO {
	if len(items) == 0 {
		return nil
	}
	base := "/api/v1/chat/conversations/" + message.ConversationID().String() + "/messages/" + message.ID().String() + "/federated-media/"
	media := make([]MediaDTO, 0, len(items))
	for _, item := range items {
		image := MediaDTO{ID: item.MediaID, URL: base + url.PathEscape(item.MediaID), MIMEType: item.MimeType, Size: item.Size, Alt: item.Alt}
		if IsFederationFileItem(item) {
			image.Name, image.Alt = FederationFileName(item), ""
			image.MIMEType, _ = domainupload.ChatFileMIME(image.Name)
		}
		if _, size, ok := FederationEmojiMediaID(item.MediaID); ok {
			image.EmojiSize = size
		}
		if item.Width > 0 && item.Height > 0 && item.Width <= 32768 && item.Height <= 32768 {
			width, height := int(item.Width), int(item.Height)
			image.Width, image.Height = &width, &height
		}
		media = append(media, image)
	}
	return media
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

// FederatedAvatarProxyPrefix 是浏览器读取跨站影子用户头像的同源代理前缀。
const FederatedAvatarProxyPrefix = "/api/v1/chat/federation/avatars/"

var federationAddressPattern = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}@[a-z0-9][a-z0-9.-]{0,252}$`)

// FederatedAvatarProxyURL 构造影子用户头像的浏览器同源代理路径。
func FederatedAvatarProxyURL(mediaID string) string {
	return FederatedAvatarProxyPrefix + url.PathEscape(mediaID)
}

// ExtractFederationProxyMediaID 从边车私有代理 URL（/local/v1/media/<mediaID>?...）或同源代理路径中提取合法媒体联邦地址。
func ExtractFederationProxyMediaID(rawURL string) (string, bool) {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.User != nil {
		return "", false
	}
	var rawID string
	switch {
	case strings.HasPrefix(u.Path, "/local/v1/media/") && (u.Scheme == "https" || u.Scheme == "http" || (u.Scheme == "" && u.Host == "")):
		rawID = strings.TrimPrefix(u.Path, "/local/v1/media/")
	case strings.HasPrefix(u.Path, FederatedAvatarProxyPrefix) && u.Scheme == "" && u.Host == "":
		rawID = strings.TrimPrefix(u.Path, FederatedAvatarProxyPrefix)
	default:
		return "", false
	}
	mediaID, err := url.PathUnescape(rawID)
	if err != nil || strings.Contains(mediaID, "/") || !federationAddressPattern.MatchString(mediaID) {
		return "", false
	}
	return mediaID, true
}

// SanitizeFederatedAvatarURL 将影子用户的边车私有头像引用转换为浏览器可访问的同源代理路径；非法值返回空串。
func SanitizeFederatedAvatarURL(rawURL string) string {
	if mediaID, ok := ExtractFederationProxyMediaID(rawURL); ok {
		return FederatedAvatarProxyURL(mediaID)
	}
	return ""
}

// FormatFederationAvatarMediaID 为本站托管头像生成稳定的跨站媒体 ID（含 URL 摘要用于缓存失效，总长 52 <= 64）。
// 摘要算法与数据库触发器 chat_federation_local_profile 中的 left(md5(avatar_url), 8) 保持一致。
func FormatFederationAvatarMediaID(userID uuid.UUID, avatarURL string) string {
	sum := md5.Sum([]byte(avatarURL))
	return "avatar-" + userID.String() + "-" + hex.EncodeToString(sum[:4])
}

// ParseFederationAvatarMediaID 解析 avatar-<uuid> 或 avatar-<uuid>-<8hex> 形式的头像媒体 ID（可带 @domain）。
func ParseFederationAvatarMediaID(address string) (uuid.UUID, bool) {
	id, _, _ := strings.Cut(address, "@")
	rest, ok := strings.CutPrefix(id, "avatar-")
	if !ok {
		return uuid.Nil, false
	}
	if len(rest) == 36 {
		parsed, err := uuid.Parse(rest)
		return parsed, err == nil && parsed != uuid.Nil && parsed.String() == rest
	}
	if len(rest) != 45 || rest[36] != '-' {
		return uuid.Nil, false
	}
	parsed, err := uuid.Parse(rest[:36])
	if err != nil || parsed == uuid.Nil || parsed.String() != rest[:36] {
		return uuid.Nil, false
	}
	suffix := rest[37:]
	for i := range len(suffix) {
		c := suffix[i]
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return uuid.Nil, false
		}
	}
	return parsed, true
}

// ParseFederationReactionEmojiMediaID 解析 react-emoji-<positive int32> 形式的反应图片媒体 ID（可带 @domain）。
func ParseFederationReactionEmojiMediaID(address string) (int32, bool) {
	id, _, _ := strings.Cut(address, "@")
	raw, ok := strings.CutPrefix(id, "react-emoji-")
	if !ok || raw == "" {
		return 0, false
	}
	parsed, err := strconv.ParseInt(raw, 10, 32)
	if err != nil || parsed <= 0 || strconv.FormatInt(parsed, 10) != raw {
		return 0, false
	}
	return int32(parsed), true
}

const (
	// MaxFederationImageSize 联邦图片/表情/头像单文件大小上限（10 MiB）。
	MaxFederationImageSize int64 = 10 << 20
	// MaxFederationVideoSize 联邦视频单文件大小上限（50 MiB）。
	MaxFederationVideoSize int64 = 50 << 20
	// MaxFederationAudioSize 联邦语音单文件大小上限（10 MiB），本站语音消息沿用。
	MaxFederationAudioSize int64 = 10 << 20

	// FederationFileMIME 跨站文件统一使用的 MIME 类型，真实类型看文件名。
	// 图片等作为文件发送时因此不会被对端当成图片消息，边车也只需多放行这一种类型。
	FederationFileMIME = "application/octet-stream"
)

// NormalizeFederationMIME 规范化媒体 MIME 类型（去除参数并转为小写）。
func NormalizeFederationMIME(value string) string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return ""
	}
	if parsed, _, err := mime.ParseMediaType(trimmed); err == nil && parsed != "" {
		return strings.ToLower(parsed)
	}
	return strings.ToLower(trimmed)
}

// FederationImageMIME mirrors the supported raster formats in the media proxy.
func FederationImageMIME(value string) bool {
	switch NormalizeFederationMIME(value) {
	case "image/jpeg", "image/png", "image/gif", "image/webp", "image/avif":
		return true
	default:
		return false
	}
}

// FederationVideoMIME 判断是否为联邦允许透传的视频 MIME 类型。
func FederationVideoMIME(value string) bool {
	switch NormalizeFederationMIME(value) {
	case "video/mp4", "video/webm", "video/quicktime":
		return true
	default:
		return false
	}
}

// FederationAudioMIME 判断是否为聊天语音允许的音频 MIME 类型。
func FederationAudioMIME(value string) bool {
	switch NormalizeFederationMIME(value) {
	case "audio/mpeg", "audio/mp4", "audio/ogg", "audio/webm", "audio/wav":
		return true
	default:
		return false
	}
}

// IsFederationFile 判断跨站附件是否为文件。
func IsFederationFile(value string) bool {
	return NormalizeFederationMIME(value) == FederationFileMIME
}

// IsFederationFileItem 判断跨站附件条目是否为文件（兼容 kind="file" 与历史通用的 application/octet-stream）。
func IsFederationFileItem(item v1.MediaItem) bool {
	return item.Kind == v1.MediaKindFile || IsFederationFile(item.MimeType)
}

// FederationAttachmentMIME 判断是否为联邦聊天消息允许的附件类型（图片、视频、语音或文件）。
func FederationAttachmentMIME(value string) bool {
	return FederationImageMIME(value) || FederationVideoMIME(value) || FederationAudioMIME(value) || IsFederationFile(value)
}

// FederationFileName 返回跨站文件的显示名。旧版对端只会把文件名放在 alt。
func FederationFileName(item v1.MediaItem) string {
	return domainupload.CleanFileName(cmp.Or(item.Name, item.Alt))
}

// FederationMediaMaxBytes 返回对应 MIME 类型的联邦传输字节上限；不支持的类型返回 0。
func FederationMediaMaxBytes(value string) int64 {
	if FederationVideoMIME(value) {
		return MaxFederationVideoSize
	}
	if FederationAudioMIME(value) {
		return MaxFederationAudioSize
	}
	if IsFederationFile(value) {
		return domainupload.MaxChatFileSize
	}
	if FederationImageMIME(value) {
		return MaxFederationImageSize
	}
	return 0
}
