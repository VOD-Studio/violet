package gorm

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	appshared "violet-api/internal/application/shared"
	"violet-api/internal/domain/chat"
	domainnotification "violet-api/internal/domain/notification"
	"violet-api/internal/domain/shared"
)

type recordingChatNotifier struct{ pushed map[shared.ID][]string }

func (n *recordingChatNotifier) Push(userID shared.ID, event appchat.EventDTO) {
	if n.pushed == nil {
		n.pushed = map[shared.ID][]string{}
	}
	n.pushed[userID] = append(n.pushed[userID], event.Type)
}

func TestChatChannelIntegration_BrowsePreviewJoinArchive(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	admin, reader, other := preseedAuthor(t, db), preseedAuthor(t, db), preseedAuthor(t, db)
	repo := NewChatRepository(db)
	notifier := &recordingChatNotifier{}
	svc := appchat.NewService(repo, NewUserRepository(db), nil, notifier, appchat.NoopPushSender{}, "", time.Now, nil, nil, nil, nil).
		WithChannels(repo)

	lobby, err := svc.CreateChannel(ctx, admin, appchat.ChannelInput{Title: " 大厅 ", Description: "随便聊"})
	require.NoError(t, err)
	assert.Equal(t, "大厅", lobby.Title)
	assert.Zero(t, lobby.MemberCount, "站长建频道不自动加入")
	lobbyID, _ := shared.ParseID(lobby.ID)

	// 先有人加入并发言，供未加入的用户预览。
	_, err = svc.JoinChannel(ctx, other, lobbyID)
	require.NoError(t, err)
	_, err = svc.SendMessage(ctx, appchat.SendMessageInput{
		UserID: other, ConversationID: lobbyID, Type: chat.MessageText, Content: "大家好", IdempotencyKey: "hello-1",
	})
	require.NoError(t, err)

	list, err := svc.ListChannels(ctx, reader)
	require.NoError(t, err)
	require.Len(t, list, 1)
	assert.False(t, list[0].Joined)
	assert.Equal(t, 1, list[0].MemberCount)

	preview, err := svc.PreviewChannelMessages(ctx, reader, lobbyID)
	require.NoError(t, err)
	require.Len(t, preview.Items, 2, "加入的系统消息与发言")
	assert.Equal(t, "大家好", preview.Items[0].Content)
	assert.Contains(t, preview.Items[1].Content, "加入了频道")

	// 没加入不能发消息，也读不到会话。
	_, err = svc.SendMessage(ctx, appchat.SendMessageInput{
		UserID: reader, ConversationID: lobbyID, Type: chat.MessageText, Content: "插话", IdempotencyKey: "x-1",
	})
	require.ErrorIs(t, err, chat.ErrConversationNotFound)

	joined, err := svc.JoinChannel(ctx, reader, lobbyID)
	require.NoError(t, err)
	assert.Equal(t, "channel", joined.Kind)
	assert.Equal(t, "随便聊", joined.Description)
	assert.Contains(t, notifier.pushed[reader], string(chat.EventConversationCreated))
	assert.Contains(t, notifier.pushed[other], string(chat.EventMemberChanged))
	_, err = svc.JoinChannel(ctx, reader, lobbyID)
	require.NoError(t, err, "重复加入幂等")

	conversations, err := svc.ListConversations(ctx, reader, "", 20)
	require.NoError(t, err)
	require.Len(t, conversations.Items, 1)

	// 频道的成员与名称由站长管理，房间接口不能改。
	err = svc.InviteMember(ctx, reader, lobbyID, admin)
	require.ErrorIs(t, err, chat.ErrChannelManaged)
	_, err = svc.RenameConversation(ctx, appchat.RenameConversationInput{UserID: reader, ConversationID: lobbyID, Title: "改名"})
	require.ErrorIs(t, err, chat.ErrChannelManaged)

	require.NoError(t, svc.SetConversationMuted(ctx, reader, lobbyID, true))
	list, err = svc.ListChannels(ctx, reader)
	require.NoError(t, err)
	assert.True(t, list[0].Joined)
	assert.True(t, list[0].Muted)

	// 退出后不再在会话列表里，频道本身保留。
	require.NoError(t, svc.LeaveConversation(ctx, reader, lobbyID))
	conversations, err = svc.ListConversations(ctx, reader, "", 20)
	require.NoError(t, err)
	assert.Empty(t, conversations.Items)
	list, err = svc.ListChannels(ctx, reader)
	require.NoError(t, err)
	require.Len(t, list, 1)

	// 归档后不能加入或发言，目录里也看不到；后台仍列出。
	before := len(notifier.pushed[other])
	updated, err := svc.UpdateChannel(ctx, lobbyID, appchat.ChannelInput{Title: "公告大厅", Description: ""})
	require.NoError(t, err)
	assert.Equal(t, "公告大厅", updated.Title)
	require.Greater(t, len(notifier.pushed[other]), before, "改名后在场成员收到刷新通知")
	assert.Equal(t, string(chat.EventMemberChanged), notifier.pushed[other][len(notifier.pushed[other])-1])
	archived, err := svc.SetChannelArchived(ctx, lobbyID, true)
	require.NoError(t, err)
	require.NotNil(t, archived.ArchivedAt)
	_, err = svc.JoinChannel(ctx, reader, lobbyID)
	require.ErrorIs(t, err, chat.ErrChannelArchived)
	_, err = svc.SendMessage(ctx, appchat.SendMessageInput{
		UserID: other, ConversationID: lobbyID, Type: chat.MessageText, Content: "还能说吗", IdempotencyKey: "hello-2",
	})
	require.ErrorIs(t, err, chat.ErrChannelArchived)
	list, err = svc.ListChannels(ctx, reader)
	require.NoError(t, err)
	assert.Empty(t, list)
	memberList, err := svc.ListChannels(ctx, other)
	require.NoError(t, err)
	require.Len(t, memberList, 1, "已加入的成员在目录里仍能找到归档频道")
	assert.True(t, memberList[0].Joined)
	assert.NotNil(t, memberList[0].ArchivedAt)
	_, err = svc.PreviewChannelMessages(ctx, reader, lobbyID)
	require.ErrorIs(t, err, chat.ErrConversationNotFound, "归档频道只对成员可见")
	_, err = svc.PreviewChannelMessages(ctx, other, lobbyID)
	require.NoError(t, err)
	adminList, err := svc.AdminListChannels(ctx)
	require.NoError(t, err)
	require.Len(t, adminList, 1)

	_, err = svc.SetChannelArchived(ctx, lobbyID, false)
	require.NoError(t, err)
	_, err = svc.JoinChannel(ctx, reader, lobbyID)
	require.NoError(t, err)
}

// 选了不存在的 Bot 时整次创建失败，不留下频道，重试也不会建出重复的。
func TestChatChannelIntegration_CreateWithStaleBotLeavesNoChannel(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	admin := preseedAuthor(t, db)
	repo := NewChatRepository(db)
	svc := appchat.NewService(repo, NewUserRepository(db), nil, &recordingChatNotifier{}, appchat.NoopPushSender{}, "", time.Now, nil, nil, nil, nil).
		WithChannels(repo).
		WithBotRepository(NewBotRepository(db, nil))

	_, err := svc.CreateChannel(ctx, admin, appchat.ChannelInput{Title: "大厅", BotIDs: []shared.ID{shared.NewID()}})
	require.Error(t, err)
	channels, err := svc.AdminListChannels(ctx)
	require.NoError(t, err)
	assert.Empty(t, channels, "Bot 校验失败时频道不落库")

	lobby, err := svc.CreateChannel(ctx, admin, appchat.ChannelInput{Title: "大厅"})
	require.NoError(t, err)
	lobbyID, _ := shared.ParseID(lobby.ID)
	_, err = svc.UpdateChannel(ctx, lobbyID, appchat.ChannelInput{Title: "新名字", BotIDs: []shared.ID{shared.NewID()}})
	require.Error(t, err)
	channels, err = svc.AdminListChannels(ctx)
	require.NoError(t, err)
	require.Len(t, channels, 1)
	assert.Equal(t, "大厅", channels[0].Title, "Bot 校验失败时名称也不改")
}

type channelMentionBus struct {
	appshared.NoopEventBus
	mentions []chat.ChannelMentioned
}

func (b *channelMentionBus) Publish(_ context.Context, events []shared.DomainEvent) error {
	for _, e := range events {
		if m, ok := e.(chat.ChannelMentioned); ok {
			b.mentions = append(b.mentions, m)
		}
	}
	return nil
}

// 频道里点名提及的人各收一条铃铛通知（不提及自己）；普通发言不进铃铛。
func TestChatChannelIntegration_MentionGoesToBell(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	admin, speaker, target := preseedAuthor(t, db), preseedAuthor(t, db), preseedAuthor(t, db)
	repo := NewChatRepository(db)
	bus := &channelMentionBus{}
	svc := appchat.NewService(repo, NewUserRepository(db), nil, &recordingChatNotifier{}, appchat.NoopPushSender{}, "", time.Now, bus, nil, nil, nil).
		WithChannels(repo)

	lobby, err := svc.CreateChannel(ctx, admin, appchat.ChannelInput{Title: "大厅"})
	require.NoError(t, err)
	lobbyID, _ := shared.ParseID(lobby.ID)
	for _, id := range []shared.ID{speaker, target} {
		_, err = svc.JoinChannel(ctx, id, lobbyID)
		require.NoError(t, err)
	}

	_, err = svc.SendMessage(ctx, appchat.SendMessageInput{
		UserID: speaker, ConversationID: lobbyID, Type: chat.MessageText, Content: "大家好", IdempotencyKey: "plain-1",
	})
	require.NoError(t, err)
	assert.Empty(t, bus.mentions, "普通发言不进铃铛")

	content := "@(target:" + target.String() + ") 来看看 @(me:" + speaker.String() + ")"
	_, err = svc.SendMessage(ctx, appchat.SendMessageInput{
		UserID: speaker, ConversationID: lobbyID, Type: chat.MessageText, Content: content, IdempotencyKey: "mention-1",
	})
	require.NoError(t, err)
	require.Len(t, bus.mentions, 1, "只通知被提及的别人")
	m := bus.mentions[0]
	assert.Equal(t, target, m.MentionedID)
	assert.Equal(t, speaker, m.SenderID)
	assert.Equal(t, "大厅", m.Title)
	assert.Contains(t, m.Preview, "来看看")

	// 新来源类型能落库（迁移放宽了 CHECK 约束）。
	n, err := domainnotification.NewNotification(target, shared.IDFromUUID(m.EventID()), domainnotification.SourceChatChannelMentioned, m.MessageID, "有人提到了你", m.Preview,
		map[string]any{"conversation_id": lobbyID.String()})
	require.NoError(t, err)
	require.NoError(t, NewNotificationRepository(db).Save(ctx, n))
}
