package gorm

import (
	"context"
	"errors"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	chat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

func (r *ChatFederationRepository) CheckRoomNotificationActor(ctx context.Context, room, actor uuid.UUID) error {
	db := r.db.WithContext(ctx)
	current, err := findFederationRoom(db, room)
	if err != nil {
		return err
	}
	return r.roomNotificationActor(db, current, room, actor)
}

func (r *ChatFederationRepository) ApplyRoomNotification(ctx context.Context, callID, bot string, room, actor uuid.UUID, muted bool) ([]chat.Event, error) {
	var events []chat.Event
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// Reserve before checking mutable permissions. A failed first attempt rolls back
		// the receipt; a completed one can only be replayed with the same input.
		result := tx.Exec(`INSERT INTO chat_federation_notification_calls (call_id, bot_federation_id, room_id, actor_id, muted)
			VALUES (?, ?, ?, ?, ?) ON CONFLICT (call_id) DO NOTHING`, callID, bot, room, actor, muted)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			var matches bool
			err := tx.Raw(`SELECT bot_federation_id = ? AND room_id = ? AND actor_id = ? AND muted = ?
				FROM chat_federation_notification_calls WHERE call_id = ?`, bot, room, actor, muted, callID).Row().Scan(&matches)
			if err != nil {
				return err
			}
			if !matches {
				return federationConflict
			}
			return nil
		}
		current, err := withFederationRoom(tx, room, true)
		if err != nil {
			return err
		}
		if err := r.roomNotificationActor(tx.Clauses(clause.Locking{Strength: "SHARE"}), current, room, actor); err != nil {
			return err
		}
		if err := setMemberMuted(tx, room, actor, muted); err != nil {
			if errors.Is(err, chat.ErrMemberNotFound) {
				return federationForbidden
			}
			return err
		}
		// 通知偏好属于本人，不向其他群成员广播。
		events, err = saveEvents(tx, []shared.ID{shared.IDFromUUID(actor)}, chat.EventMemberChanged, map[string]any{
			"conversation_id": room.String(), "user_id": actor.String(),
		})
		return err
	})
	return events, err
}

func (r *ChatFederationRepository) roomNotificationActor(db *gorm.DB, current v1.Room, room, actor uuid.UUID) error {
	if current.ReadOnly {
		return roomArchived
	}
	if !current.Federated || current.Role != v1.FederationRoleOwner || current.OwnerDomain != r.domain || current.Kind != v1.RoomKindGroup {
		return federationForbidden
	}
	var local struct{ ID uuid.UUID }
	err := db.Table("users u").Select("u.id").
		Where("u.id = ? AND u.is_active AND u.deleted_at IS NULL AND u.federation_id IS NULL AND NOT u.federation_is_bot", actor).
		Where("u.email NOT LIKE '%.violet.invalid' AND NOT EXISTS (SELECT 1 FROM chat_bots b WHERE b.user_id = u.id)").
		Where(`EXISTS (SELECT 1 FROM chat_conversation_members m
			WHERE m.conversation_id = ? AND m.user_id = u.id AND m.left_at IS NULL)`, room).
		Take(&local).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return federationForbidden
	}
	return err
}
