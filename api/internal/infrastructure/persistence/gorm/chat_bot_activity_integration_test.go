package gorm

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

func TestChatBotActivity(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx, repo, now := t.Context(), NewChatRepository(db), time.Now().UTC().Truncate(time.Microsecond)
	owner, guest := preseedAuthor(t, db), preseedAuthor(t, db)
	room, err := chat.NewConversation(chat.ConversationRoom, owner, "一起问", now)
	require.NoError(t, err)
	host, err := chat.NewMember(room.ID(), owner, chat.MemberOwner, now)
	require.NoError(t, err)
	require.NoError(t, repo.SaveConversation(ctx, room, []*chat.Member{host}))
	invited, err := chat.NewMember(room.ID(), guest, chat.MemberMember, now)
	require.NoError(t, err)
	invited.SetInvitedBy(&owner)
	require.NoError(t, repo.SaveMember(ctx, invited))
	stored, err := repo.FindMember(ctx, room.ID(), guest)
	require.NoError(t, err)
	assert.Equal(t, owner, *stored.InvitedBy())

	say := func(key string) shared.ID {
		message, err := chat.NewTextMessage(room.ID(), owner, key, key, now, nil)
		require.NoError(t, err)
		_, err = repo.SaveMessage(ctx, message, nil, map[string]any{})
		require.NoError(t, err)
		return message.ID()
	}
	first, second := say("一"), say("二")
	changed, err := repo.ReplaceBotQueue(ctx, room.ID(), []shared.ID{first, second, shared.NewID()}, now)
	require.NoError(t, err)
	assert.ElementsMatch(t, []shared.ID{first, second}, changed)
	changed, err = repo.ReplaceBotQueue(ctx, room.ID(), []shared.ID{second}, now)
	require.NoError(t, err)
	assert.Equal(t, []shared.ID{first}, changed)
	queued, err := repo.QueuedForBot(ctx, []shared.ID{first, second}, now.Add(-time.Minute))
	require.NoError(t, err)
	assert.Equal(t, map[shared.ID]bool{second: true}, queued)
	queued, err = repo.QueuedForBot(ctx, []shared.ID{second}, now.Add(time.Minute))
	require.NoError(t, err)
	assert.Empty(t, queued, "太久没有更新的不算")

	reply, err := chat.NewBotReplyMessage(room.ID(), guest, "reply", now, &first)
	require.NoError(t, err)
	advance := func(status chat.BotReplyStatus) {
		require.NoError(t, reply.AdvanceBotReply(chat.BotReplyUpdate{Content: "在写", Status: status}, now))
	}
	advance(chat.BotReplyStreaming)
	_, err = repo.SaveMessage(ctx, reply, nil, map[string]any{})
	require.NoError(t, err)
	active, err := repo.ListActiveBotReplies(ctx, []shared.ID{room.ID()}, now.Add(-time.Minute))
	require.NoError(t, err)
	require.Len(t, active, 1)
	assert.Equal(t, reply.ID(), active[0].ID())
	advance(chat.BotReplyCompleted)
	_, err = repo.UpdateBotReply(ctx, reply, nil)
	require.NoError(t, err)
	active, err = repo.ListActiveBotReplies(ctx, []shared.ID{room.ID()}, now.Add(-time.Minute))
	require.NoError(t, err)
	assert.Empty(t, active)
}
