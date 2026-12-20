package chat

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
)

func TestNewChannelValidatesProfile(t *testing.T) {
	now := time.Now()
	c, err := NewChannel(shared.NewID(), "  大厅 ", " 随便聊 ", now)
	require.NoError(t, err)
	assert.Equal(t, ConversationChannel, c.Kind())
	assert.True(t, c.Kind().IsGroup())
	assert.Equal(t, "大厅", c.Title())
	assert.Equal(t, "随便聊", c.Description())
	assert.False(t, c.IsArchived())

	_, err = NewChannel(shared.NewID(), "", "", now)
	require.Error(t, err)
	_, err = NewChannel(shared.NewID(), "大厅", strings.Repeat("字", MaxChannelDescriptionLength+1), now)
	require.Error(t, err)
}

func TestChannelArchiveAndProfile(t *testing.T) {
	now := time.Now()
	c, err := NewChannel(shared.NewID(), "大厅", "", now)
	require.NoError(t, err)

	require.NoError(t, c.SetArchived(true, now))
	first := c.ArchivedAt()
	require.NotNil(t, first)
	require.NoError(t, c.SetArchived(true, now.Add(time.Hour)))
	assert.Equal(t, first, c.ArchivedAt(), "重复归档保留最初的时间")
	require.NoError(t, c.SetArchived(false, now))
	assert.Nil(t, c.ArchivedAt())

	require.NoError(t, c.UpdateChannelProfile("公告", "只发通知", now))
	assert.Equal(t, "公告", c.Title())
	require.Error(t, c.UpdateChannelProfile(" ", "", now))

	room, err := NewConversation(ConversationRoom, shared.NewID(), "房间", now)
	require.NoError(t, err)
	require.Error(t, room.SetArchived(true, now))
	require.Error(t, room.UpdateChannelProfile("x", "", now))
}
