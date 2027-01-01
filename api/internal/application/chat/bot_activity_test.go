package chat

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

type fakeBotActivity struct {
	queued map[domainshared.ID]bool
	active []*domainchat.Message
}

func (a *fakeBotActivity) ReplaceBotQueue(_ context.Context, _ domainshared.ID, ids []domainshared.ID, _ time.Time) ([]domainshared.ID, error) {
	changed := make([]domainshared.ID, 0, len(ids)+len(a.queued))
	for id := range a.queued {
		changed = append(changed, id)
	}
	a.queued = map[domainshared.ID]bool{}
	for _, id := range ids {
		a.queued[id] = true
		changed = append(changed, id)
	}
	return changed, nil
}

func (a *fakeBotActivity) QueuedForBot(context.Context, []domainshared.ID, time.Time) (map[domainshared.ID]bool, error) {
	return a.queued, nil
}

func (a *fakeBotActivity) ListActiveBotReplies(context.Context, []domainshared.ID, time.Time) ([]*domainchat.Message, error) {
	return a.active, nil
}

func TestBotQueue(t *testing.T) {
	f := newControlFixture(t)
	f.svc.WithBotActivity(&fakeBotActivity{})
	waiting, err := domainchat.NewTextMessage(f.room, f.asker, "再问一句", "k2", f.svc.now(), nil)
	require.NoError(t, err)
	f.repo.messages[waiting.ID()] = waiting
	next := func(user domainshared.ID) error {
		return f.svc.AnswerNext(t.Context(), user, f.room, waiting.ID())
	}
	assert.True(t, domainshared.IsDomainError(next(f.asker), domainshared.CodeConflict), "没有在排队")

	notifier := f.svc.notifier.(*captureNotifier)
	notifier.pushed = nil
	require.NoError(t, f.svc.SetBotQueue(t.Context(), f.input.UserID, f.room, []domainshared.ID{waiting.ID()}))
	require.Len(t, notifier.pushed, 3, "房间里的每个人")
	frame := notifier.pushed[0].dto
	assert.Empty(t, frame.ID, "不参与断线续传")
	assert.Equal(t, map[string]any{"conversation_id": f.room.String(), "message_id": waiting.ID().String(), "bot_queued": true}, frame.Data)
	dto, err := f.svc.messageDTO(t.Context(), waiting, f.asker)
	require.NoError(t, err)
	assert.True(t, dto.BotQueued)

	assert.True(t, domainshared.IsDomainError(next(f.bystander), domainshared.CodeForbidden))
	require.NoError(t, next(f.asker))
	assert.Equal(t, []domainshared.ID{waiting.ID()}, f.control.next)
	f.control.err = ErrBotReplyGone
	assert.True(t, domainshared.IsDomainError(next(f.asker), domainshared.CodeConflict))

	require.NoError(t, f.svc.SetBotQueue(t.Context(), f.input.UserID, f.room, nil))
	assert.Equal(t, false, notifier.pushed[3].dto.Data["bot_queued"])
}

func TestActiveBotReplies(t *testing.T) {
	f := newControlFixture(t)
	f.svc.WithBotActivity(&fakeBotActivity{active: []*domainchat.Message{f.repo.saved}})
	conversations := []*domainchat.Conversation{f.repo.conversation}
	members := map[string][]*domainchat.Member{f.room.String(): f.repo.members}
	list := func(viewer domainshared.ID) []*domainchat.Message {
		found, err := f.svc.activeBotReplies(t.Context(), conversations, members, viewer)
		require.NoError(t, err)
		return found[f.room.String()]
	}
	assert.Equal(t, []*domainchat.Message{f.repo.saved}, list(f.asker))
	assert.Empty(t, list(domainshared.NewID()), "不在房间里的人看不到")
	// 等人同意时没有更新，到期后再过十分钟才算中断。
	start := f.svc.now()
	f.svc.now = func() time.Time { return start.Add(10*time.Minute + 30*time.Second) }
	assert.Len(t, list(f.asker), 1)
	f.svc.now = func() time.Time { return start.Add(12 * time.Minute) }
	assert.Empty(t, list(f.asker))
}
