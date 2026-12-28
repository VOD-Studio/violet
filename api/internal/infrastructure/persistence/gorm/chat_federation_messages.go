package gorm

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"gorm.io/gorm"

	appchat "violet-api/internal/application/chat"
	chat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/upload"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

const federationRedactReason = "联邦聊天消息撤回"

func federationMessages(db *gorm.DB, room uuid.UUID) *gorm.DB {
	return db.Table("chat_federation_messages f").Joins("JOIN chat_messages m ON m.id = f.message_id").
		Joins("JOIN users u ON u.id = m.sender_id").Where("f.room_id = ?", room).Select(`
		m.id::text AS local_message_id, f.room_id::text AS local_room_id, coalesce(f.federation_id, '') AS federation_id,
		f.seq, m.sender_id::text AS sender_local_user_id, coalesce(u.federation_id, '') AS sender_federation_id,
		f.event_type, f.content, f.fallback_text, f.reply_to AS reply_to_federation_id,
		coalesce(f.txn_id, f.remote_txn_id, '') AS txn_id, m.edited_at IS NOT NULL AS edited, m.deleted_at IS NOT NULL AS redacted, m.created_at`)
}

func (r *ChatFederationRepository) Messages(ctx context.Context, room uuid.UUID, address, after string, limit int) (v1.MessageListResponse, error) {
	query := federationMessages(r.db.WithContext(ctx), room).Where("f.federation_id > ?", after)
	if address != "" {
		query = query.Where("f.federation_id = ?", address)
	}
	var rows []v1.MessageRecord
	err := query.Order("f.federation_id").Limit(limit + 1).Find(&rows).Error
	page := v1.MessageListResponse{Items: []v1.MessageRecord{}, HasMore: len(rows) > limit}
	for _, row := range rows[:min(len(rows), limit)] {
		page.Items = append(page.Items, row)
		page.NextCursor = row.FederationID
	}
	return page, err
}

// MessageAddress 返回消息的联邦 ID；不是跨站消息、已撤回或还没有取得编号时返回空。
func (r *ChatFederationRepository) MessageAddress(ctx context.Context, room, message uuid.UUID) (string, error) {
	var address string
	err := r.db.WithContext(ctx).Table("chat_federation_messages f").Joins("JOIN chat_messages m ON m.id = f.message_id").
		Where("f.room_id = ? AND f.message_id = ? AND m.deleted_at IS NULL", room, message).
		Select("coalesce(f.federation_id, '')").Limit(1).Scan(&address).Error
	return address, err
}

func federationBody(event string, content json.RawMessage, fallback string) (string, string, error) {
	var object map[string]json.RawMessage
	if json.Unmarshal(content, &object) != nil || object == nil {
		return "", "", invalidFederationInput
	}
	var body string
	var media v1.MediaMessageContent
	msgType := "text"
	switch event {
	case v1.EventExtPat:
		msgType = "system"
	case v1.EventMessageText:
		_ = json.Unmarshal(object["body"], &body)
	case v1.EventMessageMedia:
		if json.Unmarshal(content, &media) == nil && hasValidFederatedMedia(media.Items) {
			mediaType := federatedMediaType(media.Items)
			// 有效媒体消息按 image/video/voice/file 落库；无 caption 或仅有占位说明（如「[图片]」「[视频]」）时保留空正文，
			// 避免把占位文本转义成残缺字符并破坏前端多图画廊/视频卡片布局。
			caption := stripFederationMediaPlaceholderCaption(media.Caption)
			if caption == "" {
				return "", mediaType, nil
			}
			caption = appchat.SanitizeFederationText(caption)
			caption = renderFederationEmojiTokens(caption, media.Items)
			return shortText(caption, chat.MaxMessageContentLength), mediaType, nil
		}
		_ = json.Unmarshal(object["body"], &body)
	case v1.EventExtSticker:
		if item, ok := federationStickerItem(content); ok {
			if _, _, isEmoji := appchat.FederationEmojiMediaID(item.MediaID); isEmoji {
				return "![img:" + item.MediaID + "]", "image", nil
			}
			return "", "image", nil
		}
		_ = json.Unmarshal(object["body"], &body)
	case v1.EventExtPollCreate:
		var poll appchat.FederationPoll
		if json.Unmarshal(content, &poll) != nil || strings.TrimSpace(poll.Question) == "" {
			return "", "", invalidFederationInput
		}
		body = "[投票] " + poll.Question
		if poll.Closed {
			body = "[投票已截止] " + poll.Question
		}
	case v1.EventExtCardCreate:
		var card v1.CardState
		if json.Unmarshal(content, &card) != nil || strings.TrimSpace(card.Title) == "" {
			return "", "", invalidFederationInput
		}
		// 前缀由本站添加，不经过转义，读取时才认得出来。
		return shortText(appchat.FederationCardPrefix+appchat.SanitizeFederationText(card.Title), chat.MaxMessageContentLength), msgType, nil
	}
	if strings.TrimSpace(body) == "" {
		body = fallback
	}
	if strings.TrimSpace(body) == "" {
		body = "[消息]"
	}
	body = appchat.SanitizeFederationText(body)
	body = renderFederationEmojiTokens(body, media.Items)
	return shortText(body, chat.MaxMessageContentLength), msgType, nil
}

// stripFederationMediaPlaceholderCaption 去除对端站点写入 caption 的纯媒体占位文本（如「[图片]」「[视频]」）。
func stripFederationMediaPlaceholderCaption(caption string) string {
	trimmed := strings.TrimSpace(caption)
	if trimmed == "" {
		return ""
	}
	cleaned := strings.TrimSpace(strings.NewReplacer(
		"[图片]", "",
		"[视频]", "",
		"[语音]", "",
		"[Image]", "",
		"[image]", "",
		"[Video]", "",
		"[video]", "",
	).Replace(trimmed))
	if cleaned == "" {
		return ""
	}
	return trimmed
}

func (r *ChatFederationRepository) WriteMessage(ctx context.Context, id uuid.UUID, in v1.WriteMessageRequest) (v1.MessageRecord, []chat.Event, error) {
	var record v1.MessageRecord
	var events []chat.Event
	if in.FederationID == "" || in.Seq <= 0 || in.EventType == "" {
		return record, nil, invalidFederationInput
	}
	body, msgType, err := federationBody(in.EventType, in.Content, in.FallbackText)
	if err != nil {
		return record, nil, err
	}
	err = r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := withFederationRoom(tx, id, true); err != nil {
			return err
		}
		err := federationMessages(tx, id).Where("f.federation_id = ?", in.FederationID).Take(&record).Error
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		sender, err := r.userForAddress(tx, in.SenderFederationID)
		if err != nil {
			return err
		}
		var reply *uuid.UUID
		if in.ReplyToFederationID != "" {
			var previous v1.MessageRecord
			err := federationMessages(tx, id).Where("f.federation_id = ?", in.ReplyToFederationID).Take(&previous).Error
			if err == nil {
				value := uuid.MustParse(previous.LocalMessageID)
				reply = &value
			} else if !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
		}
		if err := disableFederationTriggers(tx); err != nil {
			return err
		}
		var mentioned []string
		if body != "" && (in.EventType == v1.EventMessageText || in.EventType == v1.EventMessageMedia) {
			body, mentioned, err = r.localizeFederationMentions(tx, id, body)
			if err != nil {
				return err
			}
		}
		// Use the holder's apply order for the local timeline. The sender controls origin_ts.
		message := model.ChatMessage{
			ID: uuid.New(), ConversationID: id, SenderID: sender, MessageType: msgType,
			Content: body, IdempotencyKey: uuid.NewString(), ReplyToID: reply, CreatedAt: time.Now().UTC(),
		}
		if err := tx.Create(&message).Error; err != nil {
			return err
		}
		if err := tx.Exec(`INSERT INTO chat_federation_messages
			(message_id, room_id, federation_id, seq, event_type, content, fallback_text, reply_to, remote_txn_id)
			VALUES (?, ?, ?, ?, ?, ?::jsonb, ?, ?, nullif(?, ''))`, message.ID, id, in.FederationID, in.Seq, in.EventType, string(in.Content), in.FallbackText, in.ReplyToFederationID, in.TxnID).Error; err != nil {
			return err
		}
		if err := tx.Model(&model.ChatConversation{}).Where("id = ?", id).
			Updates(map[string]any{"last_message_at": message.CreatedAt, "updated_at": message.CreatedAt}).Error; err != nil {
			return err
		}
		payload := map[string]any{
			"message_id": message.ID.String(), "sender_id": sender.String(), "message_type": message.MessageType,
		}
		if in.TxnID != "" {
			// 浏览器凭它把正在显示的草稿换成这条消息。
			payload["txn_id"] = in.TxnID
		}
		if len(mentioned) > 0 {
			payload["mentions"] = mentioned
		}
		include := make([]uuid.UUID, 0, len(mentioned))
		for _, address := range mentioned {
			include = append(include, uuid.MustParse(address))
		}
		events, err = federationChatEvents(tx, id, chat.EventMessageCreated, payload, include...)
		if err != nil {
			return err
		}
		return federationMessages(tx, id).Where("f.message_id = ?", message.ID).Take(&record).Error
	})
	return record, events, err
}

func (r *ChatFederationRepository) Ack(ctx context.Context, room uuid.UUID, in v1.AckMessageRequest) (v1.MessageRecord, []chat.Event, error) {
	var record v1.MessageRecord
	var events []chat.Event
	if in.TxnID == "" || in.FederationID == "" || in.Seq <= 0 {
		return record, nil, invalidFederationInput
	}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := withFederationRoom(tx, room, false); err != nil {
			return err
		}
		if err := federationMessages(tx, room).Where("f.txn_id = ?", in.TxnID).Take(&record).Error; err != nil {
			return federationError(err)
		}
		if record.FederationID != "" {
			if record.FederationID != in.FederationID || record.Seq != in.Seq {
				return federationConflict
			}
			return nil
		}
		if err := tx.Exec("UPDATE chat_federation_messages SET federation_id = ?, seq = ? WHERE message_id = ?", in.FederationID, in.Seq, record.LocalMessageID).Error; err != nil {
			return err
		}
		record.FederationID, record.Seq = in.FederationID, in.Seq
		if record.EventType == v1.EventExtPollCreate {
			var err error
			events, err = federationChatEvents(tx, room, chat.EventMessageUpdated, map[string]any{"message_id": record.LocalMessageID})
			return err
		}
		return nil
	})
	return record, events, err
}

func (r *ChatFederationRepository) Edit(ctx context.Context, room uuid.UUID, address string, in v1.EditMessageRequest) (v1.MessageRecord, []chat.Event, error) {
	return r.mutateFederatedMessage(ctx, room, address, in.EditFederationID, in.SenderFederationID, in.Seq, in.Content, in.FallbackText, false)
}

func (r *ChatFederationRepository) Redact(ctx context.Context, room uuid.UUID, address string, in v1.RedactMessageRequest) (v1.MessageRecord, []chat.Event, error) {
	return r.mutateFederatedMessage(ctx, room, address, in.RedactFederationID, in.SenderFederationID, in.Seq, json.RawMessage(`{}`), "", true)
}

func (r *ChatFederationRepository) mutateFederatedMessage(ctx context.Context, room uuid.UUID, address, event, sender string,
	seq int64, content json.RawMessage, fallback string, redact bool,
) (v1.MessageRecord, []chat.Event, error) {
	var record v1.MessageRecord
	var events []chat.Event
	if seq <= 0 || !userAddress.MatchString(sender) {
		return record, nil, invalidFederationInput
	}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := withFederationRoom(tx, room, true); err != nil {
			return err
		}
		if err := federationMessages(tx, room).Where("f.federation_id = ?", address).Take(&record).Error; err != nil {
			return federationError(err)
		}
		fresh, err := markFederationApplied(tx, event)
		if err != nil || !fresh {
			return err
		}
		if record.Redacted {
			if redact {
				return clearMediaOwnerTx(tx, upload.RefOwnerChatMessage, record.LocalMessageID, federationRedactReason)
			}
			return federationConflict
		}
		if !redact && record.EventType == v1.EventExtPollCreate {
			var result struct {
				Tally    json.RawMessage `json:"tally"`
				Closed   *bool           `json:"closed"`
				ClosedAt *time.Time      `json:"closed_at"`
			}
			var current, next appchat.FederationPoll
			if json.Unmarshal(content, &result) != nil || result.Tally == nil || result.Closed == nil ||
				json.Unmarshal(record.Content, &current) != nil || json.Unmarshal(content, &next) != nil {
				return federationForbidden
			}
			next.PollCreateContent = current.PollCreateContent
			next.EndedAt = result.ClosedAt
			content, err = json.Marshal(next)
			if err != nil {
				return err
			}
		} else if !redact {
			author := record.SenderFederationID
			if author == "" {
				author = record.SenderLocalUserID + "@" + r.domain
			}
			if sender != author {
				return federationForbidden
			}
		}
		body := ""
		msgType := "text"
		if !redact {
			body, msgType, err = federationBody(record.EventType, content, fallback)
			if err != nil {
				return err
			}
			if body != "" && record.SenderFederationID != "" && (record.EventType == v1.EventMessageText ||
				record.EventType == v1.EventMessageMedia || record.EventType == v1.EventExtSticker) {
				body, _, err = r.localizeFederationMentions(tx, room, body)
				if err != nil {
					return err
				}
			}
		}
		mutation := tx.Exec(`UPDATE chat_federation_messages SET mutation_seq = ?, content = ?::jsonb, fallback_text = ?
			WHERE message_id = ? AND mutation_seq < ?`, seq, string(content), fallback, record.LocalMessageID, seq)
		if mutation.Error != nil || mutation.RowsAffected == 0 {
			return mutation.Error
		}
		if !redact && record.SenderFederationID == "" && record.EventType != v1.EventExtPollCreate && record.EventType != v1.EventExtCardCreate {
			// An edit echo confirms the wire snapshot. Keep the sender's original content and attachments.
			return federationMessages(tx, room).Where("f.federation_id = ?", address).Take(&record).Error
		}
		if err := disableFederationTriggers(tx); err != nil {
			return err
		}
		eventType := chat.EventMessageUpdated
		updates := map[string]any{"message_type": msgType, "content": body, "edited_at": time.Now().UTC()}
		if record.EventType == v1.EventExtCardCreate {
			// 卡片只会因答复而更新，不是有人改了内容。
			delete(updates, "edited_at")
		}
		if redact {
			eventType = chat.EventMessageDeleted
			updates = map[string]any{"content": "", "deleted_at": time.Now().UTC(), "shared_tweet_id": nil, "music_share": nil}
			for _, table := range []string{"chat_message_media", "chat_message_reactions", "chat_federation_emoji_media"} {
				if err := tx.Exec("DELETE FROM "+table+" WHERE message_id = ?", record.LocalMessageID).Error; err != nil {
					return err
				}
			}
		}
		if err := tx.Model(&model.ChatMessage{}).Where("id = ?", record.LocalMessageID).Updates(updates).Error; err != nil {
			return err
		}
		if redact {
			if err := clearMediaOwnerTx(tx, upload.RefOwnerChatMessage, record.LocalMessageID, federationRedactReason); err != nil {
				return err
			}
		}
		events, err = federationChatEvents(tx, room, eventType, map[string]any{"message_id": record.LocalMessageID})
		if err != nil {
			return err
		}
		return federationMessages(tx, room).Where("f.federation_id = ?", address).Take(&record).Error
	})
	return record, events, err
}

func federationChatEvents(tx *gorm.DB, room uuid.UUID, kind chat.ChatEventType, payload map[string]any, include ...uuid.UUID) ([]chat.Event, error) {
	var ids []uuid.UUID
	err := tx.Table("chat_conversation_members m").Joins("JOIN users u ON u.id = m.user_id").
		Where("m.conversation_id = ? AND m.left_at IS NULL AND u.federation_id IS NULL AND u.is_active", room).Pluck("m.user_id", &ids).Error
	if err != nil {
		return nil, err
	}
	users := make([]shared.ID, 0, len(ids)+len(include))
	for _, id := range append(ids, include...) {
		users = append(users, shared.IDFromUUID(id))
	}
	payload["conversation_id"] = room.String()
	return saveEvents(tx, users, kind, payload)
}
