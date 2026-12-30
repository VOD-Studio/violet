package gorm

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func TestChatRoomManagementIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner, admin, member, guest := preseedAuthor(t, db), preseedAuthor(t, db), preseedAuthor(t, db), preseedAuthor(t, db)
	repo := NewChatRepository(db)
	notifier := &recordingChatNotifier{}
	now := time.Now().Truncate(time.Microsecond)
	clock := func() time.Time { now = now.Add(time.Millisecond); return now }
	svc := appchat.NewService(repo, NewUserRepository(db), nil, notifier, appchat.NoopPushSender{}, "", clock, nil, nil, nil, nil).WithRooms(repo)
	id := func(value string) shared.ID {
		parsed, err := shared.ParseID(value)
		require.NoError(t, err)
		return parsed
	}
	dto, err := svc.CreateConversation(ctx, appchat.CreateConversationInput{UserID: owner, Kind: chat.ConversationRoom, Title: "湖边", ParticipantIDs: []shared.ID{admin, member}})
	require.NoError(t, err)
	room := id(dto.ID)
	_, err = svc.SetMemberRole(ctx, appchat.SetMemberRoleInput{ActorID: owner, ConversationID: room, TargetUserID: admin, Role: chat.MemberAdmin})
	require.NoError(t, err)
	say := func(user shared.ID, content string) (appchat.MessageDTO, error) {
		return svc.SendMessage(ctx, appchat.SendMessageInput{UserID: user, ConversationID: room, Type: chat.MessageText, Content: content, IdempotencyKey: shared.NewID().String()})
	}
	rules := func(user shared.ID, in appchat.SetRoomRulesInput) error {
		in.UserID, in.ConversationID = user, room
		_, err := svc.SetRoomRules(ctx, in)
		return err
	}
	management := func() appchat.RoomManagementDTO {
		out, err := svc.RoomManagement(ctx, admin, room, false)
		require.NoError(t, err)
		return out
	}
	contents := func(user shared.ID) []string {
		page, err := svc.ListMessages(ctx, user, room, "", 50)
		require.NoError(t, err)
		var out []string
		for _, item := range page.Items {
			if item.Type != string(chat.MessageSystem) {
				out = append(out, item.Content)
			}
		}
		return out
	}

	t.Run("全员禁言只留房主和房管", func(t *testing.T) {
		assert.Error(t, rules(member, appchat.SetRoomRulesInput{OnlyAdminsSpeak: new(true)}))
		require.NoError(t, rules(admin, appchat.SetRoomRulesInput{OnlyAdminsSpeak: new(true)}))
		_, err := say(member, "能说吗")
		assert.ErrorContains(t, err, "只有房主和房管能说话")
		_, err = say(admin, "开会")
		require.NoError(t, err)
		require.NoError(t, rules(owner, appchat.SetRoomRulesInput{OnlyAdminsSpeak: new(false)}))
	})

	t.Run("慢速模式按人计时，转发附的话算同一次", func(t *testing.T) {
		require.NoError(t, rules(owner, appchat.SetRoomRulesInput{SlowModeSeconds: new(10)}))
		source, err := say(member, "第一条")
		require.NoError(t, err)
		_, err = say(member, "太快了")
		assert.ErrorContains(t, err, "慢速模式，10 秒后能再发")
		_, err = say(owner, "房主不受限")
		require.NoError(t, err)
		now = now.Add(11 * time.Second)
		forward := appchat.ForwardMessageInput{UserID: member, ConversationID: room, MessageID: id(source.ID), TargetIDs: []shared.ID{room}, Comment: "再看看", IdempotencyKey: "f"}
		sent, err := svc.ForwardMessage(ctx, forward)
		require.NoError(t, err)
		assert.Len(t, sent, 2)
		_, err = svc.ForwardMessage(ctx, forward)
		require.NoError(t, err, "重试不再计时")
		// 固定时间，每轮只差并发；两轮之间隔够时间。
		burst := now
		for range 20 {
			burst = burst.Add(time.Minute)
			together := appchat.NewService(repo, NewUserRepository(db), nil, &recordingChatNotifier{}, appchat.NoopPushSender{}, "", func() time.Time { return burst }, nil, nil, nil, nil).WithRooms(repo)
			var sent atomic.Int32
			var wg sync.WaitGroup
			for range 5 {
				wg.Go(func() {
					if _, err := together.SendMessage(ctx, appchat.SendMessageInput{UserID: member, ConversationID: room, Type: chat.MessageText, Content: "抢着说", IdempotencyKey: shared.NewID().String()}); err == nil {
						sent.Add(1)
					}
				})
			}
			wg.Wait()
			require.EqualValues(t, 1, sent.Load(), "同时发出的只有一条能通过")
		}
		now = burst
		require.NoError(t, rules(owner, appchat.SetRoomRulesInput{SlowModeSeconds: new(0)}))
	})

	t.Run("进房先同意", func(t *testing.T) {
		require.NoError(t, rules(owner, appchat.SetRoomRulesInput{JoinApproval: new(true)}))
		pending, err := svc.InviteMember(ctx, member, room, guest)
		require.NoError(t, err)
		assert.True(t, pending)
		assert.Contains(t, notifier.pushed[admin], string(chat.EventManagementUpdated))
		assert.NotContains(t, notifier.pushed[member], string(chat.EventManagementUpdated))
		require.Len(t, management().JoinRequests, 1)
		assert.Equal(t, member.String(), management().JoinRequests[0].InvitedBy.ID)
		require.NoError(t, svc.DecideJoinRequest(ctx, admin, room, guest, false))
		_, err = svc.GetConversation(ctx, guest, room)
		assert.ErrorIs(t, err, chat.ErrConversationNotFound)
		_, err = svc.InviteMember(ctx, member, room, guest)
		require.NoError(t, err)
		ban := model.ChatRoomBan{ConversationID: room.UUID(), UserID: guest.UUID(), BannedBy: new(owner.UUID()), CreatedAt: now}
		require.NoError(t, db.Create(&ban).Error)
		assert.Error(t, svc.DecideJoinRequest(ctx, admin, room, guest, true))
		assert.Len(t, management().JoinRequests, 1, "没加入成功时申请还在")
		require.NoError(t, svc.UnbanMember(ctx, admin, room, guest))
		require.NoError(t, svc.DecideJoinRequest(ctx, admin, room, guest, true))
		_, err = svc.GetConversation(ctx, guest, room)
		require.NoError(t, err)
		assert.Empty(t, management().JoinRequests)
	})

	t.Run("举报合在一条消息下，处理后不再列出", func(t *testing.T) {
		bad, err := say(guest, "加我看片")
		require.NoError(t, err)
		require.NoError(t, svc.ReportMessage(ctx, member, room, id(bad.ID), "骂人或骚扰"))
		require.NoError(t, svc.ReportMessage(ctx, member, room, id(bad.ID), "广告或骗钱"))
		require.NoError(t, svc.ReportMessage(ctx, owner, room, id(bad.ID), "广告或骗钱"))
		reports := management().Reports
		require.Len(t, reports, 1)
		require.Len(t, reports[0].Reasons, 2)
		assert.Equal(t, "广告或骗钱", reports[0].Reasons[0].Reason)
		assert.Error(t, svc.ResolveReports(ctx, member, room, id(bad.ID), false))
		require.NoError(t, svc.ResolveReports(ctx, admin, room, id(bad.ID), false))
		assert.Empty(t, management().Reports)
	})

	t.Run("移出后还能翻旧消息，看不到新的", func(t *testing.T) {
		require.NoError(t, svc.RemoveMember(ctx, appchat.RemoveMemberInput{ActorID: admin, ConversationID: room, TargetUserID: member}))
		before := contents(member)
		fresh, err := say(owner, "移出以后的话")
		require.NoError(t, err)
		assert.Equal(t, before, contents(member))
		assert.Contains(t, before, "第一条")
		got, err := svc.GetConversation(ctx, member, room)
		require.NoError(t, err)
		require.NotNil(t, got.Removed)
		assert.Equal(t, admin.String(), got.Removed.By.ID)
		assert.NotEqual(t, "移出以后的话", got.LastMessage.Content)
		list, err := svc.ListConversations(ctx, member, "", 20)
		require.NoError(t, err)
		require.Len(t, list.Items, 1)
		assert.NotEqual(t, "移出以后的话", list.Items[0].LastMessage.Content)
		assert.Zero(t, list.Items[0].UnreadCount)
		found, err := svc.SearchMessages(ctx, member, room, "以后", "", "", 10)
		require.NoError(t, err)
		assert.Empty(t, found.Items)
		_, err = svc.ForwardMessage(ctx, appchat.ForwardMessageInput{UserID: member, ConversationID: room, MessageID: id(fresh.ID), TargetIDs: []shared.ID{room}, IdempotencyKey: "x"})
		assert.ErrorIs(t, err, chat.ErrMessageNotFound)
		_, err = say(member, "还能说吗")
		assert.ErrorIs(t, err, chat.ErrConversationNotFound)

		require.NoError(t, svc.LeaveConversation(ctx, member, room))
		_, err = svc.GetConversation(ctx, member, room)
		assert.ErrorIs(t, err, chat.ErrConversationNotFound)
	})

	t.Run("移出时删掉消息并不再让他加入", func(t *testing.T) {
		require.NoError(t, svc.RemoveMember(ctx, appchat.RemoveMemberInput{ActorID: owner, ConversationID: room, TargetUserID: guest, ClearMessages: true, Ban: true}))
		assert.NotContains(t, contents(owner), "", "不留下占位")
		assert.NotContains(t, contents(owner), "加我看片")
		assert.Contains(t, notifier.pushed[admin], string(chat.EventMessagesCleared))
		_, err := svc.InviteMember(ctx, owner, room, guest)
		assert.ErrorContains(t, err, "名单")
		require.Len(t, management().Banned, 1)
		require.NoError(t, svc.UnbanMember(ctx, owner, room, guest))
		_, err = svc.InviteMember(ctx, owner, room, guest)
		require.NoError(t, err)
		got, err := svc.GetConversation(ctx, guest, room)
		require.NoError(t, err)
		assert.Nil(t, got.Removed)
	})

	t.Run("转让房主后自己成为房管", func(t *testing.T) {
		assert.Error(t, svc.TransferOwner(ctx, admin, room, guest))
		require.NoError(t, svc.TransferOwner(ctx, owner, room, admin))
		members, err := svc.ListMembers(ctx, owner, room)
		require.NoError(t, err)
		roles := map[string]string{}
		for _, item := range members {
			roles[item.User.ID] = item.Role
		}
		assert.Equal(t, map[string]string{owner.String(): "admin", admin.String(): "owner", guest.String(): "member"}, roles)
		logs := management().Logs
		assert.Equal(t, "transfer", logs[0].Action)
		assert.Equal(t, admin.String(), logs[0].Target.ID)
	})
}

func TestChatPinnedConversationLimitIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	user, friend := preseedAuthor(t, db), preseedAuthor(t, db)
	repo := NewChatRepository(db)
	svc := appchat.NewService(repo, NewUserRepository(db), nil, &recordingChatNotifier{}, appchat.NoopPushSender{}, "", nil, nil, nil, nil, nil)
	const extra = 5
	rooms := make([]shared.ID, chat.MaxPinnedConversations-1+extra)
	for i := range rooms {
		dto, err := svc.CreateConversation(ctx, appchat.CreateConversationInput{UserID: user, Kind: chat.ConversationRoom, Title: "房间", ParticipantIDs: []shared.ID{friend}})
		require.NoError(t, err)
		rooms[i], err = shared.ParseID(dto.ID)
		require.NoError(t, err)
	}
	now := time.Now()
	for _, room := range rooms[extra:] {
		require.NoError(t, repo.SetMemberPinned(ctx, room, user, &now))
	}
	// 第一轮多半在等新连接，错开了；多来几轮才真的同时到。
	for range 20 {
		errs := make([]error, extra)
		start := make(chan struct{})
		var wg sync.WaitGroup
		for i := range extra {
			wg.Go(func() {
				<-start
				errs[i] = repo.SetMemberPinned(ctx, rooms[i], user, &now)
			})
		}
		close(start)
		wg.Wait()
		pinned := 0
		for i, err := range errs {
			if err == nil {
				pinned++
				require.NoError(t, repo.SetMemberPinned(ctx, rooms[i], user, nil))
			}
		}
		require.Equal(t, 1, pinned, "同时置顶时只有最后一个名额")
	}
}

// 服务层核对身份之后、写入之前，别人的操作可能已经生效；写入时要再守一次。
func TestChatRoomLateWritesIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner, admin, member := preseedAuthor(t, db), preseedAuthor(t, db), preseedAuthor(t, db)
	repo := NewChatRepository(db)
	svc := appchat.NewService(repo, NewUserRepository(db), nil, &recordingChatNotifier{}, appchat.NoopPushSender{}, "", nil, nil, nil, nil, nil).WithRooms(repo)
	newRoom := func(t *testing.T) shared.ID {
		dto, err := svc.CreateConversation(ctx, appchat.CreateConversationInput{UserID: owner, Kind: chat.ConversationRoom, Title: "湖边", ParticipantIDs: []shared.ID{admin, member}})
		require.NoError(t, err)
		room, err := shared.ParseID(dto.ID)
		require.NoError(t, err)
		return room
	}
	remove := func(room shared.ID, ban bool) error {
		return repo.RemoveMember(ctx, chat.RemoveMemberInput{ConversationID: room, UserID: member, ActorID: admin, Ban: ban, At: time.Now()})
	}
	requireOwner := func(t *testing.T, room, want shared.ID) {
		conversation, err := repo.FindByIDForMember(ctx, room, want)
		require.NoError(t, err)
		assert.Equal(t, want, conversation.OwnerID())
		row, err := repo.FindMember(ctx, room, want)
		require.NoError(t, err)
		assert.True(t, row.IsActive())
		assert.Equal(t, chat.MemberOwner, row.Role())
	}

	t.Run("接手的人已被移出时不转让", func(t *testing.T) {
		room := newRoom(t)
		require.NoError(t, remove(room, false))
		require.ErrorIs(t, repo.TransferOwnership(ctx, room, owner, member, time.Now()), chat.ErrMemberNotFound)
		requireOwner(t, room, owner)
	})

	t.Run("刚接手的房主不会被移出、降级、禁言或直接离开", func(t *testing.T) {
		room := newRoom(t)
		require.NoError(t, repo.TransferOwnership(ctx, room, owner, member, time.Now()))
		require.Error(t, remove(room, true))
		require.Error(t, repo.SetMemberRole(ctx, room, member, chat.MemberAdmin))
		require.Error(t, repo.SetMemberSilence(ctx, room, member, true, nil, ""))
		require.Error(t, repo.LeaveMember(chat.WithFederationActor(ctx, member), room, member, chat.MemberMember, time.Now()))
		requireOwner(t, room, member)
		banned, err := repo.IsBanned(ctx, room, member)
		require.NoError(t, err)
		assert.False(t, banned)
	})

	t.Run("转让与移出同时发生时总有一位在场的房主", func(t *testing.T) {
		for range 10 {
			room := newRoom(t)
			var wg sync.WaitGroup
			var transferred error
			wg.Go(func() { transferred = repo.TransferOwnership(ctx, room, owner, member, time.Now()) })
			wg.Go(func() { _ = remove(room, false) })
			wg.Wait()
			if transferred == nil {
				requireOwner(t, room, member)
			} else {
				requireOwner(t, room, owner)
			}
		}
	})

	t.Run("刚进名单的人加不回来，已经在里面的人身份不变", func(t *testing.T) {
		room := newRoom(t)
		join := func(user shared.ID) error {
			row, err := chat.NewMember(room, user, chat.MemberMember, time.Now())
			require.NoError(t, err)
			return repo.SaveMember(chat.WithFederationActor(ctx, admin), row)
		}
		require.NoError(t, join(owner))
		requireOwner(t, room, owner)
		require.NoError(t, remove(room, true))
		require.ErrorIs(t, join(member), chat.ErrMemberBanned)
	})

	t.Run("同时改不同的规则互不覆盖", func(t *testing.T) {
		room := newRoom(t)
		require.NoError(t, repo.SaveRules(ctx, room, chat.RoomRules{}, chat.RoomRules{OnlyAdminsSpeak: true}))
		require.NoError(t, repo.SaveRules(ctx, room, chat.RoomRules{}, chat.RoomRules{SlowModeSeconds: 60}))
		conversation, err := repo.FindByIDForMember(ctx, room, owner)
		require.NoError(t, err)
		assert.Equal(t, chat.RoomRules{OnlyAdminsSpeak: true, SlowModeSeconds: 60}, conversation.Rules())
	})
}
