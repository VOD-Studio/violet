package chat

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

type pushLifecycleRepo struct {
	mentionChatRepo
}

func (r *pushLifecycleRepo) DeletePushSubscription(_ context.Context, userID domainshared.ID, endpoint string) error {
	subs := r.subs[userID]
	for i, subscription := range subs {
		if subscription.Endpoint == endpoint {
			r.subs[userID] = append(subs[:i], subs[i+1:]...)
			break
		}
	}
	return nil
}

type intermittentPushSender struct {
	calls     int
	delivered int
	err       error
}

func (p *intermittentPushSender) Send(context.Context, *domainchat.PushSubscription, PushPayload) error {
	p.calls++
	if p.calls == 2 {
		return p.err
	}
	p.delivered++
	return nil
}

func TestNotifyEventsPushSubscriptionLifecycle(t *testing.T) {
	for _, tc := range []struct {
		name          string
		err           error
		delivered     int
		subscriptions int
	}{
		{"timeout", context.DeadlineExceeded, 2, 1},
		{"request canceled", context.Canceled, 2, 1},
		{"push service unavailable", errors.New("web push returned 503"), 2, 1},
		{"subscription expired", fmt.Errorf("provider: %w", ErrPushSubscriptionExpired), 1, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			now := time.Now()
			conversationID, userID := domainshared.NewID(), domainshared.NewID()
			repo := &pushLifecycleRepo{mentionChatRepo: mentionChatRepo{
				members: map[domainshared.ID]*domainchat.Member{
					userID: domainchat.ReconstructMember(conversationID, userID, domainchat.MemberMember, now, nil, false),
				},
				subs: map[domainshared.ID][]*domainchat.PushSubscription{
					userID: {{UserID: userID, Endpoint: "https://push.example/subscription"}},
				},
			}}
			push := &intermittentPushSender{err: tc.err}
			svc := NewService(repo, nil, nil, nil, push, "", nil, nil, nil, nil, nil)
			for sequence := int64(1); sequence <= 3; sequence++ {
				svc.notifyEvents(context.Background(), []domainchat.Event{{
					Sequence: sequence, UserID: userID, Type: domainchat.EventMessageCreated,
					Payload: map[string]any{"conversation_id": conversationID.String()},
				}})
			}
			require.Equal(t, tc.delivered, push.delivered)
			require.Len(t, repo.subs[userID], tc.subscriptions)
		})
	}
}

func TestHasPushSubscriptionIsScopedToUserAndEndpoint(t *testing.T) {
	ctx := context.Background()
	userID := domainshared.NewID()
	endpoint := "https://push.example/device"
	repo := &pushLifecycleRepo{mentionChatRepo: mentionChatRepo{
		subs: map[domainshared.ID][]*domainchat.PushSubscription{userID: {{UserID: userID, Endpoint: endpoint}}},
	}}
	svc := NewService(repo, nil, nil, nil, nil, "", nil, nil, nil, nil, nil)
	fingerprint := fmt.Sprintf("%x", sha256.Sum256([]byte(endpoint)))
	for _, tc := range []struct {
		user domainshared.ID
		hash string
		want bool
	}{
		{userID, fingerprint, true},
		{domainshared.NewID(), fingerprint, false},
		{userID, "", false},
		{userID, "unknown", false},
	} {
		got, err := svc.HasPushSubscription(ctx, tc.user, tc.hash)
		require.NoError(t, err)
		require.Equal(t, tc.want, got)
	}
}

type blockingPushSender struct {
	started chan struct{}
	release chan struct{}
	done    chan struct{}
}

func (b *blockingPushSender) Send(ctx context.Context, _ *domainchat.PushSubscription, _ PushPayload) error {
	select {
	case b.started <- struct{}{}:
	default:
	}
	select {
	case <-b.release:
	case <-ctx.Done():
	}
	select {
	case b.done <- struct{}{}:
	default:
	}
	return nil
}

type recordingEventNotifier struct {
	events map[domainshared.ID][]EventDTO
}

func (r *recordingEventNotifier) Push(userID domainshared.ID, event EventDTO) {
	if r.events == nil {
		r.events = make(map[domainshared.ID][]EventDTO)
	}
	r.events[userID] = append(r.events[userID], event)
}

func TestNotifyEventsAsyncPushDoesNotBlockSSEFanout(t *testing.T) {
	now := time.Now()
	conversationID := domainshared.NewID()
	userA, userB := domainshared.NewID(), domainshared.NewID()
	repo := &pushLifecycleRepo{mentionChatRepo: mentionChatRepo{
		members: map[domainshared.ID]*domainchat.Member{
			userA: domainchat.ReconstructMember(conversationID, userA, domainchat.MemberMember, now, nil, false),
			userB: domainchat.ReconstructMember(conversationID, userB, domainchat.MemberMember, now, nil, false),
		},
		subs: map[domainshared.ID][]*domainchat.PushSubscription{
			userA: {{UserID: userA, Endpoint: "https://push.example/a"}},
			userB: {{UserID: userB, Endpoint: "https://push.example/b"}},
		},
	}}
	push := &blockingPushSender{
		started: make(chan struct{}, 2),
		release: make(chan struct{}),
		done:    make(chan struct{}, 2),
	}
	notifier := &recordingEventNotifier{}
	svc := NewService(repo, nil, nil, notifier, push, "", nil, nil, nil, nil, nil).WithAsyncPush(true)

	returned := make(chan struct{})
	go func() {
		svc.notifyEvents(context.Background(), []domainchat.Event{
			{Sequence: 1, UserID: userA, Type: domainchat.EventMessageCreated, Payload: map[string]any{"conversation_id": conversationID.String()}},
			{Sequence: 2, UserID: userB, Type: domainchat.EventMessageCreated, Payload: map[string]any{"conversation_id": conversationID.String()}},
		})
		close(returned)
	}()

	select {
	case <-returned:
	case <-time.After(time.Second):
		t.Fatal("异步 Web Push 不应阻塞 SSE 扇出与 notifyEvents 返回")
	}
	require.Len(t, notifier.events[userA], 1)
	require.Len(t, notifier.events[userB], 1)

	select {
	case <-push.started:
	case <-time.After(time.Second):
		t.Fatal("后台 Web Push worker 应启动并进入投递")
	}

	close(push.release)
	for i := 0; i < 2; i++ {
		select {
		case <-push.done:
		case <-time.After(time.Second):
			t.Fatal("后台 Web Push 应在释放后完成全部收件人投递")
		}
	}
	svc.Close()
}

func TestEnqueueAsyncPushBoundsWorkersAndQueue(t *testing.T) {
	now := time.Now().UTC()
	conversationID := domainshared.NewID()
	userA := domainshared.NewID()
	repo := &pushLifecycleRepo{mentionChatRepo: mentionChatRepo{
		members: map[domainshared.ID]*domainchat.Member{
			userA: domainchat.ReconstructMember(conversationID, userA, domainchat.MemberMember, now, nil, false),
		},
		subs: map[domainshared.ID][]*domainchat.PushSubscription{
			userA: {{UserID: userA, Endpoint: "https://push.example/bounded"}},
		},
	}}
	push := &blockingPushSender{
		started: make(chan struct{}, maxAsyncPushQueue+maxAsyncPushWorkers),
		release: make(chan struct{}),
		done:    make(chan struct{}, maxAsyncPushQueue+maxAsyncPushWorkers),
	}
	svc := NewService(repo, nil, nil, nil, push, "", nil, nil, nil, nil, nil).WithAsyncPush(true)

	// 连续提交远超队列与工作池上限的批次：既不能阻塞调用方，也不能突破 worker 上限。
	for i := 0; i < maxAsyncPushQueue+maxAsyncPushWorkers+20; i++ {
		svc.notifyEvents(context.Background(), []domainchat.Event{
			{Sequence: int64(i + 1), UserID: userA, Type: domainchat.EventMessageCreated, Payload: map[string]any{"conversation_id": conversationID.String()}},
		})
	}

	svc.pushMu.Lock()
	active := svc.pushActiveWorkers
	queued := len(svc.pushQueue)
	svc.pushMu.Unlock()
	require.LessOrEqual(t, active, maxAsyncPushWorkers)
	require.LessOrEqual(t, queued, maxAsyncPushQueue)

	close(push.release)
	svc.Close()
}

type messageLookupRepo struct {
	mentionChatRepo
	messages   map[domainshared.ID]*domainchat.Message
	readStates []domainchat.MemberReadState
}

func (r *messageLookupRepo) FindMessage(_ context.Context, _ domainshared.ID, messageID domainshared.ID) (*domainchat.Message, error) {
	msg, ok := r.messages[messageID]
	if !ok {
		return nil, domainchat.ErrMessageNotFound
	}
	return msg, nil
}

func (r *messageLookupRepo) ListMemberReadStates(_ context.Context, _ domainshared.ID) ([]domainchat.MemberReadState, error) {
	return r.readStates, nil
}

func TestNotifyEventsMessageCreatedEmbedsHydratedMessage(t *testing.T) {
	now := time.Now().UTC()
	conversationID := domainshared.NewID()
	senderID := domainshared.NewID()
	peerID := domainshared.NewID()
	msg, err := domainchat.NewTextMessage(conversationID, senderID, "实时推送正文", "client-idem-1", now, nil)
	require.NoError(t, err)

	repo := &messageLookupRepo{
		messages: map[domainshared.ID]*domainchat.Message{msg.ID(): msg},
		readStates: []domainchat.MemberReadState{
			{UserID: senderID},
			{UserID: peerID},
		},
	}
	users := &mentionUserRepo{users: map[domainshared.ID]*domainuser.User{
		senderID: newReplyUser(senderID, "alice"),
		peerID:   newReplyUser(peerID, "bob"),
	}}
	notifier := &recordingEventNotifier{}
	svc := NewService(repo, users, nil, notifier, nil, "", nil, nil, nil, nil, nil)

	payload := map[string]any{
		"conversation_id": conversationID.String(),
		"message_id":      msg.ID().String(),
		"sender_id":       senderID.String(),
		"preview":         "实时推送正文",
	}
	svc.notifyEvents(context.Background(), []domainchat.Event{
		{Sequence: 1, UserID: senderID, Type: domainchat.EventMessageCreated, Payload: payload, CreatedAt: now},
		{Sequence: 2, UserID: peerID, Type: domainchat.EventMessageCreated, Payload: payload, CreatedAt: now},
	})

	require.Len(t, notifier.events[senderID], 1)
	require.NotNil(t, notifier.events[senderID][0].Message)
	require.Equal(t, "实时推送正文", notifier.events[senderID][0].Message.Content)
	require.Equal(t, "client-idem-1", notifier.events[senderID][0].Message.ClientMessageID)
	require.NotNil(t, notifier.events[senderID][0].Message.ReadState, "发送者快照必须保留已读回执避免覆盖 POST 结果")
	require.Equal(t, 0, notifier.events[senderID][0].Message.ReadState.ReadCount)
	require.Equal(t, 1, notifier.events[senderID][0].Message.ReadState.MemberCount)

	require.Len(t, notifier.events[peerID], 1)
	require.NotNil(t, notifier.events[peerID][0].Message)
	require.Equal(t, "实时推送正文", notifier.events[peerID][0].Message.Content)
	require.Empty(t, notifier.events[peerID][0].Message.ClientMessageID, "幂等键仅对发送者本人可见")
	require.Nil(t, notifier.events[peerID][0].Message.ReadState, "非发送者不应看到已读回执")
}
