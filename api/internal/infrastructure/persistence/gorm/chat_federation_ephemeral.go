package gorm

import (
	"context"

	"github.com/google/uuid"

	appchat "violet-api/internal/application/chat"
)

func (r *ChatFederationRepository) EphemeralAudience(ctx context.Context, room uuid.UUID, address, draft string) ([]appchat.FederationEphemeralRecipient, error) {
	if !remoteAddress(address, r.domain) {
		return nil, invalidFederationInput
	}
	var recipients []appchat.FederationEphemeralRecipient
	err := r.db.WithContext(ctx).Raw(`SELECT remote.id AS sender_id, recipient.user_id
		FROM chat_federation_rooms f
		JOIN chat_conversation_members sender ON sender.conversation_id = f.room_id AND sender.left_at IS NULL
		JOIN users remote ON remote.id = sender.user_id AND remote.federation_anonymized_at IS NULL
		JOIN chat_conversation_members recipient ON recipient.conversation_id = f.room_id AND recipient.left_at IS NULL
		JOIN users local_user ON local_user.id = recipient.user_id
		WHERE f.room_id = ? AND NOT f.read_only AND remote.federation_id = ?
		AND local_user.federation_id IS NULL AND local_user.is_active AND local_user.deleted_at IS NULL
		AND NOT EXISTS (SELECT 1 FROM chat_federation_messages done JOIN chat_messages message ON message.id = done.message_id
			WHERE done.room_id = f.room_id AND message.sender_id = remote.id AND done.remote_txn_id = nullif(?, ''))`, room, address, draft).
		Scan(&recipients).Error
	return recipients, err
}
