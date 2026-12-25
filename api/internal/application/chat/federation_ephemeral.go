package chat

import (
	"context"
	"regexp"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"

	appshared "violet-api/internal/application/shared"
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
	// 以下只用于草稿。TxnID 与正式消息的事务 ID 相同，对方据此把草稿换成消息。
	TxnID     string `json:"txn_id,omitempty"`
	Rev       int64  `json:"rev,omitempty"`
	Body      string `json:"body,omitempty"`
	Cancelled bool   `json:"cancelled,omitempty"`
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
		} else if in.Kind == v1.EphemeralKindDraft {
			event.Type = string(domainchat.EventMessageDraft)
			data["conversation_id"] = room.String()
			data["txn_id"] = in.TxnID
			data["rev"] = in.Rev
			data["cancelled"] = in.Cancelled
			data["ttl_ms"] = boundedEphemeralTTL(in.TTLMS, draftTTL.Milliseconds())
			if !in.Cancelled {
				data["content"] = SanitizeFederationText(in.Body)
			}
		} else {
			event.Type = string(domainchat.EventPresenceUpdated)
			data["online"] = in.Active
			data["ttl_ms"] = boundedEphemeralTTL(in.TTLMS, 90000)
		}
		event.Data = data
		s.notifier.Push(shared.IDFromUUID(recipient.UserID), event)
	}
}

// draftTTL 是草稿没有更新时的保留时长，要长过机器人查资料时的停顿。
const draftTTL = time.Minute

// sendFederatedDraft 把正在生成的回复发给其他站点，尽力而为。写完的正文走正常的消息同步，这里只负责中途的内容和提前结束。
func (s *Service) sendFederatedDraft(ctx context.Context, message *domainchat.Message) {
	reply := message.BotReply()
	completed := reply.Status() == domainchat.BotReplyCompleted && message.Content() != ""
	if s.federationEphemeral == nil || s.federationRoom == nil || completed {
		return
	}
	room, err := s.federationRoom(ctx, message.ConversationID().UUID())
	if err != nil || !room.Federated || room.ReadOnly {
		return
	}
	out := FederationEphemeral{
		RoomID: message.ConversationID().String(), UserID: message.SenderID().String(), Kind: v1.EphemeralKindDraft, Active: true,
		TTLMS: draftTTL.Milliseconds(), TxnID: message.ID().String(), Rev: reply.Revision(),
	}
	switch {
	case reply.Settled():
		out.Active, out.Cancelled = false, true
	case message.Content() == "":
		// 还没有正文，对方显示为正在输入。
		out = FederationEphemeral{RoomID: out.RoomID, UserID: out.UserID, Kind: v1.EphemeralKindTyping, Active: true, TTLMS: 6000}
	default:
		names, err := s.resolveMentions(ctx, message.Content())
		if err != nil {
			return
		}
		out.Body = plainDraft(humanizeMentionTokens(message.Content(), names))
	}
	// 边车没有响应时不能拖住本站的回复。乱序到达由修订号处理。
	go s.federationEphemeral(context.WithoutCancel(ctx), out)
}

// plainDraft 把只在本站有意义的表情和图片占位符换成名称。
func plainDraft(content string) string {
	content = inlineDraftImage.ReplaceAllString(content, "[图片]")
	return customEmojiBodyPattern.ReplaceAllStringFunc(content, func(token string) string {
		if _, ok := appshared.ParseCustomEmojiToken(token[1 : len(token)-1]); ok {
			return token[:strings.LastIndex(token, ":")] + "]"
		}
		return token
	})
}

var inlineDraftImage = regexp.MustCompile(`!\[img:[^\]]+\]`)

// SanitizeFederationText 避免对方的文字被当成本站的提及、自定义表情或内联图片。
func SanitizeFederationText(body string) string {
	return strings.NewReplacer("@(", "@（", "![img:", "［图片：", "[", "［").Replace(body)
}

func boundedEphemeralTTL(ttl, maximum int64) int64 {
	if ttl <= 0 || ttl > maximum {
		return maximum
	}
	return ttl
}
