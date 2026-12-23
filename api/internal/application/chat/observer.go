package chat

import (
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

// WithMessageObserver 注入消息观察者。
func (s *Service) WithMessageObserver(observer MessageObserver) *Service {
	s.observer = observer
	return s
}
