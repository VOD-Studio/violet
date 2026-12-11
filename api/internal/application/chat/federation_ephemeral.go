package chat

import (
	"context"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"

	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

// FederationEphemeral carries a best-effort local state update to the sidecar.
type FederationEphemeral struct {
	RoomID string           `json:"local_room_id,omitempty"`
	UserID string           `json:"actor_local_user_id"`
	Kind   v1.EphemeralKind `json:"kind"`
	Active bool             `json:"active"`
	TTLMS  int64            `json:"ttl_ms"`
}

// FederationEphemeralRecipient identifies an active local member and the remote sender.
type FederationEphemeralRecipient struct {
	SenderID uuid.UUID
	UserID   uuid.UUID
}

func (s *Service) WithFederationEphemeral(send func(context.Context, FederationEphemeral)) {
	s.federationEphemeral = send
}

func (s *Service) sendFederatedTyping(ctx context.Context, in SetTypingInput) {
	if s.federationEphemeral == nil || s.federationRoom == nil {
		return
	}
	room, err := s.federationRoom(ctx, in.ConversationID.UUID())
	if err != nil || !room.Federated || room.ReadOnly {
		return
	}
	s.federationEphemeral(ctx, FederationEphemeral{
		RoomID: in.ConversationID.String(), UserID: in.UserID.String(),
		Kind: v1.EphemeralKindTyping, Active: in.IsTyping, TTLMS: 6000,
	})
}

func (s *Service) sendFederatedPresence(ctx context.Context, userID shared.ID, online bool) {
	if s.federationEphemeral != nil {
		// The lease covers two 30-second SSE heartbeats and one missed refresh.
		s.federationEphemeral(ctx, FederationEphemeral{
			UserID: userID.String(), Kind: v1.EphemeralKindPresence, Active: online, TTLMS: 90000,
		})
	}
}

// RefreshFederatedPresence renews the lease for an active SSE user. The sidecar checks privacy on every send.
func (s *Service) RefreshFederatedPresence(ctx context.Context, userID shared.ID) {
	if s.federationEphemeral == nil {
		return
	}
	s.presenceMu.Lock()
	defer s.presenceMu.Unlock()
	if s.isOnline(userID) {
		s.sendFederatedPresence(ctx, userID, true)
	}
}

// UpdateFederatedPresenceSharing serializes privacy persistence with remote lease updates.
// Disabling sharing withdraws the active lease before persisting so the sidecar still sees SharePresence=true.
func (s *Service) UpdateFederatedPresenceSharing(ctx context.Context, userID shared.ID, share bool, persist func() error) error {
	s.presenceMu.Lock()
	defer s.presenceMu.Unlock()
	if !share {
		if s.isOnline(userID) {
			s.sendFederatedPresence(ctx, userID, false)
		}
		return persist()
	}
	if err := persist(); err != nil {
		return err
	}
	if s.isOnline(userID) {
		s.sendFederatedPresence(ctx, userID, true)
	}
	return nil
}

// PublishFederatedEphemeral exposes transient updates through SSE without a replay sequence.
func (s *Service) PublishFederatedEphemeral(room uuid.UUID, in v1.EphemeralEventRequest, recipients []FederationEphemeralRecipient) {
	if s.notifier == nil {
		return
	}
	for _, recipient := range recipients {
		event := EventDTO{Version: 1, OccurredAt: s.now().Format(time.RFC3339Nano)}
		data := map[string]any{"user_id": recipient.SenderID.String()}
		if in.Kind == v1.EphemeralKindTyping {
			event.Type = string(domainchat.EventTypingUpdated)
			data["conversation_id"] = room.String()
			data["is_typing"] = in.Active
			data["ttl_ms"] = boundedEphemeralTTL(in.TTLMS, 6000)
		} else {
			event.Type = string(domainchat.EventPresenceUpdated)
			data["online"] = in.Active
			data["ttl_ms"] = boundedEphemeralTTL(in.TTLMS, 90000)
		}
		event.Data = data
		s.notifier.Push(shared.IDFromUUID(recipient.UserID), event)
	}
}

func boundedEphemeralTTL(ttl, maximum int64) int64 {
	if ttl <= 0 || ttl > maximum {
		return maximum
	}
	return ttl
}
