package chat

import (
	"strconv"
	"testing"

	"github.com/rs/zerolog"
	"github.com/stretchr/testify/require"
	domainshared "violet-api/internal/domain/shared"
)

// 积压满时断开连接，已收到的事件必须连续：中间缺一条，续传位置就会越过它。
func TestConnectionManagerClosesOverflowingConnection(t *testing.T) {
	manager := NewConnectionManager(zerolog.Nop())
	userID := domainshared.NewID()
	slow, cleanupSlow := manager.Register(userID)
	for i := 1; i <= 300; i++ {
		manager.Push(userID, EventDTO{ID: strconv.Itoa(i)})
	}
	next := 1
	for event := range slow {
		require.Equal(t, strconv.Itoa(next), event.ID)
		next++
	}
	require.Equal(t, 257, next)

	fresh, cleanupFresh := manager.Register(userID)
	cleanupSlow()
	require.True(t, manager.IsOnline(userID))
	manager.Push(userID, EventDTO{ID: "301"})
	require.Equal(t, "301", (<-fresh).ID)
	cleanupFresh()
	require.False(t, manager.IsOnline(userID))
}
