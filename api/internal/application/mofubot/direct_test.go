package mofubot

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	domain "violet-api/internal/domain/mofubot"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

type directMemoryStore struct {
	*memoryStore
	mu    sync.Mutex
	cards map[string]domain.ActionCard
	locks map[string]bool
}

func newDirectMemoryStore() *directMemoryStore {
	return &directMemoryStore{
		memoryStore: &memoryStore{
			grants:        map[string]domain.Grant{},
			confirmations: map[string]domain.Confirmation{},
		},
		cards: map[string]domain.ActionCard{},
		locks: map[string]bool{},
	}
}

func (s *directMemoryStore) SaveActionCard(_ context.Context, card domain.ActionCard, _ time.Duration) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cards[card.ID] = card
	return nil
}

func (s *directMemoryStore) ActionCard(_ context.Context, id string) (*domain.ActionCard, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, ok := s.cards[id]
	if !ok {
		return nil, nil
	}
	cp := c
	return &cp, nil
}

func (s *directMemoryStore) ClaimActionCard(_ context.Context, id string, _ time.Duration) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locks[id] {
		return false, nil
	}
	s.locks[id] = true
	return true, nil
}

func (s *directMemoryStore) ReleaseActionCard(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.locks, id)
	return nil
}

type directChatHarness struct {
	*roomSite
	convs    map[shared.ID]*domainchat.Conversation
	members  map[shared.ID]map[shared.ID]*domainchat.Member
	msgs     map[shared.ID]*domainchat.Message
	unmuted  []string
	invited  []string
	sentMsgs []appchat.SendMessageInput
}

func (h *directChatHarness) FindByIDForMember(_ context.Context, id, _ shared.ID) (*domainchat.Conversation, error) {
	if c, ok := h.convs[id]; ok {
		return c, nil
	}
	return nil, shared.NotFound("会话")
}

func (h *directChatHarness) ListForMember(_ context.Context, userID shared.ID, _ *domainchat.ConversationCursor, _ int) ([]*domainchat.Conversation, error) {
	var out []*domainchat.Conversation
	for id, c := range h.convs {
		if m, ok := h.members[id][userID]; ok && m.IsActive() {
			out = append(out, c)
		}
	}
	return out, nil
}

func (h *directChatHarness) FindMember(_ context.Context, convID, userID shared.ID) (*domainchat.Member, error) {
	if m, ok := h.members[convID][userID]; ok {
		return m, nil
	}
	return nil, shared.NotFound("成员")
}

func (h *directChatHarness) FindMessage(_ context.Context, convID, msgID shared.ID) (*domainchat.Message, error) {
	if m, ok := h.msgs[msgID]; ok && m.ConversationID().Equal(convID) {
		return m, nil
	}
	return nil, shared.NotFound("消息")
}

func (h *directChatHarness) SendBotMessage(_ context.Context, in appchat.SendMessageInput) (appchat.MessageDTO, error) {
	h.sentMsgs = append(h.sentMsgs, in)
	return appchat.MessageDTO{ID: shared.NewID().String()}, nil
}

func (h *directChatHarness) UnmuteMemberByBot(_ context.Context, _, convID, targetID shared.ID) error {
	h.unmuted = append(h.unmuted, convID.String()+":"+targetID.String())
	return nil
}

func (h *directChatHarness) InviteMemberByBot(_ context.Context, _, convID, inviteeID shared.ID) error {
	h.invited = append(h.invited, convID.String()+":"+inviteeID.String())
	return nil
}

func TestDirectSendSlashAndSubmitActionCard(t *testing.T) {
	now := time.Date(2026, 12, 29, 22, 0, 0, 0, time.UTC)
	botUser := roomUser(t, "mofu", "Mofu", true)
	adminUser := roomUser(t, "mizuki", "Mizuki", false)
	botID, adminID := botUser.GetID(), adminUser.GetID()
	dmID, room1ID, room2ID, askMsgID := shared.NewID(), shared.NewID(), shared.NewID(), shared.NewID()

	botRecord, err := domainchat.NewBot(shared.NewID(), botID, "Mofu", nil, now)
	require.NoError(t, err)

	dmConv := domainchat.ReconstructConversation(dmID, shared.ID{}, domainchat.ConversationDirect, "", nil, now, now)
	room1 := domainchat.ReconstructConversation(room1ID, adminID, domainchat.ConversationRoom, "永无止境", nil, now, now)
	room2 := domainchat.ReconstructConversation(room2ID, adminID, domainchat.ConversationRoom, "测试群", nil, now, now)

	askMsg := domainchat.ReconstructMessage(askMsgID, dmID, adminID, domainchat.MessageText, "/send 晚上八点开会", nil, nil, nil, "", nil, nil, nil, nil, nil, now, now)

	base := &roomSite{users: []*domainuser.User{botUser, adminUser}, bot: botRecord, member: true}
	h := &directChatHarness{
		roomSite: base,
		convs:    map[shared.ID]*domainchat.Conversation{dmID: dmConv, room1ID: room1, room2ID: room2},
		msgs:     map[shared.ID]*domainchat.Message{askMsgID: askMsg},
		members: map[shared.ID]map[shared.ID]*domainchat.Member{
			dmID: {
				botID:   domainchat.ReconstructMember(dmID, botID, domainchat.MemberMember, now, nil, false),
				adminID: domainchat.ReconstructMember(dmID, adminID, domainchat.MemberMember, now, nil, false),
			},
			room1ID: {
				botID:   domainchat.ReconstructMember(room1ID, botID, domainchat.MemberMember, now, nil, false),
				adminID: domainchat.ReconstructMember(room1ID, adminID, domainchat.MemberOwner, now, nil, false),
			},
			room2ID: {
				botID:   domainchat.ReconstructMember(room2ID, botID, domainchat.MemberMember, now, nil, false),
				adminID: domainchat.ReconstructMember(room2ID, adminID, domainchat.MemberMember, now, nil, false),
			},
		},
	}

	botClient := &fakeBot{}
	store := newDirectMemoryStore()
	dispatch := &fakeSite{
		responses: map[string]Response{
			http.MethodGet + " /settings": {Status: http.StatusOK, Body: []byte(`{"data":{"site_name":"Violet","site_url":"https://xunrua.top"}}`)},
		},
	}
	rooms := NewRooms(botClient, "mofu", RoomPorts{
		Accounts: base,
		Users:    base,
		Members:  h,
		Chat:     h,
		IsAdmin:  func(u *domainuser.User) bool { return u.GetID().Equal(adminID) },
	})
	svc := NewService(Config{Secret: []byte("secret-key-for-test-only"), Origins: []string{"https://xunrua.top"}}, botClient, store, dispatch, nil).WithRooms(rooms)
	svc.now = func() time.Time { return now }

	// 1. 私聊斜杠指令 /send 弹出可选群卡片，并且直接返回空 reply 不再触发 LLM。
	res := svc.Execute(context.Background(), Call{
		ID:        "call_cmd_1",
		Function:  "cmd_send",
		Arguments: json.RawMessage(`{"args":"晚上八点开会"}`),
		Asker:     &Asker{RoomID: dmID.String(), MessageID: askMsgID.String()},
		ExpiresAt: now.Add(time.Minute),
	})
	require.Equal(t, "ok", res.Status)
	require.Len(t, h.sentMsgs, 1)
	assert.Equal(t, dmID, h.sentMsgs[0].ConversationID)
	assert.Contains(t, h.sentMsgs[0].Content, "https://xunrua.top/chat/action/")

	// 提取卡片 ID，校验读取与权限隔离。
	parts := strings.Split(h.sentMsgs[0].Content, actionPath)
	require.Len(t, parts, 2)
	cardID := strings.TrimSpace(parts[1])

	_, err = svc.GetActionCard(context.Background(), cardID, shared.NewID().String())
	require.Error(t, err, "其他人无权查看该交互卡片")

	card, err := svc.GetActionCard(context.Background(), cardID, adminID.String())
	require.NoError(t, err)
	assert.Equal(t, domain.ActionPickSend, card.Kind)
	assert.Equal(t, "晚上八点开会", card.Message)
	assert.Len(t, card.Options, 2)

	// 2. 用户在卡片上点击选择「永无止境」并提交发送。
	done, err := svc.SubmitActionCard(context.Background(), cardID, adminID.String(), SubmitActionCardInput{
		OptionID: room1ID.String(),
		Message:  "晚上八点准时开会",
	})
	require.NoError(t, err)
	require.NotNil(t, done.Result)
	assert.Equal(t, "ok", done.Result.Status)
	assert.Contains(t, done.Result.Message, "永无止境")
	require.Len(t, h.sentMsgs, 2)
	assert.Equal(t, room1ID, h.sentMsgs[1].ConversationID)
	assert.Equal(t, "晚上八点准时开会", h.sentMsgs[1].Content)

	// 3. 自然语言 dm_unmute 弹出选群卡片，提交后解除本站群禁言并回传 MofuBot 调用结果。
	res2 := svc.Execute(context.Background(), Call{
		ID:        "call_dm_unmute",
		Function:  "dm_unmute",
		Arguments: json.RawMessage(`{}`),
		Asker:     &Asker{RoomID: dmID.String(), MessageID: askMsgID.String()},
		ExpiresAt: now.Add(time.Minute),
	})
	require.Equal(t, "confirmation_required", res2.Status)
	require.NotNil(t, res2.Confirmation)
	unmuteCard, err := svc.SubmitActionCard(context.Background(), res2.Confirmation.ID, adminID.String(), SubmitActionCardInput{
		OptionID: room1ID.String(),
	})
	require.NoError(t, err)
	require.NotNil(t, unmuteCard.Result)
	assert.Equal(t, "ok", unmuteCard.Result.Status)
	assert.Equal(t, []string{room1ID.String() + ":" + adminID.String()}, h.unmuted)

	// 4. 自然语言 dm_invite 弹出选群卡片，提交后邀请入群。
	res3 := svc.Execute(context.Background(), Call{
		ID:        "call_dm_invite",
		Function:  "dm_invite",
		Arguments: json.RawMessage(`{}`),
		Asker:     &Asker{RoomID: dmID.String(), MessageID: askMsgID.String()},
		ExpiresAt: now.Add(time.Minute),
	})
	require.Equal(t, "confirmation_required", res3.Status)
	require.NotNil(t, res3.Confirmation)
	inviteCard, err := svc.SubmitActionCard(context.Background(), res3.Confirmation.ID, adminID.String(), SubmitActionCardInput{
		OptionID: room1ID.String(),
	})
	require.NoError(t, err)
	require.NotNil(t, inviteCard.Result)
	assert.Equal(t, "ok", inviteCard.Result.Status)
	assert.Equal(t, []string{room1ID.String() + ":" + adminID.String()}, h.invited)
}

func TestDirectInviteExcludesChannelsAndRechecksSiteAdminForNonSelfTarget(t *testing.T) {
	now := time.Date(2026, 12, 29, 23, 0, 0, 0, time.UTC)
	botUser := roomUser(t, "mofu", "Mofu", true)
	siteAdmin := roomUser(t, "chief", "站长", false)
	otherUser := roomUser(t, "guest", "路人", false)
	botID, adminID := botUser.GetID(), siteAdmin.GetID()
	dmID, roomID, chanID, askMsgID := shared.NewID(), shared.NewID(), shared.NewID(), shared.NewID()

	botRecord, err := domainchat.NewBot(shared.NewID(), botID, "Mofu", nil, now)
	require.NoError(t, err)

	dmConv := domainchat.ReconstructConversation(dmID, shared.ID{}, domainchat.ConversationDirect, "", nil, now, now)
	roomConv := domainchat.ReconstructConversation(roomID, adminID, domainchat.ConversationRoom, "开发群", nil, now, now)
	chanConv := domainchat.ReconstructConversation(chanID, adminID, domainchat.ConversationChannel, "公告频道", nil, now, now)
	askMsg := domainchat.ReconstructMessage(askMsgID, dmID, adminID, domainchat.MessageText, "/invite", nil, nil, nil, "", nil, nil, nil, nil, nil, now, now)

	base := &roomSite{users: []*domainuser.User{botUser, siteAdmin, otherUser}, bot: botRecord, member: true}
	h := &directChatHarness{
		roomSite: base,
		convs:    map[shared.ID]*domainchat.Conversation{dmID: dmConv, roomID: roomConv, chanID: chanConv},
		msgs:     map[shared.ID]*domainchat.Message{askMsgID: askMsg},
		members: map[shared.ID]map[shared.ID]*domainchat.Member{
			dmID: {
				botID:   domainchat.ReconstructMember(dmID, botID, domainchat.MemberMember, now, nil, false),
				adminID: domainchat.ReconstructMember(dmID, adminID, domainchat.MemberMember, now, nil, false),
			},
			roomID: {
				botID:   domainchat.ReconstructMember(roomID, botID, domainchat.MemberMember, now, nil, false),
				adminID: domainchat.ReconstructMember(roomID, adminID, domainchat.MemberOwner, now, nil, false),
			},
			chanID: {
				botID:   domainchat.ReconstructMember(chanID, botID, domainchat.MemberMember, now, nil, false),
				adminID: domainchat.ReconstructMember(chanID, adminID, domainchat.MemberOwner, now, nil, false),
			},
		},
	}

	isAdmin := true
	botClient := &fakeBot{}
	store := newDirectMemoryStore()
	dispatch := &fakeSite{
		responses: map[string]Response{
			http.MethodGet + " /settings": {Status: http.StatusOK, Body: []byte(`{"data":{"site_name":"Violet","site_url":"https://xunrua.top"}}`)},
		},
	}
	rooms := NewRooms(botClient, "mofu", RoomPorts{
		Accounts: base,
		Users:    base,
		Members:  h,
		Chat:     h,
		IsAdmin:  func(u *domainuser.User) bool { return isAdmin && u != nil && u.GetID().Equal(adminID) },
	})
	svc := NewService(Config{Secret: []byte("secret-key-for-test-only"), Origins: []string{"https://xunrua.top"}}, botClient, store, dispatch, nil).WithRooms(rooms)
	svc.now = func() time.Time { return now }

	targetArg := json.RawMessage(`{"target":"guest"}`)

	// 1. /invite 生成卡片时应自动过滤频道，只列出群聊
	inviteRes := svc.Execute(context.Background(), Call{
		ID:        "call_dm_invite_other",
		Function:  dmPrefix + "invite",
		Arguments: targetArg,
		Asker:     &Asker{RoomID: dmID.String(), MessageID: askMsgID.String()},
		ExpiresAt: now.Add(time.Minute),
	})
	require.Equal(t, "confirmation_required", inviteRes.Status)
	require.NotNil(t, inviteRes.Confirmation)
	savedInvite, err := store.ActionCard(context.Background(), inviteRes.Confirmation.ID)
	require.NoError(t, err)
	require.NotNil(t, savedInvite)
	require.Len(t, savedInvite.Options, 1)
	assert.Equal(t, roomID.String(), savedInvite.Options[0].ID)

	// 2. 同时生成一张代他人解禁的卡片
	unmuteRes := svc.Execute(context.Background(), Call{
		ID:        "call_dm_unmute_other",
		Function:  dmPrefix + "unmute",
		Arguments: targetArg,
		Asker:     &Asker{RoomID: dmID.String(), MessageID: askMsgID.String()},
		ExpiresAt: now.Add(time.Minute),
	})
	require.Equal(t, "confirmation_required", unmuteRes.Status)
	require.NotNil(t, unmuteRes.Confirmation)

	// 3. 发起人被取消站长权限后（即便仍是群主），提交代他人执行的解禁/邀请卡片必须被拒绝
	isAdmin = false
	_, err = svc.SubmitActionCard(context.Background(), inviteRes.Confirmation.ID, adminID.String(), SubmitActionCardInput{
		OptionID: roomID.String(),
	})
	require.Error(t, err)
	assert.Empty(t, h.invited)

	_, err = svc.SubmitActionCard(context.Background(), unmuteRes.Confirmation.ID, adminID.String(), SubmitActionCardInput{
		OptionID: roomID.String(),
	})
	require.Error(t, err)
	assert.Empty(t, h.unmuted)
}
