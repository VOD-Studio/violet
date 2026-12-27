package gorm

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	appchat "violet-api/internal/application/chat"
	chat "violet-api/internal/domain/chat"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func (r *ChatFederationRepository) RichAction(ctx context.Context, roomID, actor uuid.UUID, in appchat.FederationRichAction) ([]chat.Event, error) {
	txn, err := federationID(in.TxnID)
	if err != nil {
		return nil, invalidFederationInput
	}
	eventID := uuid.NewSHA1(roomID, []byte(actor.String()+":"+txn.String()))
	var events []chat.Event
	err = r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		room, err := withFederationRoom(tx, roomID, true)
		if err != nil {
			return err
		}
		if !room.Federated || room.FederationRoomID == "" || room.Kind != v1.RoomKindGroup {
			return federationForbidden
		}
		if err := federationActor(tx, actor); err != nil {
			return err
		}
		if err := federationMember(tx, roomID, actor, false); err != nil {
			return err
		}
		var eventType, fallback string
		var payload any
		switch in.Kind {
		case "pat":
			var target struct{ Address, Name string }
			err := tx.Table("chat_conversation_members m").Joins("JOIN users u ON u.id = m.user_id").
				Select("coalesce(u.federation_id, u.id::text || '@' || ?) AS address, coalesce(nullif(u.display_name, ''), u.username) AS name", r.domain).
				Where("m.conversation_id = ? AND m.user_id::text = ? AND m.left_at IS NULL", roomID, in.TargetID).Take(&target).Error
			if err != nil {
				return federationError(err)
			}
			var senderName string
			if err := tx.Table("users").Where("id = ?", actor).
				Select("coalesce(nullif(display_name, ''), username)").Scan(&senderName).Error; err != nil {
				return err
			}
			eventType, fallback = v1.EventExtPat, shortText(senderName, 32)+" 拍了拍 "+shortText(target.Name, 32)
			payload = v1.PatContent{TargetFederationID: target.Address, Action: "拍了拍"}
		case "poll":
			if room.Role != v1.FederationRoleOwner {
				return federationForbidden
			}
			poll, err := createFederationPoll(in)
			if err != nil {
				return err
			}
			eventType, fallback, payload = v1.EventExtPollCreate, "[投票] "+poll.Question, poll
		case "vote", "close":
			return submitFederationPollAction(tx, room, actor, eventID, in)
		case "card":
			return r.submitFederationCardAnswer(tx, room, actor, eventID, in)
		default:
			return invalidFederationInput
		}
		body, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		if err := disableFederationTriggers(tx); err != nil {
			return err
		}
		msg := model.ChatMessage{ID: eventID, ConversationID: roomID, SenderID: actor, MessageType: "text",
			Content: fallback, IdempotencyKey: eventID.String(), CreatedAt: time.Now().UTC()}
		if eventType == v1.EventExtPat {
			msg.MessageType = "system"
		}
		insert := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&msg)
		if insert.Error != nil || insert.RowsAffected == 0 {
			return insert.Error
		}
		if err := tx.Exec(`INSERT INTO chat_federation_messages (message_id, room_id, event_type, content, fallback_text, txn_id)
			VALUES (?, ?, ?, ?::jsonb, ?, ?)`, msg.ID, roomID, eventType, string(body), fallback, eventID.String()).Error; err != nil {
			return err
		}
		if err := queueFederationAction(tx, room, actor, eventID, eventType, body, fallback); err != nil {
			return err
		}
		if err := tx.Model(&model.ChatConversation{}).Where("id = ?", roomID).
			Updates(map[string]any{"last_message_at": msg.CreatedAt, "updated_at": msg.CreatedAt}).Error; err != nil {
			return err
		}
		events, err = federationChatEvents(tx, roomID, chat.EventMessageCreated,
			map[string]any{"message_id": msg.ID.String(), "sender_id": actor.String(), "message_type": msg.MessageType})
		return err
	})
	return events, err
}

func createFederationPoll(in appchat.FederationRichAction) (v1.PollCreateContent, error) {
	question := strings.TrimSpace(in.Question)
	if question == "" || utf8.RuneCountInString(question) > 300 || len(in.Options) < 2 || len(in.Options) > 10 {
		return v1.PollCreateContent{}, invalidFederationInput
	}
	poll := v1.PollCreateContent{Question: question, MultiSelect: in.MultiSelect, Options: make([]v1.PollOption, 0, len(in.Options))}
	for index, text := range in.Options {
		text = strings.TrimSpace(text)
		if text == "" || utf8.RuneCountInString(text) > 100 {
			return v1.PollCreateContent{}, invalidFederationInput
		}
		poll.Options = append(poll.Options, v1.PollOption{ID: strconv.Itoa(index + 1), Text: text})
	}
	return poll, nil
}

func submitFederationPollAction(tx *gorm.DB, room v1.Room, actor, eventID uuid.UUID, in appchat.FederationRichAction) error {
	target, err := federationID(in.TargetID)
	if err != nil {
		return invalidFederationInput
	}
	roomID, err := federationID(room.LocalRoomID)
	if err != nil {
		return err
	}
	var record v1.MessageRecord
	if err := federationMessages(tx, roomID).Where("f.message_id = ? AND f.event_type = ? AND m.deleted_at IS NULL", target, v1.EventExtPollCreate).
		Take(&record).Error; err != nil {
		return federationError(err)
	}
	var poll appchat.FederationPoll
	if json.Unmarshal(record.Content, &poll) != nil || record.FederationID == "" || poll.Closed || poll.ClosesAt != nil && time.Now().After(*poll.ClosesAt) {
		return federationConflict
	}
	var eventType string
	var payload any
	if in.Kind == "close" {
		if record.SenderLocalUserID != actor.String() && federationMember(tx, roomID, actor, true) != nil {
			return federationForbidden
		}
		eventType = v1.EventExtPollClose
		payload = v1.PollCloseContent{PollFederationID: record.FederationID}
	} else {
		ids := make(map[string]bool, len(poll.Options))
		for _, option := range poll.Options {
			ids[option.ID] = true
		}
		if len(in.OptionIDs) == 0 || len(in.OptionIDs) > len(ids) || !poll.MultiSelect && len(in.OptionIDs) != 1 {
			return invalidFederationInput
		}
		for _, id := range in.OptionIDs {
			if !ids[id] {
				return invalidFederationInput
			}
			delete(ids, id)
		}
		eventType = v1.EventExtPollVote
		payload = v1.PollVoteContent{PollFederationID: record.FederationID, OptionIDs: in.OptionIDs}
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return queueFederationAction(tx, room, actor, eventID, eventType, body, "[投票] "+poll.Question)
}

func queueFederationAction(tx *gorm.DB, room v1.Room, actor, eventID uuid.UUID, kind string, body json.RawMessage, fallback string) error {
	// 与 chat_federation_emit 共用事务级咨询锁，保证提交顺序与 outbox 游标递增一致。
	if err := tx.Exec("SELECT pg_advisory_xact_lock(704155907)").Error; err != nil {
		return err
	}
	return tx.Exec(`INSERT INTO chat_federation_outbox (event_id, event_type, local_room_id, federation_room_id, actor_local_user_id, txn_id, payload, fallback_text)
		VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?) ON CONFLICT (event_id) DO NOTHING`,
		eventID, kind, room.LocalRoomID, room.FederationRoomID, actor.String(), eventID.String(), string(body), fallback).Error
}

func (r *ChatFederationRepository) Poll(ctx context.Context, room, message uuid.UUID) (*appchat.FederationPoll, error) {
	var record v1.MessageRecord
	err := federationMessages(r.db.WithContext(ctx), room).Where("f.message_id = ? AND f.event_type = ? AND m.deleted_at IS NULL", message, v1.EventExtPollCreate).Take(&record).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var poll appchat.FederationPoll
	if json.Unmarshal(record.Content, &poll) != nil || len(poll.Options) < 2 {
		return nil, nil
	}
	poll.Ready = record.FederationID != ""
	poll.Closed = poll.Closed || poll.ClosesAt != nil && time.Now().After(*poll.ClosesAt)
	return &poll, nil
}
