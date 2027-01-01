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

type fakeReplyControl struct {
	stopped []string
	decided []BotDecision
	next    []domainshared.ID
	err     error
}

func (c *fakeReplyControl) StopReply(_ context.Context, _ domainshared.ID, reference string) error {
	c.stopped = append(c.stopped, reference)
	return c.err
}

func (c *fakeReplyControl) DecideApproval(_ context.Context, _, _ domainshared.ID, _ string, decision BotDecision) error {
	c.decided = append(c.decided, decision)
	return c.err
}

func (c *fakeReplyControl) AnswerNext(_ context.Context, _, messageID domainshared.ID) error {
	c.next = append(c.next, messageID)
	return c.err
}

type controlFixture struct {
	svc                             *Service
	repo                            *botReadRepo
	control                         *fakeReplyControl
	input                           BotReplyInput
	room, asker, bystander, replyID domainshared.ID
}

// newControlFixture 准备一个群，机器人正在回应 asker，并等着同意一件事。
func newControlFixture(t *testing.T) controlFixture {
	t.Helper()
	svc, repo, room, asker, bot, target := newBotReadService(t)
	bystander, now := domainshared.NewID(), svc.now()
	repo.conversation = domainchat.ReconstructConversation(room, bystander, domainchat.ConversationRoom, "群", nil, now, now)
	member, err := domainchat.NewMember(room, bystander, domainchat.MemberMember, now)
	require.NoError(t, err)
	repo.members = append(repo.members, member)
	control := &fakeReplyControl{}
	svc.WithBotReplyControl(control)
	in := BotReplyInput{UserID: bot, ConversationID: room, ReplyToID: target, IdempotencyKey: "reply", Status: domainchat.BotReplyStreaming, Content: "一半",
		Details: domainchat.BotReplyDetails{Reference: "out_1", Approval: &domainchat.BotApproval{ID: "a1", Title: "重启", ExpiresAt: now.Add(time.Minute)}}}
	require.NoError(t, svc.SaveBotReply(t.Context(), in))
	repo.existing, repo.messages[repo.saved.ID()] = repo.saved, repo.saved
	return controlFixture{svc, repo, control, in, room, asker, bystander, repo.saved.ID()}
}

func TestStopBotReply(t *testing.T) {
	f := newControlFixture(t)
	stop := func(user domainshared.ID, manage bool) error {
		return f.svc.StopBotReply(t.Context(), user, f.room, f.replyID, manage)
	}
	assert.True(t, domainshared.IsDomainError(stop(f.bystander, false), domainshared.CodeForbidden))
	require.NoError(t, stop(f.asker, false))
	require.NoError(t, stop(f.bystander, true))
	f.repo.members[2].SetRole(domainchat.MemberAdmin)
	require.NoError(t, stop(f.bystander, false))
	assert.Equal(t, []string{"out_1", "out_1", "out_1"}, f.control.stopped)
	assert.False(t, f.repo.saved.BotReply().Settled(), "由写回复的服务来收尾")

	f.control.err = ErrBotReplyGone
	require.NoError(t, stop(f.asker, false))
	reply := f.repo.saved.BotReply()
	assert.Equal(t, domainchat.BotReplyFailed, reply.Status())
	assert.True(t, reply.Details().StoppedByUser)
	assert.Equal(t, "一半", f.repo.saved.Content())

	require.NoError(t, stop(f.asker, false), "已经结束时不报错")
	assert.Len(t, f.control.stopped, 4)
}

func TestDecideBotApproval(t *testing.T) {
	f := newControlFixture(t)
	decide := func(user domainshared.ID, id string, decision BotDecision) error {
		return f.svc.DecideBotApproval(t.Context(), user, f.room, f.replyID, id, decision)
	}
	assert.True(t, domainshared.IsDomainError(decide(f.bystander, "a1", BotDecisionOnce), domainshared.CodeForbidden))
	assert.True(t, domainshared.IsDomainError(decide(f.asker, "a2", BotDecisionOnce), domainshared.CodeConflict))
	assert.True(t, domainshared.IsDomainError(decide(f.asker, "a1", "maybe"), domainshared.CodeBadRequest))
	require.NoError(t, decide(f.asker, "a1", BotDecisionAlways))
	assert.Equal(t, []BotDecision{BotDecisionAlways}, f.control.decided)

	// 写明由谁决定时，以它为准。
	f.repo.saved.BotReply().Details().Approval.UserID = f.bystander.String()
	assert.True(t, domainshared.IsDomainError(decide(f.asker, "a1", BotDecisionOnce), domainshared.CodeForbidden))
	require.NoError(t, decide(f.bystander, "a1", BotDecisionOnce))
	f.repo.saved.BotReply().Details().Approval.UserID = f.asker.String()

	late := f.svc.now().Add(2 * time.Minute)
	f.svc.now = func() time.Time { return late }
	assert.True(t, domainshared.IsDomainError(decide(f.asker, "a1", BotDecisionOnce), domainshared.CodeConflict), "过期")
}
