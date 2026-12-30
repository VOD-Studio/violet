package gorm

import (
	"context"
	"testing"
	"time"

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
		_, err = svc.GetConversation(ctx, friend, id(a.ConversationID))
		assert.ErrorIs(t, err, chat.ErrConversationNotFound)
		assert.Error(t, svc.LeaveConversation(ctx, owner, id(a.ConversationID)))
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
		files, err := svc.SearchMessages(ctx, owner, room, "", chat.MessageKindFile, "", 20)
		require.NoError(t, err)
		assert.Empty(t, files.Items)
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
