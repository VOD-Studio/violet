package gorm

import (
	"context"
	"errors"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	chat "violet-api/internal/domain/chat"
)

func (r *ChatFederationRepository) CheckRoomNotificationActor(ctx context.Context, room, actor uuid.UUID) error {
	db := r.db.WithContext(ctx)
	current, err := findFederationRoom(db, room)
	if err != nil {
		return err
	}
	return r.roomNotificationActor(db, current, room, actor)
}

func (r *ChatFederationRepository) ApplyRoomNotification(ctx context.Context, callID string, room, actor uuid.UUID, muted bool) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		current, err := withFederationRoom(tx, room, true)
		if err != nil {
			return err
		}
		if err := r.roomNotificationActor(tx.Clauses(clause.Locking{Strength: "SHARE"}), current, room, actor); err != nil {
			return err
		}
		// A retry must not overwrite a more recent preference. Reserve a key in the existing
		// applied-event ledger in the same transaction as the local preference update.
		first, err := markFederationApplied(tx, "bot-call:violet.room_notifications:"+callID)
		if err != nil || !first {
			return err
		}
		err = setMemberMuted(tx, room, actor, muted)
		if errors.Is(err, chat.ErrMemberNotFound) {
			return federationForbidden
		}
		return err
	})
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
