package chat

import (
	"context"
	"time"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

// ReadPositionDTO 会话成员的阅读位置；从未读过的成员只有 User。
//
// 某条消息是否被读过由调用方推导：消息创建时间早于 LastMessageAt，或两者相同且消息 ID 不大于 LastMessageID。
type ReadPositionDTO struct {
	User UserDTO `json:"user"`
	// LastMessageID 最后读到的消息 ID。
	LastMessageID string `json:"last_message_id,omitempty"`
	// LastMessageAt 最后读到的消息的创建时间（RFC3339Nano）。
	LastMessageAt string `json:"last_message_at,omitempty"`
	// ReadAt 最近一次标记阅读的时间（RFC3339Nano）。
	ReadAt string `json:"read_at,omitempty"`
}

// ListReadPositions 列出会话全部有效成员的阅读位置，仅成员可见。
func (s *Service) ListReadPositions(ctx context.Context, userID, conversationID domainshared.ID) ([]ReadPositionDTO, error) {
	conversation, err := s.readableConversation(ctx, conversationID, userID)
	if err != nil {
		return nil, err
	}
	if conversation.Removal() != nil {
		return []ReadPositionDTO{}, nil
	}
	states, err := s.repo.ListMemberReadStates(ctx, conversationID)
	if err != nil {
		return nil, err
	}
	ids := make([]domainshared.ID, 0, len(states))
	for _, state := range states {
		ids = append(ids, state.UserID)
	}
	users, err := s.users.FindByIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	stateByUser := make(map[domainshared.ID]domainchat.MemberReadState, len(states))
	for _, state := range states {
		stateByUser[state.UserID] = state
	}
	out := make([]ReadPositionDTO, 0, len(users))
	for _, user := range users {
		dto := ReadPositionDTO{User: userToDTO(user)}
		state := stateByUser[user.GetID()]
		if state.LastMessageID != nil && state.LastReadAt != nil {
			dto.LastMessageID = state.LastMessageID.String()
			dto.LastMessageAt = state.LastReadAt.Format(time.RFC3339Nano)
			if state.ReadAt != nil {
				dto.ReadAt = state.ReadAt.Format(time.RFC3339Nano)
			}
		}
		out = append(out, dto)
	}
	return out, nil
}
