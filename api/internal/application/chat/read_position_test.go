package chat

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

// 阅读位置对全部成员可见：读过的带水位，从未读过的只有用户资料。
func TestListReadPositions(t *testing.T) {
	now := time.Date(2026, 12, 30, 12, 0, 0, 0, time.UTC)
	conversationID, viewer, other := domainshared.NewID(), domainshared.NewID(), domainshared.NewID()
	message, err := domainchat.NewTextMessage(conversationID, viewer, "你好", "rp-1", now.Add(-time.Minute), nil)
	require.NoError(t, err)
	createdAt, readAt := message.CreatedAt(), now
	repo := &receiptChatRepo{
		conversation: domainchat.ReconstructConversation(conversationID, viewer, domainchat.ConversationRoom, "房间", nil, now, now),
		states: []domainchat.MemberReadState{
			{UserID: viewer, LastMessageID: messageIDPtr(message), LastReadAt: &createdAt, ReadAt: &readAt},
			{UserID: other},
		},
	}
	svc, _ := newReceiptService(now, repo, map[domainshared.ID]*domainuser.User{
		viewer: newReplyUser(viewer, "viewer"), other: newReplyUser(other, "other"),
	})

	positions, err := svc.ListReadPositions(context.Background(), other, conversationID)
	require.NoError(t, err)
	byUser := map[string]ReadPositionDTO{}
	for _, position := range positions {
		byUser[position.User.ID] = position
	}
	require.Len(t, byUser, 2)
	require.Equal(t, message.ID().String(), byUser[viewer.String()].LastMessageID)
	require.Equal(t, createdAt.Format(time.RFC3339Nano), byUser[viewer.String()].LastMessageAt)
	require.Equal(t, readAt.Format(time.RFC3339Nano), byUser[viewer.String()].ReadAt)
	require.Empty(t, byUser[other.String()].LastMessageID)
	require.Empty(t, byUser[other.String()].LastMessageAt)

	repo.conversation = nil
	_, err = svc.ListReadPositions(context.Background(), other, conversationID)
	require.ErrorIs(t, err, domainchat.ErrConversationNotFound)
}
