package gorm

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"os"
	"path"
	"regexp"
	"slices"
	"sort"
	"strings"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"gorm.io/gorm"

	appchat "violet-api/internal/application/chat"
	appmedia "violet-api/internal/application/media"
	"violet-api/internal/domain/upload"
)

const (
	maxFederationMediaItems = 12
	maxFederationImageSize  = 10 << 20
)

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
	if !strings.Contains(id, "@") {
		if userID, ok := appchat.ParseFederationAvatarMediaID(id); ok {
			return r.localAvatarMedia(ctx, userID)
		}
		if emojiID, ok := appchat.ParseFederationReactionEmojiMediaID(id); ok {
			return r.localReactionEmojiMedia(ctx, emojiID)
		}
	}
	fileID, err := federationID(id)
	if err != nil {
		return file, err
	}
	err = r.db.WithContext(ctx).Table("files file").
		Select("file.path, CASE WHEN file.purpose = ? THEN ? ELSE file.mime_type END AS mime_type", upload.PurposeChatFile, appchat.FederationFileMIME).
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
	return parseRemoteMediaRow(row.EventType, row.Content), nil
}

// RemoteMediaByMessages 批量读取同一联邦房间多条消息的附件元数据，消除分页消息 N+1。
func (r *ChatFederationRepository) RemoteMediaByMessages(ctx context.Context, room uuid.UUID, messageIDs []uuid.UUID) (map[uuid.UUID][]v1.MediaItem, error) {
	out := make(map[uuid.UUID][]v1.MediaItem, len(messageIDs))
	if len(messageIDs) == 0 {
		return out, nil
	}
	var rows []struct {
		MessageID uuid.UUID
		Content   json.RawMessage
		EventType string
	}
	err := r.db.WithContext(ctx).Table("chat_federation_messages f").Select("f.message_id, f.content, f.event_type").
		Joins("JOIN chat_messages m ON m.id = f.message_id AND m.deleted_at IS NULL").
		Joins("JOIN users u ON u.id = m.sender_id AND u.federation_id IS NOT NULL").
		Where("f.room_id = ? AND f.message_id IN ? AND (f.event_type IN ? OR jsonb_typeof(f.content->'items') = 'array')",
			room, messageIDs, []string{v1.EventMessageMedia, v1.EventExtSticker}).Find(&rows).Error
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		if items := parseRemoteMediaRow(row.EventType, row.Content); len(items) > 0 {
			out[row.MessageID] = items
		}
	}
	return out, nil
}

func parseRemoteMediaRow(eventType string, raw json.RawMessage) []v1.MediaItem {
	var content v1.MediaMessageContent
	if json.Unmarshal(raw, &content) != nil {
		return nil
	}
	if eventType == v1.EventExtSticker && len(content.Items) == 0 {
		if item, ok := federationStickerItem(raw); ok {
			return []v1.MediaItem{item}
		}
	}
	items := make([]v1.MediaItem, 0, min(len(content.Items), maxFederationMediaItems))
	for _, item := range content.Items[:min(len(content.Items), maxFederationMediaItems)] {
		if validFederatedAttachment(item) {
			item.MimeType = appchat.NormalizeFederationMIME(item.MimeType)
			items = append(items, item)
		}
	}
	return items
}

func validFederatedImage(item v1.MediaItem) bool {
	return userAddress.MatchString(item.MediaID) && appchat.FederationImageMIME(item.MimeType)
}

func validFederatedAttachment(item v1.MediaItem) bool {
	if !userAddress.MatchString(item.MediaID) {
		return false
	}
	if appchat.IsFederationFileItem(item) {
		// 类型只能从文件名判断，不在白名单内的按未知附件显示说明文字。
		if _, ok := upload.ChatFileMIME(appchat.FederationFileName(item)); !ok {
			return false
		}
		return item.Size >= 0 && item.Size <= upload.MaxChatFileSize
	}
	limit := appchat.FederationMediaMaxBytes(item.MimeType)
	if limit <= 0 {
		return false
	}
	// 允许对端省略 size（0），实际字节数在代理流式读取时受 limit 硬限制。
	return item.Size >= 0 && item.Size <= limit
}

func hasValidFederatedMedia(items []v1.MediaItem) bool {
	for _, item := range items[:min(len(items), maxFederationMediaItems)] {
		if validFederatedAttachment(item) {
			return true
		}
	}
	return false
}

func federatedMediaType(items []v1.MediaItem) string {
	for _, item := range items[:min(len(items), maxFederationMediaItems)] {
		if !validFederatedAttachment(item) {
			continue
		}
		if appchat.IsFederationFileItem(item) {
			return "file"
		}
		if appchat.FederationVideoMIME(item.MimeType) {
			return "video"
		}
		if appchat.FederationAudioMIME(item.MimeType) {
			return "voice"
		}
	}
	return "image"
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
// Supports both legacy :violet.(emoji|sticker)-<uuid>: markers and standard :<alt>: tokens.
func renderFederationEmojiTokens(body string, items []v1.MediaItem) string {
	if len(items) == 0 || !strings.Contains(body, ":") {
		return body
	}
	ids := make(map[string]string, len(items))
	altToAddress := make(map[string]string, len(items))
	for _, item := range items[:min(len(items), maxFederationMediaItems)] {
		if id, _, ok := appchat.FederationEmojiMediaID(item.MediaID); ok && validFederatedImage(item) &&
			item.Size >= 0 && item.Size <= maxFederationImageSize {
			ids[id] = item.MediaID
			alt := strings.TrimSpace(appchat.SanitizeFederationText(item.Alt))
			if alt != "" && !strings.ContainsAny(alt, ":\r\n") {
				if _, exists := altToAddress[alt]; !exists {
					altToAddress[alt] = item.MediaID
				}
			}
		}
	}
	if strings.Contains(body, ":violet.") {
		body = federationEmojiMarker.ReplaceAllStringFunc(body, func(marker string) string {
			id := strings.TrimSuffix(strings.TrimPrefix(marker, ":violet."), ":")
			if address := ids[id]; address != "" {
				return "![img:" + address + "]"
			}
			return marker
		})
	}
	if len(altToAddress) == 0 {
		return body
	}
	alts := make([]string, 0, len(altToAddress))
	for alt := range altToAddress {
		alts = append(alts, alt)
	}
	sort.Slice(alts, func(i, j int) bool {
		if len(alts[i]) != len(alts[j]) {
			return len(alts[i]) > len(alts[j])
		}
		return alts[i] < alts[j]
	})
	pairs := make([]string, 0, len(alts)*2)
	for _, alt := range alts {
		pairs = append(pairs, ":"+alt+":", "![img:"+altToAddress[alt]+"]")
	}
	return strings.NewReplacer(pairs...).Replace(body)
}

func (r *ChatFederationRepository) localAvatarRelative(rawURL string) (string, bool) {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.IsAbs() || u.Host != "" || u.RawQuery != "" || u.Fragment != "" || path.Clean(u.Path) != u.Path {
		return "", false
	}
	prefix := r.uploadURLPrefix
	if prefix == "" {
		prefix = "/uploads/"
	}
	relative, ok := strings.CutPrefix(u.Path, prefix)
	if !ok || strings.Contains(relative, "..") {
		return "", false
	}
	if !strings.HasPrefix(relative, "avatar/") && !strings.HasPrefix(relative, "avatars/") {
		return "", false
	}
	return relative, true
}

func (r *ChatFederationRepository) inspectLocalAvatar(rawURL string) (appchat.FederationMediaFile, bool) {
	relative, ok := r.localAvatarRelative(rawURL)
	if !ok {
		return appchat.FederationMediaFile{}, false
	}
	if r.uploadDir == "" {
		return appchat.FederationMediaFile{}, false
	}
	root, err := os.OpenRoot(r.uploadDir)
	if err != nil {
		return appchat.FederationMediaFile{}, false
	}
	defer root.Close()
	file, err := root.Open(relative)
	if err != nil {
		return appchat.FederationMediaFile{}, false
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > maxFederationImageSize {
		return appchat.FederationMediaFile{}, false
	}
	var header [32]byte
	n, err := io.ReadFull(file, header[:])
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return appchat.FederationMediaFile{}, false
	}
	ext, ok := appmedia.SniffImageExt(header[:n])
	if !ok {
		return appchat.FederationMediaFile{}, false
	}
	mimeType := "image/" + strings.TrimPrefix(ext, ".")
	if mimeType == "image/jpg" {
		mimeType = "image/jpeg"
	}
	if !appchat.FederationImageMIME(mimeType) {
		return appchat.FederationMediaFile{}, false
	}
	return appchat.FederationMediaFile{Path: relative, MIMEType: mimeType, UploadRelative: true}, true
}

func (r *ChatFederationRepository) canServeLocalAvatar(ctx context.Context, rawURL string) bool {
	if _, ok := r.localAvatarRelative(rawURL); !ok {
		return false
	}
	if r.uploadDir != "" {
		_, ok := r.inspectLocalAvatar(rawURL)
		return ok
	}
	var count int64
	err := r.db.WithContext(ctx).Table("files").
		Where("url = ? AND status = 'ready' AND deleted_at IS NULL AND mime_type IN ?", rawURL,
			[]string{"image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"}).
		Count(&count).Error
	return err == nil && count > 0
}

// hasBotAvatar 判断机器人的头像能否提供给对端。它由管理员从媒体库选取，以文件记录为准，不限目录。
func (r *ChatFederationRepository) hasBotAvatar(ctx context.Context, rawURL string) bool {
	var mimes []string
	err := r.db.WithContext(ctx).Table("files").Where("url = ? AND status = 'ready' AND deleted_at IS NULL", rawURL).Pluck("mime_type", &mimes).Error
	return err == nil && slices.ContainsFunc(mimes, appchat.FederationImageMIME)
}

func (r *ChatFederationRepository) localAvatarMedia(ctx context.Context, userID uuid.UUID) (appchat.FederationMediaFile, error) {
	var row struct {
		AvatarURL string
		IsBot     bool
	}
	err := r.db.WithContext(ctx).Table("users u").Select("u.avatar_url, u.email LIKE '%@bot.violet.invalid' AS is_bot").
		Where(`u.id = ? AND u.federation_id IS NULL AND u.is_active AND u.deleted_at IS NULL AND (u.email NOT LIKE '%@bot.violet.invalid'
			OR EXISTS (SELECT 1 FROM chat_bots b WHERE b.user_id = u.id AND b.enabled))`, userID).
		Take(&row).Error
	if err != nil {
		return appchat.FederationMediaFile{}, federationError(err)
	}
	if row.AvatarURL == "" {
		return appchat.FederationMediaFile{}, federationNotFound
	}
	if !row.IsBot {
		if file, ok := r.inspectLocalAvatar(row.AvatarURL); ok {
			return file, nil
		}
	}
	var file appchat.FederationMediaFile
	err = r.db.WithContext(ctx).Table("files").Select("path, mime_type").
		Where("url = ? AND status = 'ready' AND deleted_at IS NULL", row.AvatarURL).
		Take(&file).Error
	if err != nil || !appchat.FederationImageMIME(file.MIMEType) {
		return appchat.FederationMediaFile{}, federationNotFound
	}
	return file, nil
}

// ShadowAvatarMedia 校验当前用户是否有权读取某个远端影子用户的联邦头像（须与该影子用户同处至少一个未退出会话）。
func (r *ChatFederationRepository) ShadowAvatarMedia(ctx context.Context, viewer uuid.UUID, mediaID string) (string, error) {
	if !userAddress.MatchString(mediaID) {
		return "", federationNotFound
	}
	localPart, _, _ := strings.Cut(mediaID, "@")
	var avatarURLs []string
	err := r.db.WithContext(ctx).Table("users peer").
		Where("peer.federation_id IS NOT NULL AND peer.federation_anonymized_at IS NULL AND strpos(peer.avatar_url, ?) > 0", localPart).
		Where(`EXISTS (
			SELECT 1 FROM chat_conversation_members self
			JOIN chat_conversation_members other ON other.conversation_id = self.conversation_id
			WHERE self.user_id = ? AND self.left_at IS NULL AND other.user_id = peer.id
		)`, viewer).
		Pluck("peer.avatar_url", &avatarURLs).Error
	if err != nil {
		return "", err
	}
	for _, raw := range avatarURLs {
		if extracted, ok := appchat.ExtractFederationProxyMediaID(raw); ok && extracted == mediaID {
			return mediaID, nil
		}
	}
	return "", federationNotFound
}

// RemoteReactionMedia 校验指定消息下是否存在对应的活跃联邦反应图片媒体。
func (r *ChatFederationRepository) RemoteReactionMedia(ctx context.Context, room, message uuid.UUID, mediaID string) (v1.MediaItem, bool, error) {
	if !userAddress.MatchString(mediaID) {
		return v1.MediaItem{}, false, nil
	}
	var row struct {
		MediaID  string
		MimeType string `gorm:"column:media_mime_type"`
		Alt      string `gorm:"column:media_alt"`
	}
	err := r.db.WithContext(ctx).Table("chat_federation_reactions r").
		Select("r.media_id, r.media_mime_type, r.media_alt").
		Joins("JOIN chat_messages m ON m.id = r.message_id AND m.deleted_at IS NULL").
		Where("m.conversation_id = ? AND r.message_id = ? AND r.active = true AND r.media_id = ?", room, message, mediaID).
		Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return v1.MediaItem{}, false, nil
	}
	if err != nil {
		return v1.MediaItem{}, false, err
	}
	mimeType := appchat.NormalizeFederationMIME(row.MimeType)
	if !appchat.FederationImageMIME(mimeType) {
		return v1.MediaItem{}, false, nil
	}
	return v1.MediaItem{MediaID: row.MediaID, MimeType: mimeType, Alt: row.Alt}, true, nil
}

func (r *ChatFederationRepository) localReactionEmojiMedia(ctx context.Context, emojiID int32) (appchat.FederationMediaFile, error) {
	var row struct {
		URL    string
		GifURL string `gorm:"column:gif_url"`
	}
	err := r.db.WithContext(ctx).Table("emojis e").
		Select("e.url, coalesce(e.gif_url, '') AS gif_url").
		Joins("JOIN emoji_groups g ON g.id = e.group_id AND g.is_enabled").
		Where("e.id = ? AND g.type <> 1 AND coalesce(e.meta->>'type', '') <> '4'", emojiID).
		Take(&row).Error
	if err != nil {
		return appchat.FederationMediaFile{}, federationError(err)
	}
	if r.uploadDir == "" {
		return appchat.FederationMediaFile{}, federationNotFound
	}
	inspector := &federationEmojiFiles{uploadDir: r.uploadDir, urlPrefix: r.uploadURLPrefix}
	if inspector.urlPrefix == "" {
		inspector.urlPrefix = "/uploads/"
	}
	relative, mimeType, size := inspector.inspect(row.GifURL)
	if size == 0 {
		relative, mimeType, size = inspector.inspect(row.URL)
	}
	if size == 0 || !appchat.FederationImageMIME(mimeType) {
		return appchat.FederationMediaFile{}, federationNotFound
	}
	return appchat.FederationMediaFile{Path: relative, MIMEType: mimeType, UploadRelative: true}, nil
}
