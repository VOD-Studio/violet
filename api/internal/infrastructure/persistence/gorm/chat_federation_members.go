package gorm

import (
	"context"
	"errors"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"gorm.io/gorm"

	appchat "violet-api/internal/application/chat"
	chat "violet-api/internal/domain/chat"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func federationMembers(db *gorm.DB, room uuid.UUID) *gorm.DB {
	return db.Table("chat_conversation_members m").Joins("JOIN users u ON u.id = m.user_id").
		Joins("LEFT JOIN chat_federation_members f ON f.room_id = m.conversation_id AND f.user_id = m.user_id").
		Where("m.conversation_id = ?", room).Select(`m.user_id::text AS local_user_id, coalesce(u.federation_id, '') AS federation_id,
			u.federation_id IS NOT NULL AS is_shadow,
			u.federation_is_bot OR u.email LIKE '%@bot.violet.invalid' AS is_bot, coalesce(nullif(f.role, ''), m.role) AS role,
			m.left_at IS NULL AS active, m.silenced AND coalesce(m.silenced_until > now(), true) AS muted, m.silenced_until AS muted_until`)
}

func (r *ChatFederationRepository) Members(ctx context.Context, room uuid.UUID) (v1.RoomMemberListResponse, error) {
	q := federationMembers(r.db.WithContext(ctx), room).Where(`u.federation_id IS NOT NULL OR u.email NOT LIKE '%@bot.violet.invalid'
		OR EXISTS (SELECT 1 FROM chat_bots bot WHERE bot.user_id = u.id AND bot.enabled)`)
	page := v1.RoomMemberListResponse{Items: []v1.RoomMember{}}
	err := q.Order("m.joined_at, m.user_id").Find(&page.Items).Error
	return page, err
}

func (r *ChatFederationRepository) ChangeMember(ctx context.Context, room uuid.UUID, target string, in v1.MemberChangeRequest) (v1.RoomMember, []chat.Event, error) {
	var member v1.RoomMember
	var events []chat.Event
	if in.Seq <= 0 || (in.Role != "" && in.Role != v1.MemberRoleMember && in.Role != v1.MemberRoleOwner && in.Role != v1.MemberRoleAdmin) {
		return member, nil, invalidFederationInput
	}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		roomRecord, err := withFederationRoom(tx, room, true)
		if err != nil {
			return err
		}
		if !roomRecord.Federated {
			return federationNotFound
		}
		user, err := r.userForAddress(tx, target)
		if err != nil {
			return err
		}
		if in.Action == v1.MemberActionJoin && !remoteAddress(target, r.domain) {
			var allowed bool
			if err := tx.Raw(`SELECT EXISTS (SELECT 1 FROM users u WHERE u.id = ?
				AND (u.email NOT LIKE '%@bot.violet.invalid' OR EXISTS (
					SELECT 1 FROM chat_bots b WHERE b.user_id = u.id AND b.enabled
				)))`, user).Scan(&allowed).Error; err != nil {
				return err
			}
			if !allowed {
				return federationForbidden
			}
		}
		read := func() error {
			member = v1.RoomMember{}
			return federationError(federationMembers(tx, room).Where("m.user_id = ?", user).Take(&member).Error)
		}
		fresh, err := markFederationApplied(tx, in.EventFederationID)
		if err != nil {
			return err
		}
		if !fresh {
			return read()
		}
		if err := disableFederationTriggers(tx); err != nil {
			return err
		}
		if in.Action == v1.MemberActionJoin {
			// 加入事件先于资料刷新到达，标记只补不撤，撤销以资料为准。
			if in.IsBot {
				if err := tx.Exec("UPDATE users SET federation_is_bot = TRUE WHERE id = ? AND federation_id IS NOT NULL AND NOT federation_is_bot", user).Error; err != nil {
					return err
				}
			}
			if err := tx.Exec(`INSERT INTO chat_conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member')
				ON CONFLICT (conversation_id, user_id) DO NOTHING`, room, user).Error; err != nil {
				return err
			}
		}
		if err := read(); err != nil {
			return err
		}
		updated := tx.Exec(`INSERT INTO chat_federation_members (room_id, user_id, seq) VALUES (?, ?, ?)
			ON CONFLICT (room_id, user_id) DO UPDATE SET seq = EXCLUDED.seq WHERE chat_federation_members.seq < EXCLUDED.seq`, room, user, in.Seq)
		if updated.Error != nil || updated.RowsAffected == 0 {
			return updated.Error
		}
		updates := map[string]any{}
		metadata := map[string]any{}
		switch in.Action {
		case v1.MemberActionJoin:
			updates["left_at"] = nil
			updates["silenced"] = false
			updates["silenced_until"] = nil
			if !member.Active {
				updates["joined_at"] = time.Now().UTC()
			}
		case v1.MemberActionLeave, v1.MemberActionKick:
			updates["left_at"] = time.Now().UTC()
		case v1.MemberActionMute, v1.MemberActionUnmute:
			updates["silenced"] = in.Action == v1.MemberActionMute
			updates["silenced_until"] = in.MutedUntil
		case v1.MemberActionRole:
			if in.Role == "" {
				return invalidFederationInput
			}
		default:
			return invalidFederationInput
		}
		if in.Role != "" && (in.Action == v1.MemberActionJoin || in.Action == v1.MemberActionRole) {
			metadata["role"] = in.Role
			updates["role"] = "member"
			if in.Role == v1.MemberRoleOwner {
				updates["role"] = "owner"
				if err := tx.Model(&model.ChatConversation{}).Where("id = ?", room).Update("owner_id", user).Error; err != nil {
					return err
				}
			}
		}
		if len(updates) > 0 {
			if err := tx.Model(&model.ChatConversationMember{}).Where("conversation_id = ? AND user_id = ?", room, user).Updates(updates).Error; err != nil {
				return err
			}
		}
		if len(metadata) > 0 {
			if err := tx.Table("chat_federation_members").Where("room_id = ? AND user_id = ?", room, user).Updates(metadata).Error; err != nil {
				return err
			}
		}
		var additionally []uuid.UUID
		if !member.IsShadow {
			additionally = append(additionally, user)
		}
		events, err = federationChatEvents(tx, room, chat.EventMemberChanged, map[string]any{"user_id": user.String()}, additionally...)
		if err != nil {
			return err
		}
		return read()
	})
	return member, events, err
}

func (r *ChatFederationRepository) Reaction(ctx context.Context, room uuid.UUID, address string, in v1.SetReactionRequest) (v1.ReactionRecord, []chat.Event, error) {
	result := v1.ReactionRecord{MessageFederationID: address, SenderFederationID: in.SenderFederationID, Emoji: in.Emoji}
	var events []chat.Event
	if in.Emoji == "" || len(in.Emoji) > 200 || in.Seq <= 0 || (in.Action != v1.ReactionActionAdd && in.Action != v1.ReactionActionRemove) {
		return result, nil, invalidFederationInput
	}
	var mediaID, mediaMIME, mediaAlt string
	if in.Media != nil && userAddress.MatchString(in.Media.MediaID) && appchat.FederationImageMIME(in.Media.MimeType) {
		mediaID = in.Media.MediaID
		mediaMIME = appchat.NormalizeFederationMIME(in.Media.MimeType)
		mediaAlt = shortText(strings.TrimSpace(in.Media.Alt), 100)
	}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := withFederationRoom(tx, room, true); err != nil {
			return err
		}
		var record v1.MessageRecord
		if err := federationMessages(tx, room).Where("f.federation_id = ?", address).Take(&record).Error; err != nil {
			return federationError(err)
		}
		if record.Redacted {
			return nil
		}
		user, err := r.userForAddress(tx, in.SenderFederationID)
		if err != nil {
			return err
		}
		fresh, err := markFederationApplied(tx, in.EventFederationID)
		if err != nil {
			return err
		}
		if fresh {
			if err := disableFederationTriggers(tx); err != nil {
				return err
			}
			active := in.Action == v1.ReactionActionAdd
			saved := tx.Exec(`INSERT INTO chat_federation_reactions (message_id, user_id, emoji, active, seq, media_id, media_mime_type, media_alt)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT (message_id, user_id, emoji) DO UPDATE SET
					active = EXCLUDED.active,
					seq = EXCLUDED.seq,
					media_id = CASE WHEN EXCLUDED.media_id <> '' THEN EXCLUDED.media_id ELSE chat_federation_reactions.media_id END,
					media_mime_type = CASE WHEN EXCLUDED.media_id <> '' THEN EXCLUDED.media_mime_type ELSE chat_federation_reactions.media_mime_type END,
					media_alt = CASE WHEN EXCLUDED.media_id <> '' THEN EXCLUDED.media_alt ELSE chat_federation_reactions.media_alt END
				WHERE chat_federation_reactions.seq < EXCLUDED.seq`,
				record.LocalMessageID, user, in.Emoji, active, in.Seq, mediaID, mediaMIME, mediaAlt)
			if saved.Error != nil {
				return saved.Error
			}
			if saved.RowsAffected > 0 {
				var emoji struct{ ID int32 }
				trimmed := strings.Trim(in.Emoji, ":")
				err := tx.Table("emojis").Select("id").
					Where("text_content = ? OR name IN ?", in.Emoji, []string{trimmed, "[" + trimmed + "]"}).
					Order("id").Take(&emoji).Error
				if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
					return err
				}
				if err == nil && active {
					if err := tx.Exec(`INSERT INTO chat_message_reactions (message_id, user_id, emoji_id) VALUES (?, ?, ?)
						ON CONFLICT (message_id, user_id, emoji_id) DO NOTHING`, record.LocalMessageID, user, emoji.ID).Error; err != nil {
						return err
					}
				} else if err == nil {
					if err := tx.Exec("DELETE FROM chat_message_reactions WHERE message_id = ? AND user_id = ? AND emoji_id = ?", record.LocalMessageID, user, emoji.ID).Error; err != nil {
						return err
					}
				}
				events, err = federationChatEvents(tx, room, chat.EventMessageReactionUpdated, map[string]any{"message_id": record.LocalMessageID})
				if err != nil {
					return err
				}
			}
		}
		var stored struct {
			Active        bool
			MediaID       string
			MediaMimeType string
			MediaAlt      string
		}
		if err := tx.Table("chat_federation_reactions").
			Select("active, media_id, media_mime_type, media_alt").
			Where("message_id = ? AND user_id = ? AND emoji = ?", record.LocalMessageID, user, in.Emoji).
			Take(&stored).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			return err
		}
		result.Active = stored.Active
		if stored.MediaID != "" && stored.MediaMimeType != "" {
			result.Media = &v1.ReactionMedia{
				MediaID:  stored.MediaID,
				MimeType: stored.MediaMimeType,
				Alt:      stored.MediaAlt,
			}
		}
		return nil
	})
	return result, events, err
}

func (r *ChatFederationRepository) ReadReceipt(ctx context.Context, room uuid.UUID, in v1.UpdateReadReceiptRequest) (v1.ReadReceipt, []chat.Event, error) {
	result := v1.ReadReceipt{LocalRoomID: room.String(), FederationUserID: in.FederationUserID}
	var events []chat.Event
	if in.LastReadSeq <= 0 {
		return result, nil, invalidFederationInput
	}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := withFederationRoom(tx, room, true); err != nil {
			return err
		}
		user, err := r.userForAddress(tx, in.FederationUserID)
		if err != nil {
			return err
		}
		if err := disableFederationTriggers(tx); err != nil {
			return err
		}
		// Keep the receipt independently of local history so receipts after backfill can still advance.
		updated := tx.Exec(`INSERT INTO chat_federation_receipts (room_id, user_id, read_seq, read_at)
			VALUES (?, ?, ?, now())
			ON CONFLICT (room_id, user_id) DO UPDATE SET read_seq = EXCLUDED.read_seq, read_at = EXCLUDED.read_at
			WHERE chat_federation_receipts.read_seq < EXCLUDED.read_seq`, room, user, in.LastReadSeq)
		if updated.Error != nil {
			return updated.Error
		}
		if err := tx.Table("chat_federation_receipts").Select("read_seq AS last_read_seq, read_at AS updated_at").
			Where("room_id = ? AND user_id = ?", room, user).Take(&result).Error; err != nil {
			return federationError(err)
		}
		if updated.RowsAffected == 0 {
			return nil
		}
		var message struct {
			ID        uuid.UUID
			CreatedAt time.Time
		}
		err = tx.Table("chat_federation_messages f").Joins("JOIN chat_messages m ON m.id = f.message_id").Select("m.id, m.created_at").
			Where("f.room_id = ? AND f.seq > 0 AND f.seq <= ?", room, in.LastReadSeq).Order("f.seq DESC").Take(&message).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := tx.Exec(`INSERT INTO chat_read_positions (conversation_id, user_id, last_message_id, read_at)
			VALUES (?, ?, ?, ?) ON CONFLICT (conversation_id, user_id) DO UPDATE SET last_message_id = EXCLUDED.last_message_id,
			read_at = EXCLUDED.read_at`, room, user, message.ID, result.UpdatedAt).Error; err != nil {
			return err
		}
		events, err = federationChatEvents(tx, room, chat.EventReadPositionAdvanced, map[string]any{
			"user_id": user.String(), "last_message_id": message.ID.String(), "read_at": result.UpdatedAt,
		})
		return err
	})
	return result, events, err
}
