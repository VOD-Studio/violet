package chat

import (
	"context"
	"errors"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

func joinRemoteBot(t *testing.T, svc *Service, room domainshared.ID, federationID string) domainshared.ID {
	t.Helper()
	id := domainshared.NewID()
	email, err := domainuser.ParseEmail("shadow+" + id.String() + "@" + domainuser.ShadowUserEmailDomain)
	require.NoError(t, err)
	name, err := domainuser.ParseUsername("remote")
	require.NoError(t, err)
	svc.users.(*fakeUserStore).users[id] = domainuser.NewUser(id, email, name, domainuser.PasswordHash{}).WithFederationIdentity(federationID, true)
	member, err := domainchat.NewMember(room, id, domainchat.MemberMember, svc.now())
	require.NoError(t, err)
	repo := svc.repo.(*speakingRepo)
	repo.members = append(repo.members, member)
	return id
}

func TestListBotCommandsAcrossSites(t *testing.T) {
	svc, owner, guest, bot, room := newSpeakingFixture(t)
	remote := joinRemoteBot(t, svc, room, "mofu@site-b.example")
	joinRemoteBot(t, svc, room, "broken@site-c.example")
	localCalls, remoteCalls := 0, 0
	svc.WithLocalBotCommands(func(_ context.Context, _ *domainchat.Conversation, asked, viewer *domainuser.User) ([]BotCommand, error) {
		localCalls++
		assert.Equal(t, bot, asked.GetID())
		list := []BotCommand{{Name: "roll", Source: "百宝箱"}}
		if viewer != nil && viewer.GetID().Equal(owner) {
			list = append(list, BotCommand{Name: "reset", Admin: true})
		}
		return list, nil
	})
	svc.WithFederatedBotCommands(func(_ context.Context, _ domainshared.ID, federationID string) ([]BotCommand, error) {
		if federationID != "mofu@site-b.example" {
			return nil, errors.New("对方没有答复")
		}
		remoteCalls++
		return []BotCommand{{Name: "weather"}}, nil
	})

	for range 2 {
		list, err := svc.ListBotCommands(t.Context(), owner, room)
		require.NoError(t, err)
		require.Len(t, list, 2, "没有答复的机器人不影响其他的")
		assert.Equal(t, bot.String(), list[0].Bot.ID)
		assert.Len(t, list[0].Commands, 2)
		assert.Equal(t, remote.String(), list[1].Bot.ID)
		assert.Equal(t, "weather", list[1].Commands[0].Name)
	}
	list, err := svc.ListBotCommands(t.Context(), guest, room)
	require.NoError(t, err)
	assert.Len(t, list[0].Commands, 1, "普通成员看不到管理命令")
	assert.Equal(t, 2, localCalls, "同一个人短时间内只查一次")
	assert.Equal(t, 1, remoteCalls, "其他站点的结果给所有人共用")
}

func TestListBotCommandsSkipsSilencedBot(t *testing.T) {
	svc, owner, _, bot, room := newSpeakingFixture(t)
	svc.WithLocalBotCommands(func(context.Context, *domainchat.Conversation, *domainuser.User, *domainuser.User) ([]BotCommand, error) {
		return []BotCommand{{Name: "roll"}}, nil
	})
	require.NoError(t, svc.repo.SetMemberSilenced(t.Context(), room, bot, true))
	list, err := svc.ListBotCommands(t.Context(), owner, room)
	require.NoError(t, err)
	assert.Empty(t, list)
}

func TestPublicBotCommandsHidesAdminOnes(t *testing.T) {
	svc, _, guest, bot, room := newSpeakingFixture(t)
	svc.WithLocalBotCommands(func(_ context.Context, _ *domainchat.Conversation, _, viewer *domainuser.User) ([]BotCommand, error) {
		assert.Nil(t, viewer)
		return []BotCommand{{Name: "roll"}, {Name: "reset", Admin: true}}, nil
	})
	list, err := svc.PublicBotCommands(t.Context(), bot, room)
	require.NoError(t, err)
	assert.Equal(t, []BotCommand{{Name: "roll"}}, list)
	list, err = svc.PublicBotCommands(t.Context(), guest, room)
	require.NoError(t, err)
	assert.Equal(t, []BotCommand{}, list, "真人没有命令")
}
