package chat

import (
	"context"
	"errors"
	"net/http"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/rs/zerolog/log"

	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

type FederationStore interface {
	Outbox(context.Context, string, int, time.Duration) (v1.OutboxResponse, error)
	UpsertShadow(context.Context, v1.UpsertShadowUserRequest) (v1.ShadowUser, []domainchat.Event, error)
	Shadow(context.Context, string) (v1.ShadowUser, error)
	ListShadows(context.Context, string, int) (v1.ShadowUserListResponse, error)
	AnonymizeShadow(context.Context, string, v1.AnonymizeShadowUserRequest) (v1.ShadowUser, []domainchat.Event, error)
	UpsertMirror(context.Context, v1.UpsertMirrorRoomRequest) (v1.MirrorRoom, error)
	Mirror(context.Context, string) (v1.MirrorRoom, error)
	Mirrors(context.Context, string, int) (v1.MirrorRoomListResponse, error)
	LocalUser(context.Context, uuid.UUID) (v1.LocalUser, error)
	Room(context.Context, uuid.UUID) (v1.Room, error)
	Rooms(context.Context, string, string, int) (v1.RoomListResponse, error)
	OpenDM(context.Context, v1.OpenDirectMessageRequest) (v1.Room, error)
	Members(context.Context, uuid.UUID) (v1.RoomMemberListResponse, error)
	ChangeMember(context.Context, uuid.UUID, string, v1.MemberChangeRequest) (v1.RoomMember, []domainchat.Event, error)
	Enable(context.Context, uuid.UUID, v1.EnableFederationRequest) (v1.Room, error)
	Disable(context.Context, uuid.UUID, string) (v1.Room, error)
	Invite(context.Context, uuid.UUID, v1.InviteRemoteUserRequest) (v1.InvitationRecord, error)
	Messages(context.Context, uuid.UUID, string, string, int) (v1.MessageListResponse, error)
	WriteMessage(context.Context, uuid.UUID, v1.WriteMessageRequest) (v1.MessageRecord, []domainchat.Event, error)
	Ack(context.Context, uuid.UUID, v1.AckMessageRequest) (v1.MessageRecord, []domainchat.Event, error)
	Edit(context.Context, uuid.UUID, string, v1.EditMessageRequest) (v1.MessageRecord, []domainchat.Event, error)
	Redact(context.Context, uuid.UUID, string, v1.RedactMessageRequest) (v1.MessageRecord, []domainchat.Event, error)
	Reaction(context.Context, uuid.UUID, string, v1.SetReactionRequest) (v1.ReactionRecord, []domainchat.Event, error)
	ReadReceipt(context.Context, uuid.UUID, v1.UpdateReadReceiptRequest) (v1.ReadReceipt, []domainchat.Event, error)
	UpdatePrivacy(context.Context, uuid.UUID, *bool, *bool, *bool) error
	CanControl(context.Context, uuid.UUID, uuid.UUID, bool) error
	EphemeralAudience(context.Context, uuid.UUID, string) ([]FederationEphemeralRecipient, error)
	LocalMedia(context.Context, string) (FederationMediaFile, error)
	RemoteMedia(context.Context, uuid.UUID, uuid.UUID) ([]v1.MediaItem, error)
	ShadowAvatarMedia(context.Context, uuid.UUID, string) (string, error)
	RichAction(context.Context, uuid.UUID, uuid.UUID, FederationRichAction) ([]domainchat.Event, error)
	Poll(context.Context, uuid.UUID, uuid.UUID) (*FederationPoll, error)
}

type FederationError struct {
	Status int
	Code   v1.ErrorCode
}

func (e FederationError) Error() string { return string(e.Code) }

func FederationStatus(err error) (int, v1.ErrorDetail) {
	var known FederationError
	if errors.As(err, &known) {
		return known.Status, v1.ErrorDetail{Code: known.Code, Message: known.Error()}
	}
	return http.StatusInternalServerError, v1.ErrorDetail{Code: v1.ErrorCodeInternalError, Message: "federation storage unavailable", Retryable: true}
}

func (s *Service) WithFederationRoom(lookup func(context.Context, uuid.UUID) (v1.Room, error)) {
	s.federationRoom = lookup
}

func (s *Service) requireWritableFederationRoom(ctx context.Context, id shared.ID) error {
	if s.federationRoom == nil {
		return nil
	}
	room, err := s.federationRoom(ctx, id.UUID())
	if err == nil && room.ReadOnly {
		return shared.Conflict("联邦房间已归档")
	}
	return err
}

// PublishFederatedEvents fans out committed adapter writes through the normal chat event stream.
//
// Bots are only woken by mentions; the observer sees every message so that it can follow the conversation.
func (s *Service) PublishFederatedEvents(ctx context.Context, events []domainchat.Event) {
	s.notifyEvents(ctx, events)
	if s.bots == nil && s.observer == nil {
		return
	}
	seen := make(map[shared.ID]bool)
	for _, event := range events {
		called := event.Type == domainchat.EventMessageCreated && event.Payload["mentions"] != nil
		switch event.Type {
		case domainchat.EventMessageCreated, domainchat.EventMessageUpdated, domainchat.EventMessageDeleted:
		default:
			continue
		}
		if s.observer == nil && !called {
			continue
		}
		room, roomErr := eventConversationID(event)
		raw, _ := event.Payload["message_id"].(string)
		messageID, messageErr := shared.ParseID(raw)
		if roomErr != nil || messageErr != nil || seen[messageID] {
			continue
		}
		seen[messageID] = true
		if event.Type == domainchat.EventMessageDeleted {
			s.observer.MessageRemoved(room, messageID)
			continue
		}
		conversation, err := s.repo.FindByIDForMember(ctx, room, event.UserID)
		if err != nil {
			continue
		}
		message, err := s.repo.FindMessage(ctx, room, messageID)
		if err != nil || message.DeletedAt() != nil {
			continue
		}
		if called {
			mentioned, _ := parseMentionTokens(message.Content())
			s.dispatchBotMessage(ctx, conversation, message, mentioned)
			continue
		}
		dto, err := s.messageDTO(ctx, message, message.SenderID())
		if err != nil {
			log.Warn().Err(err).Str("message_id", messageID.String()).Msg("跨站消息快照组装失败")
			continue
		}
		s.observer.MessageSaved(conversation, dto, nil, event.Type == domainchat.EventMessageUpdated)
	}
}
