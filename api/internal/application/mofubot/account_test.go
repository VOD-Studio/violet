package mofubot

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainuser "violet-api/internal/domain/user"
)

func TestAccount(t *testing.T) {
	site := &roomSite{}
	rooms := NewRooms(&fakeBot{}, "mofu", RoomPorts{Accounts: site, Users: site, Members: site, Chat: site})
	account, err := rooms.Account(t.Context())
	require.NoError(t, err)
	assert.Equal(t, Account{Username: "mofu", Name: "Mofu", Enabled: true}, account, "第一次读取时创建账号")
	bots, err := rooms.ChannelBots(t.Context())
	require.NoError(t, err)
	require.Len(t, bots, 1)
	assert.Equal(t, "Mofu", bots[0].Name)

	name, off := "墨芙", false
	account, err = rooms.UpdateAccount(t.Context(), AccountInput{Name: &name, Enabled: &off})
	require.NoError(t, err)
	assert.Equal(t, Account{Username: "mofu", Name: "墨芙"}, account)
	bots, err = rooms.ChannelBots(t.Context())
	require.NoError(t, err)
	assert.Empty(t, bots, "停用后不能加进频道")
}

// 账号被吊销后只剩下保存历史消息的用户，管理员重新保存时继续使用它。
func TestAccountRevoked(t *testing.T) {
	site := &roomSite{users: []*domainuser.User{roomUser(t, "mofu", "墨芙", true)}}
	rooms := NewRooms(&fakeBot{}, "mofu", RoomPorts{Accounts: site, Users: site, Members: site, Chat: site})
	account, err := rooms.Account(t.Context())
	require.NoError(t, err)
	assert.Equal(t, Account{Username: "mofu", Name: "墨芙"}, account)
	assert.Nil(t, site.bot, "读取时不重新启用")

	on := true
	account, err = rooms.UpdateAccount(t.Context(), AccountInput{Enabled: &on})
	require.NoError(t, err)
	assert.Equal(t, Account{Username: "mofu", Name: "墨芙", Enabled: true}, account)
}
