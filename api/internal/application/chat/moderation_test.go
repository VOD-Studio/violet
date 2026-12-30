package chat

import (
	"context"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainchat "violet-api/internal/domain/chat"
	domainchatreaction "violet-api/internal/domain/chatreaction"
	domainshared "violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

type moderationRepo struct {
	domainchat.ConversationRepository
	conversation *domainchat.Conversation
	members      []*domainchat.Member
	messages     []*domainchat.Message
	events       []domainchat.Event
}

func (r *moderationRepo) FindByIDForMember(_ context.Context, conversationID, userID domainshared.ID) (*domainchat.Conversation, error) {
	if r.conversation == nil || !r.conversation.ID().Equal(conversationID) {
		return nil, domainchat.ErrConversationNotFound
	}
	for _, member := range r.members {
		if member.IsActive() && member.UserID().Equal(userID) {
			return r.conversation, nil
		}
	}
	return nil, domainchat.ErrConversationNotFound
}

func (r *moderationRepo) ListMembers(_ context.Context, _ domainshared.ID, includeInactive bool) ([]*domainchat.Member, error) {
	out := make([]*domainchat.Member, 0, len(r.members))
	for _, member := range r.members {
		if includeInactive || member.IsActive() {
			out = append(out, member)
		}
	}
	return out, nil
}

func (r *moderationRepo) FindMember(_ context.Context, _, userID domainshared.ID) (*domainchat.Member, error) {
	for _, member := range r.members {
		if member.UserID().Equal(userID) {
			return member, nil
		}
	}
	return nil, domainchat.ErrMemberNotFound
}

func (r *moderationRepo) SetMemberSilenced(_ context.Context, _, userID domainshared.ID, silenced bool) error {
	return r.SetMemberSilence(context.Background(), r.conversation.ID(), userID, silenced, nil, "")
}

func (r *moderationRepo) SetMemberSilence(_ context.Context, _, userID domainshared.ID, silenced bool, until *time.Time, reason string) error {
	for _, member := range r.members {
		if member.UserID().Equal(userID) && member.IsActive() {
			member.SetSilence(silenced, until, reason)
			return nil
		}
	}
	return domainchat.ErrMemberNotFound
}

func (r *moderationRepo) SetMemberRole(_ context.Context, _, userID domainshared.ID, role domainchat.MemberRole) error {
	for _, member := range r.members {
		if member.UserID().Equal(userID) && member.IsActive() {
			member.SetRole(role)
			return nil
		}
	}
	return domainchat.ErrMemberNotFound
}

func (r *moderationRepo) RemoveMember(_ context.Context, in domainchat.RemoveMemberInput) error {
	userID, now := in.UserID, in.At
	for _, member := range r.members {
		if member.UserID().Equal(userID) && member.IsActive() {
			member.Leave(now)
			return nil
		}
	}
	return domainchat.ErrMemberNotFound
}

func (r *moderationRepo) FindMessageByIdempotency(context.Context, domainshared.ID, domainshared.ID, string) (*domainchat.Message, error) {
	return nil, domainchat.ErrMessageNotFound
}

func (r *moderationRepo) FindMessage(_ context.Context, _, messageID domainshared.ID) (*domainchat.Message, error) {
	for _, m := range r.messages {
		if m.ID().Equal(messageID) {
			return m, nil
		}
	}
	return nil, domainchat.ErrMessageNotFound
}

func (r *moderationRepo) SaveMessage(_ context.Context, message *domainchat.Message, recipientIDs []domainshared.ID, payload map[string]any) ([]domainchat.Event, error) {
	r.messages = append(r.messages, message)
	return r.SaveEvent(context.Background(), recipientIDs, domainchat.EventMessageCreated, payload)
}

func (r *moderationRepo) SaveEvent(_ context.Context, userIDs []domainshared.ID, eventType domainchat.ChatEventType, payload map[string]any) ([]domainchat.Event, error) {
	out := make([]domainchat.Event, 0, len(userIDs))
	for _, id := range userIDs {
		ev := domainchat.Event{UserID: id, Type: eventType, Payload: payload, CreatedAt: time.Now()}
		r.events = append(r.events, ev)
		out = append(out, ev)
	}
	return out, nil
}

type noopReactionStore struct {
	domainchatreaction.Store
	added int
}

func (s *noopReactionStore) Add(context.Context, domainshared.ID, domainshared.ID, int32) error {
	s.added++
	return nil
}

func (s *noopReactionStore) Remove(context.Context, domainshared.ID, domainshared.ID, int32) error {
	return nil
}

func newModerationFixture(t *testing.T, kind domainchat.ConversationKind) (*Service, *moderationRepo, *fakeUserStore, domainshared.ID, domainshared.ID, domainshared.ID, domainshared.ID, domainshared.ID) {
	t.Helper()
	now := time.Date(2026, 12, 28, 12, 0, 0, 0, time.UTC)
	owner, admin, guest, bot := domainshared.NewID(), domainshared.NewID(), domainshared.NewID(), domainshared.NewID()
	conv, err := domainchat.NewConversation(kind, owner, "测试房间", now)
	require.NoError(t, err)
	repo := &moderationRepo{conversation: conv}
	roles := map[domainshared.ID]domainchat.MemberRole{
		owner: domainchat.MemberOwner,
		admin: domainchat.MemberMember,
		guest: domainchat.MemberMember,
		bot:   domainchat.MemberMember,
	}
	for id, role := range roles {
		m, err := domainchat.NewMember(conv.ID(), id, role, now)
		require.NoError(t, err)
		repo.members = append(repo.members, m)
	}
	users := newFakeUserStore()
	users.users[owner] = newReplyUser(owner, "owner")
	users.users[admin] = newReplyUser(admin, "admin_user")
	users.users[guest] = newReplyUser(guest, "guest")
	botEmail, err := domainuser.ParseEmail("bot+" + bot.String() + "@" + domainuser.BotUserEmailDomain)
	require.NoError(t, err)
	botName, err := domainuser.ParseUsername("helper_bot")
	require.NoError(t, err)
	users.users[bot] = domainuser.NewUser(bot, botEmail, botName, domainuser.PasswordHash{})

	reactions := &noopReactionStore{}
	svc := NewService(repo, users, nil, nil, nil, "", func() time.Time { return now }, nil, reactions, nil, nil)
	return svc, repo, users, conv.ID(), owner, admin, guest, bot
}

func TestSetMemberSilenced_RoomOwnerAdminAndBlocksActions(t *testing.T) {
	svc, repo, _, convID, owner, admin, guest, _ := newModerationFixture(t, domainchat.ConversationRoom)
	ctx := context.Background()

	// 普通成员无权禁言
	_, err := svc.SetMemberSilenced(ctx, SetMemberSilencedInput{
		ActorID: admin, ConversationID: convID, TargetUserID: guest, Silenced: true,
	})
	assert.Error(t, err)

	// 房主将 admin 提升为房间管理员
	promoted, err := svc.SetMemberRole(ctx, SetMemberRoleInput{
		ActorID: owner, ConversationID: convID, TargetUserID: admin, Role: domainchat.MemberAdmin,
	})
	require.NoError(t, err)
	assert.Equal(t, "admin", promoted.Role)

	// 房间管理员可以限时禁言普通成员并附带原因
	dur := int64(3600)
	muted, err := svc.SetMemberSilenced(ctx, SetMemberSilencedInput{
		ActorID:         admin,
		ConversationID:  convID,
		TargetUserID:    guest,
		Silenced:        true,
		DurationSeconds: &dur,
		Reason:          "刷屏",
	})
	require.NoError(t, err)
	assert.False(t, muted.CanSpeak)
	require.NotNil(t, muted.SilencedUntil)
	assert.Equal(t, "刷屏", muted.SilencedReason)
	require.NotEmpty(t, repo.messages)
	assert.Contains(t, repo.messages[len(repo.messages)-1].Content(), "已被禁言（1 小时，原因：刷屏）")

	// 房间管理员不能禁言房主
	_, err = svc.SetMemberSilenced(ctx, SetMemberSilencedInput{
		ActorID: admin, ConversationID: convID, TargetUserID: owner, Silenced: true,
	})
	assert.Error(t, err)

	// 被禁言成员无法发消息、编辑或加表情反应
	_, err = svc.SendMessage(ctx, SendMessageInput{
		UserID: guest, ConversationID: convID, Type: domainchat.MessageText, Content: "hello", IdempotencyKey: "k1",
	})
	assert.Error(t, err)
	assert.Contains(t, err.Error(), "刷屏")

	existingMsg, err := domainchat.NewTextMessage(convID, guest, "old", "k0", time.Now(), nil)
	require.NoError(t, err)
	repo.messages = append(repo.messages, existingMsg)

	_, err = svc.EditMessage(ctx, EditMessageInput{
		UserID: guest, ConversationID: convID, MessageID: existingMsg.ID(), Content: "new",
	})
	assert.Error(t, err)

	err = svc.AddMessageReaction(ctx, AddMessageReactionInput{
		UserID: guest, ConversationID: convID, MessageID: existingMsg.ID(), EmojiID: 1,
	})
	assert.Error(t, err)

	// 解除禁言后恢复
	unmuted, err := svc.SetMemberSilenced(ctx, SetMemberSilencedInput{
		ActorID: owner, ConversationID: convID, TargetUserID: guest, Silenced: false,
	})
	require.NoError(t, err)
	assert.True(t, unmuted.CanSpeak)
	assert.Nil(t, unmuted.SilencedUntil)
	assert.Empty(t, unmuted.SilencedReason)
}

func TestSetMemberRole_AndAdminRemoveHierarchy(t *testing.T) {
	svc, _, _, convID, owner, admin, guest, bot := newModerationFixture(t, domainchat.ConversationRoom)
	ctx := context.Background()

	// 不能把机器人设为房间管理员
	_, err := svc.SetMemberRole(ctx, SetMemberRoleInput{
		ActorID: owner, ConversationID: convID, TargetUserID: bot, Role: domainchat.MemberAdmin,
	})
	assert.Error(t, err)

	// 提升 admin
	_, err = svc.SetMemberRole(ctx, SetMemberRoleInput{
		ActorID: owner, ConversationID: convID, TargetUserID: admin, Role: domainchat.MemberAdmin,
	})
	require.NoError(t, err)

	// 房间管理员不能移除房主
	assert.Error(t, svc.RemoveMember(ctx, RemoveMemberInput{ActorID: admin, ConversationID: convID, TargetUserID: owner}))
	// 房间管理员可以移除普通成员
	assert.NoError(t, svc.RemoveMember(ctx, RemoveMemberInput{ActorID: admin, ConversationID: convID, TargetUserID: guest}))
}

func TestModeration_ChannelPermissionAndMirrorRoomRejection(t *testing.T) {
	svc, _, _, chanID, _, mod, guest, _ := newModerationFixture(t, domainchat.ConversationChannel)
	ctx := context.Background()

	// 普通用户无 chat:manage 不能在频道禁言
	_, err := svc.SetMemberSilenced(ctx, SetMemberSilencedInput{
		ActorID: mod, ConversationID: chanID, TargetUserID: guest, Silenced: true, CanManageChannel: false,
	})
	assert.Error(t, err)

	// 持有 chat:manage 可以在频道禁言
	muted, err := svc.SetMemberSilenced(ctx, SetMemberSilencedInput{
		ActorID: mod, ConversationID: chanID, TargetUserID: guest, Silenced: true, CanManageChannel: true,
	})
	require.NoError(t, err)
	assert.False(t, muted.CanSpeak)

	// 镜像联邦房间禁止本地发起禁言与角色调整
	roomSvc, _, _, roomID, owner, _, roomGuest, _ := newModerationFixture(t, domainchat.ConversationRoom)
	roomSvc.WithFederationRoom(func(context.Context, uuid.UUID) (v1.Room, error) {
		return v1.Room{LocalRoomID: roomID.String(), Federated: true, Role: v1.FederationRoleMirror}, nil
	})
	_, err = roomSvc.SetMemberSilenced(ctx, SetMemberSilencedInput{
		ActorID: owner, ConversationID: roomID, TargetUserID: roomGuest, Silenced: true,
	})
	assert.Error(t, err)
	_, err = roomSvc.SetMemberRole(ctx, SetMemberRoleInput{
		ActorID: owner, ConversationID: roomID, TargetUserID: roomGuest, Role: domainchat.MemberAdmin,
	})
	assert.Error(t, err)
}

func TestUserSiteBadges_LocalAndFederatedShadow(t *testing.T) {
	now := time.Now()
	makeUser := func(name string, role domainuser.Role, isRoot bool, fedID string, badges []domainuser.SiteBadge) *domainuser.User {
		email, err := domainuser.ParseEmail(name + "@example.com")
		require.NoError(t, err)
		uname, err := domainuser.ParseUsername(name)
		require.NoError(t, err)
		u := domainuser.ReconstructUser(domainshared.NewID(), email, uname, domainuser.DisplayName{}, domainuser.PasswordHash{}, "", "", "", role, nil, nil, nil, isRoot, true, true, time.Time{}, now, now)
		if fedID != "" {
			u.WithFederationIdentity(fedID, false).WithFederationBadges(badges)
		}
		return u
	}

	rootDTO := userToDTO(makeUser("rootuser", domainuser.RoleSuperAdmin, true, "", nil))
	assert.Equal(t, []domainuser.SiteBadge{{Label: "站长", Tone: "accent"}}, rootDTO.SiteBadges)

	superDTO := userToDTO(makeUser("superuser", domainuser.RoleSuperAdmin, false, "", nil))
	assert.Equal(t, []domainuser.SiteBadge{{Label: "超管", Tone: "accent"}}, superDTO.SiteBadges)

	adminDTO := userToDTO(makeUser("adminuser", domainuser.RoleAdmin, false, "", nil))
	assert.Equal(t, []domainuser.SiteBadge{{Label: "管理员", Tone: "accent"}}, adminDTO.SiteBadges)

	normalDTO := userToDTO(makeUser("normaluser", domainuser.RoleUser, false, "", nil))
	assert.Empty(t, normalDTO.SiteBadges)

	shadowDTO := userToDTO(makeUser("shadowuser", domainuser.RoleUser, false, "alice@peer.example", []domainuser.SiteBadge{
		{Label: " 协管 ", Tone: "accent"},
		{Label: "", Tone: "danger"},
		{Label: "版主", Tone: "unknown"},
	}))
	assert.Equal(t, []domainuser.SiteBadge{
		{Label: "协管", Tone: "accent"},
		{Label: "版主", Tone: ""},
	}, shadowDTO.SiteBadges)
}
