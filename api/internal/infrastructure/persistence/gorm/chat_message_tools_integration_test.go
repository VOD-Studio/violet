package gorm

import (
	"context"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

func TestChatMessageToolsIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner, friend, stranger := preseedAuthor(t, db), preseedAuthor(t, db), preseedAuthor(t, db)
	repo := NewChatRepository(db)
	notifier := &recordingChatNotifier{}
	svc := appchat.NewService(repo, NewUserRepository(db), nil, notifier, appchat.NoopPushSender{}, "", time.Now, nil, nil, nil, nil)
	id := func(value string) shared.ID {
		parsed, err := shared.ParseID(value)
		require.NoError(t, err)
		return parsed
	}
	create := func(kind chat.ConversationKind, title string) shared.ID {
		dto, err := svc.CreateConversation(ctx, appchat.CreateConversationInput{UserID: owner, Kind: kind, Title: title, ParticipantIDs: []shared.ID{friend}})
		require.NoError(t, err)
		return id(dto.ID)
	}
	say := func(room, user shared.ID, content string) appchat.MessageDTO {
		dto, err := svc.SendMessage(ctx, appchat.SendMessageInput{UserID: user, ConversationID: room, Type: chat.MessageText, Content: content, IdempotencyKey: shared.NewID().String()})
		require.NoError(t, err)
		return dto
	}
	room, direct := create(chat.ConversationRoom, "湖边"), create(chat.ConversationDirect, "")

	t.Run("转发带上最初的作者，重发不重复，不能发言时一条都不发", func(t *testing.T) {
		users, err := NewUserRepository(db).FindByIDs(ctx, []shared.ID{owner})
		require.NoError(t, err)
		name := users[0].Username().String()
		source := say(room, friend, "@("+name+":"+owner.String()+") 周六见")
		in := appchat.ForwardMessageInput{UserID: owner, ConversationID: room, MessageID: id(source.ID), TargetIDs: []shared.ID{direct, direct}, Comment: "看看这个", WithSource: true, IdempotencyKey: "k1"}
		sent, err := svc.ForwardMessage(ctx, in)
		require.NoError(t, err)
		require.Len(t, sent, 2)
		assert.Equal(t, friend.String(), sent[0].ForwardedFrom.ID)
		assert.NotContains(t, sent[0].Content, owner.String(), "提及换成普通文字")
		assert.Equal(t, "看看这个", sent[1].Content)
		again, err := svc.ForwardMessage(ctx, in)
		require.NoError(t, err)
		assert.Equal(t, sent[0].ID, again[0].ID)

		saved, err := svc.CollectMessage(ctx, friend, direct, id(sent[0].ID))
		require.NoError(t, err)
		assert.Equal(t, friend.String(), saved.ForwardedFrom.ID, "再转一次仍是最初的作者")

		in.IdempotencyKey, in.TargetIDs = "k2", []shared.ID{direct, shared.NewID()}
		_, err = svc.ForwardMessage(ctx, in)
		assert.ErrorIs(t, err, chat.ErrConversationNotFound)
		page, err := svc.ListMessages(ctx, owner, direct, "", 50)
		require.NoError(t, err)
		assert.Len(t, page.Items, 2)
	})

	t.Run("收藏只有自己的一个会话", func(t *testing.T) {
		first := say(room, friend, "第一条")
		a, err := svc.CollectMessage(ctx, owner, room, id(first.ID))
		require.NoError(t, err)
		b, err := svc.CollectMessage(ctx, owner, room, id(first.ID))
		require.NoError(t, err)
		assert.Equal(t, a.ConversationID, b.ConversationID)
		opened, err := svc.CreateConversation(ctx, appchat.CreateConversationInput{UserID: owner, Kind: chat.ConversationSaved})
		require.NoError(t, err)
		assert.Equal(t, a.ConversationID, opened.ID)
		_, err = svc.GetConversation(ctx, friend, id(a.ConversationID))
		assert.ErrorIs(t, err, chat.ErrConversationNotFound)
		assert.Error(t, svc.LeaveConversation(ctx, owner, id(a.ConversationID)))
	})

	t.Run("收下一样推荐，重复收下只留一条", func(t *testing.T) {
		message, err := chat.NewBotReplyMessage(room, friend, "picks", time.Now(), nil)
		require.NoError(t, err)
		require.NoError(t, message.AdvanceBotReply(chat.BotReplyUpdate{Content: "挑了一样", Status: chat.BotReplyCompleted, Details: chat.BotReplyDetails{
			Picks: &chat.BotPicks{Items: []chat.BotPick{{Kind: "page", Title: "露营灯该怎么选", Note: "读 6 分钟", URL: "https://a.example/lamp"}}},
		}}, time.Now()))
		_, err = NewChatRepository(db).SaveMessage(ctx, message, nil, nil)
		require.NoError(t, err)
		require.NoError(t, svc.CollectBotPick(ctx, owner, room, message.ID(), 0))
		require.NoError(t, svc.CollectBotPick(ctx, owner, room, message.ID(), 0))
		saved, err := svc.SavedConversation(ctx, owner)
		require.NoError(t, err)
		page, err := svc.SearchMessages(ctx, owner, saved.ID(), "露营灯", "", "", 10)
		require.NoError(t, err)
		require.Len(t, page.Items, 1)
		assert.Equal(t, "露营灯该怎么选\n读 6 分钟\nhttps://a.example/lamp", page.Items[0].Content)
		assert.Error(t, svc.CollectBotPick(ctx, owner, room, message.ID(), 1))
		assert.Error(t, svc.CollectBotPick(ctx, stranger, room, message.ID(), 0))
	})

	t.Run("撤回只归发送者，并取消置顶", func(t *testing.T) {
		message := say(room, friend, "说错了")
		messageID := id(message.ID)
		assert.Error(t, svc.PinMessage(ctx, friend, room, messageID, false), "普通成员不能置顶")
		require.NoError(t, svc.PinMessage(ctx, owner, room, messageID, false))
		pins, err := svc.ListPins(ctx, friend, room)
		require.NoError(t, err)
		require.Len(t, pins, 1)
		assert.Equal(t, owner.String(), pins[0].PinnedBy.ID)
		assert.Contains(t, notifier.pushed[friend], string(chat.EventPinsUpdated))

		assert.Error(t, svc.DeleteMessage(ctx, owner, room, messageID, false), "不能撤回别人的")
		assert.Error(t, svc.DeleteMessage(ctx, stranger, room, messageID, false))
		require.NoError(t, svc.DeleteMessage(ctx, friend, room, messageID, false))
		pins, err = svc.ListPins(ctx, friend, room)
		require.NoError(t, err)
		assert.Empty(t, pins)
		page, err := svc.ListMessages(ctx, owner, room, "", 1)
		require.NoError(t, err)
		assert.True(t, page.Items[0].IsRecalled)
		assert.Empty(t, page.Items[0].Content)
	})

	t.Run("搜索全部历史，通配符按原样找", func(t *testing.T) {
		say(room, friend, "进度 100%")
		say(room, owner, "进度 100 分")
		found, err := svc.SearchMessages(ctx, owner, room, "100%", "", "", 20)
		require.NoError(t, err)
		require.Len(t, found.Items, 1)
		page, err := svc.SearchMessages(ctx, owner, room, "进度", "", "", 1)
		require.NoError(t, err)
		require.True(t, page.HasMore)
		next, err := svc.SearchMessages(ctx, owner, room, "进度", "", page.NextCursor, 1)
		require.NoError(t, err)
		require.Len(t, next.Items, 1)
		assert.NotEqual(t, page.Items[0].ID, next.Items[0].ID)
		link := say(room, friend, "路线在 https://example.com/route")
		files, err := svc.SearchMessages(ctx, owner, room, "", chat.MessageKindFile, "", 20)
		require.NoError(t, err)
		require.Len(t, files.Items, 1)
		assert.Equal(t, link.ID, files.Items[0].ID)
		_, err = svc.SearchMessages(ctx, stranger, room, "进度", "", "", 20)
		assert.ErrorIs(t, err, chat.ErrConversationNotFound)
	})

	t.Run("置顶的会话排在前面，翻页不重不漏", func(t *testing.T) {
		say(room, owner, "最新的")
		require.NoError(t, svc.SetConversationPinned(ctx, owner, direct, true))
		var seen []string
		cursor := ""
		for {
			page, err := svc.ListConversations(ctx, owner, cursor, 1)
			require.NoError(t, err)
			seen = append(seen, page.Items[0].ID)
			if !page.HasMore {
				break
			}
			cursor = page.NextCursor
		}
		require.Len(t, seen, 3)
		assert.Equal(t, direct.String(), seen[0])
		assert.Equal(t, room.String(), seen[1])
		friendPage, err := svc.ListConversations(ctx, friend, "", 1)
		require.NoError(t, err)
		assert.Equal(t, room.String(), friendPage.Items[0].ID, "只影响自己")
	})
}

func TestChatPollIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner, friend := preseedAuthor(t, db), preseedAuthor(t, db)
	svc := appchat.NewService(NewChatRepository(db), NewUserRepository(db), nil, &recordingChatNotifier{}, appchat.NoopPushSender{}, "", time.Now, nil, nil, nil, nil)
	conversation, err := svc.CreateConversation(ctx, appchat.CreateConversationInput{UserID: owner, Kind: chat.ConversationRoom, Title: "湖边", ParticipantIDs: []shared.ID{friend}})
	require.NoError(t, err)
	room, err := shared.ParseID(conversation.ID)
	require.NoError(t, err)
	in := appchat.CreatePollInput{UserID: friend, ConversationID: room, Question: "中午吃什么", Options: []string{"带饭", "小馆"}, IdempotencyKey: "poll"}
	created, err := svc.CreatePoll(ctx, in)
	require.NoError(t, err)
	again, err := svc.CreatePoll(ctx, in)
	require.NoError(t, err)
	assert.Equal(t, created.ID, again.ID)
	message, err := shared.ParseID(created.ID)
	require.NoError(t, err)
	read := func(user shared.ID) *appchat.PollDTO {
		page, err := svc.ListMessages(ctx, user, room, "", 1)
		require.NoError(t, err)
		require.NotNil(t, page.Items[0].Poll)
		return page.Items[0].Poll
	}

	require.NoError(t, svc.VotePoll(ctx, owner, room, message, []string{"1"}))
	require.NoError(t, svc.VotePoll(ctx, owner, room, message, []string{"2"}))
	require.NoError(t, svc.VotePoll(ctx, friend, room, message, []string{"2"}))
	poll := read(owner)
	assert.EqualValues(t, 2, poll.TotalVoters)
	assert.Equal(t, []string{"2"}, poll.Mine)
	assert.EqualValues(t, 0, poll.Tally[0].Votes, "改投后不再算旧的")
	assert.Len(t, poll.Voters["2"], 2)
	assert.Error(t, svc.VotePoll(ctx, owner, room, message, []string{"1", "2"}), "单选")
	assert.Error(t, svc.VotePoll(ctx, owner, room, message, []string{"9"}))

	require.NoError(t, svc.VotePoll(ctx, owner, room, message, nil))
	assert.Empty(t, read(owner).Mine, "空的表示收回")
	require.NoError(t, svc.ClosePoll(ctx, owner, room, message, false), "房主能结束别人发起的")
	assert.True(t, read(friend).Closed)
	assert.Error(t, svc.VotePoll(ctx, owner, room, message, []string{"1"}))
	_, err = svc.EditMessage(ctx, appchat.EditMessageInput{UserID: friend, ConversationID: room, MessageID: message, Content: "改"})
	assert.Error(t, err)
}

func TestChatFederatedPollReturnsItselfIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner, friend := preseedAuthor(t, db), preseedAuthor(t, db)
	repo := NewChatRepository(db)
	federation := NewChatFederationRepository(db, "site-a.example")
	svc := appchat.NewService(repo, NewUserRepository(db), nil, &recordingChatNotifier{}, appchat.NoopPushSender{}, "", time.Now, nil, nil, nil, nil)
	conversation, err := svc.CreateConversation(ctx, appchat.CreateConversationInput{UserID: owner, Kind: chat.ConversationRoom, Title: "湖边", ParticipantIDs: []shared.ID{friend}})
	require.NoError(t, err)
	room, err := shared.ParseID(conversation.ID)
	require.NoError(t, err)
	_, err = federation.Enable(ctx, room.UUID(), v1.EnableFederationRequest{
		ActorLocalUserID: owner.String(), FederationRoomID: "01J9Z8POLL@site-a.example", OwnerDomain: "site-a.example", Role: v1.FederationRoleOwner,
	})
	require.NoError(t, err)
	svc.WithFederationRoom(federation.Room)
	svc.WithFederationPoll(federation.Poll)
	svc.WithFederationActions(func(ctx context.Context, id, actor uuid.UUID, in appchat.FederationRichAction) ([]chat.Event, error) {
		events, err := federation.RichAction(ctx, id, actor, in)
		if err != nil {
			return nil, err
		}
		// 投票存好之后、读回之前，别的消息抢先进来。
		later, err := chat.NewTextMessage(room, owner, "插进来的话", uuid.NewString(), time.Now().Add(time.Second), nil)
		if err != nil {
			return nil, err
		}
		_, err = repo.SaveMessage(ctx, later, []shared.ID{owner}, nil)
		return events, err
	})

	in := appchat.CreatePollInput{UserID: owner, ConversationID: room, Question: "中午吃什么", Options: []string{"带饭", "小馆"}, IdempotencyKey: uuid.NewString()}
	created, err := svc.CreatePoll(ctx, in)
	require.NoError(t, err)
	require.NotNil(t, created.Poll)
	assert.Equal(t, "中午吃什么", created.Poll.Question)
	again, err := svc.CreatePoll(ctx, in)
	require.NoError(t, err)
	assert.Equal(t, created.ID, again.ID, "重试返回同一条")
}
