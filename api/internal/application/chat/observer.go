package chat

import (
	"time"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

// MessageObserver 接收所有会话的消息变化，供进程内的站内助手使用。
//
// 实现必须立即返回，不能影响发送、编辑和删除的结果；是否有权使用某个会话的消息由实现判断。
type MessageObserver interface {
	// MessageSaved 新消息或编辑后的消息，edited 区分两者。mentioned 只在新消息时提供。
	MessageSaved(conversation *domainchat.Conversation, message MessageDTO, mentioned []domainshared.ID, edited bool)
	MessageRemoved(conversationID, messageID domainshared.ID)
}

// MemberModerationEvent 描述一次真实落库的成员禁言或踢出事件（本地与联邦镜像共用）。
type MemberModerationEvent struct {
	// EventID 事件唯一标识；联邦事件为持有方定序的联邦事件 ID，本地事件为新生成的 UUID。
	EventID string
	// Action 取值 "mute" 或 "kick"。
	Action            string
	ConversationID    domainshared.ID
	ConversationName  string
	TargetUserID      domainshared.ID
	TargetName        string
	ActorUserID       domainshared.ID
	ActorFederationID string
	Reason            string
	OccurredAt        time.Time
}

// MemberModerationObserver 是 MessageObserver 的可选扩展接口，接收成员被禁言或移出事件。
// 实现必须非阻塞。
type MemberModerationObserver interface {
	MemberModerated(event MemberModerationEvent)
}

// MessageReactionEvent 描述一次消息表情回应变化。
type MessageReactionEvent struct {
	EventID          string
	ConversationID   domainshared.ID
	ConversationName string
	MessageID        domainshared.ID
	MessageSenderID  domainshared.ID
	MessageText      string
	EmojiID          int32
	ActorUserID      domainshared.ID
	Removed          bool
	OccurredAt       time.Time
}

// MessageReactionObserver 是 MessageObserver 的可选扩展接口，接收消息表情回应变化事件。
// 实现必须非阻塞。
type MessageReactionObserver interface {
	MessageReactionChanged(event MessageReactionEvent)
}

// WithMessageObserver 注入消息观察者。
func (s *Service) WithMessageObserver(observer MessageObserver) *Service {
	s.observer = observer
	return s
}

func (s *Service) notifyMemberModerated(event MemberModerationEvent) {
	if s.observer == nil {
		return
	}
	if obs, ok := s.observer.(MemberModerationObserver); ok {
		obs.MemberModerated(event)
	}
}

func (s *Service) notifyMessageReactionChanged(event MessageReactionEvent) {
	if s.observer == nil {
		return
	}
	if obs, ok := s.observer.(MessageReactionObserver); ok {
		obs.MessageReactionChanged(event)
	}
}

// tellObserver 把新写入或编辑后的消息交给观察者；收藏只属于本人，不交给任何人。
func (s *Service) tellObserver(conversation *domainchat.Conversation, message MessageDTO, mentioned []domainshared.ID, edited bool) {
	if s.observer == nil || conversation.Kind() == domainchat.ConversationSaved {
		return
	}
	s.observer.MessageSaved(conversation, message, mentioned, edited)
}
