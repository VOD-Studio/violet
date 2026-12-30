package chat

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
)

func TestConversation_SetRules(t *testing.T) {
	room, err := NewConversation(ConversationRoom, shared.NewID(), "湖边", time.Now())
	require.NoError(t, err)
	require.NoError(t, room.SetRules(RoomRules{OnlyAdminsSpeak: true, SlowModeSeconds: 60}))
	assert.Equal(t, 60, room.Rules().SlowModeSeconds)
	assert.Error(t, room.SetRules(RoomRules{SlowModeSeconds: 7}))

	channel, err := NewConversation(ConversationChannel, shared.NewID(), "大厅", time.Now())
	require.NoError(t, err)
	assert.Error(t, channel.SetRules(RoomRules{JoinApproval: true}))
}

func TestNewMessageReport(t *testing.T) {
	now := time.Now()
	sender, reporter := shared.NewID(), shared.NewID()
	message, err := NewTextMessage(shared.NewID(), sender, "加我看片", "k", now, nil)
	require.NoError(t, err)
	report, err := NewMessageReport(message, reporter, " 广告或骗钱 ", now)
	require.NoError(t, err)
	assert.Equal(t, "广告或骗钱", report.Reason)
	_, err = NewMessageReport(message, reporter, " ", now)
	assert.Error(t, err)
	_, err = NewMessageReport(message, sender, "骂人", now)
	assert.Error(t, err, "不能举报自己")
	require.NoError(t, message.Delete(sender, now))
	_, err = NewMessageReport(message, reporter, "骂人", now)
	assert.Error(t, err, "已删除的不能举报")
}
