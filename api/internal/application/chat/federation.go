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
	domainuser "violet-api/internal/domain/user"
)

// FederatedLocalUser 在 kizuna v1.LocalUser 基础上附带站点身份徽标，线协议与 kizuna badges 扩展字段一致。
type FederatedLocalUser struct {
	v1.LocalUser
	Badges []domainuser.SiteBadge `json:"badges,omitempty"`
}

// FederatedShadowUser 在 kizuna v1.ShadowUser 基础上附带站点身份徽标。
type FederatedShadowUser struct {
	v1.ShadowUser
	Badges []domainuser.SiteBadge `json:"badges,omitempty"`
}

// FederatedShadowUserListResponse 是携带站点身份徽标的影子用户分页响应。
type FederatedShadowUserListResponse struct {
	Items      []FederatedShadowUser `json:"items"`
	NextCursor string                `json:"next_cursor"`
	HasMore    bool                  `json:"has_more"`
}

// FederatedUpsertShadowRequest 是边车传入站点身份徽标时的影子用户写入载荷。
type FederatedUpsertShadowRequest struct {
	v1.UpsertShadowUserRequest
	Badges []domainuser.SiteBadge `json:"badges,omitempty"`
}

// FederationBadgeStore 由 GORM 联邦仓储实现的可选扩展接口，用于在适配器接口读写站点身份徽标。
type FederationBadgeStore interface {
	UpsertShadowWithBadges(context.Context, FederatedUpsertShadowRequest) (FederatedShadowUser, []domainchat.Event, error)
	ShadowWithBadges(context.Context, string) (FederatedShadowUser, error)
	ListShadowsWithBadges(context.Context, string, int) (FederatedShadowUserListResponse, error)
	AnonymizeShadowWithBadges(context.Context, string, v1.AnonymizeShadowUserRequest) (FederatedShadowUser, []domainchat.Event, error)
	LocalUserWithBadges(context.Context, uuid.UUID) (FederatedLocalUser, error)
}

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
	// EphemeralAudience 返回瞬态事件在本站的接收人。draft 是草稿的事务 ID，正式消息已经到达时不再有接收人。
	EphemeralAudience(ctx context.Context, room uuid.UUID, sender, draft string) ([]FederationEphemeralRecipient, error)
	LocalMedia(context.Context, string) (FederationMediaFile, error)
	RemoteMedia(context.Context, uuid.UUID, uuid.UUID) ([]v1.MediaItem, error)
	ShadowAvatarMedia(context.Context, uuid.UUID, string) (string, error)
	RichAction(context.Context, uuid.UUID, uuid.UUID, FederationRichAction) ([]domainchat.Event, error)
	Poll(context.Context, uuid.UUID, uuid.UUID) (*FederationPoll, error)
	// Card 返回消息里的机器人卡片；不是卡片时返回 nil。
	Card(context.Context, uuid.UUID, uuid.UUID) (*FederationCard, error)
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
// The observer sees every message, mentioned or not, so that it can follow the conversation.
func (s *Service) PublishFederatedEvents(ctx context.Context, events []domainchat.Event) {
	s.notifyEvents(ctx, events)
	if s.observer == nil {
		return
	}
	seen := make(map[shared.ID]bool)
	seenModeration := make(map[string]bool)
	for _, event := range events {
		if event.Type == domainchat.EventMemberChanged {
			action, _ := event.Payload["moderation_action"].(string)
			fedEventID, _ := event.Payload["event_federation_id"].(string)
			if (action == "mute" || action == "kick") && fedEventID != "" && !seenModeration[fedEventID] {
				room, roomErr := eventConversationID(event)
				rawTarget, _ := event.Payload["user_id"].(string)
				targetID, targetErr := shared.ParseID(rawTarget)
				if roomErr == nil && targetErr == nil {
					seenModeration[fedEventID] = true
					actorFedID, _ := event.Payload["actor_federation_id"].(string)
					reason, _ := event.Payload["reason"].(string)
					var targetName string
					if u, err := s.users.FindByID(ctx, targetID); err == nil && u != nil {
						targetName = userToDTO(u).DisplayName
					}
					var convName string
					if conv, err := s.repo.FindByIDForMember(ctx, room, event.UserID); err == nil && conv != nil {
						convName = conv.Title()
					}
					s.notifyMemberModerated(MemberModerationEvent{
						EventID:           fedEventID,
						Action:            action,
						ConversationID:    room,
						ConversationName:  convName,
						TargetUserID:      targetID,
						TargetName:        targetName,
						ActorFederationID: actorFedID,
						Reason:            reason,
						OccurredAt:        s.now().UTC(),
					})
				}
			}
			continue
		}
		switch event.Type {
		case domainchat.EventMessageCreated, domainchat.EventMessageUpdated, domainchat.EventMessageDeleted:
		default:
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
		dto, err := s.messageDTO(ctx, message, message.SenderID())
		if err != nil {
			log.Warn().Err(err).Str("message_id", messageID.String()).Msg("跨站消息快照组装失败")
			continue
		}
		var mentioned []shared.ID
		if event.Type == domainchat.EventMessageCreated && event.Payload["mentions"] != nil {
			mentioned, _ = parseMentionTokens(message.Content())
		}
		s.observer.MessageSaved(conversation, dto, mentioned, event.Type == domainchat.EventMessageUpdated)
	}
}
