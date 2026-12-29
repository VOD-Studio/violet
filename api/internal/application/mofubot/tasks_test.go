package mofubot

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

type guardClientStub struct {
	*fakeBot
	reported []ChatEvent
	tasks    []GuardTaskDTO
}

func (c *guardClientStub) ReportChatEvent(_ context.Context, ev ChatEvent) error {
	c.reported = append(c.reported, ev)
	return nil
}

func (c *guardClientStub) ListGuardTasks(_ context.Context, _ string) ([]GuardTaskDTO, error) {
	return c.tasks, nil
}

func (c *guardClientStub) CreateGuardTask(_ context.Context, in CreateGuardTaskInput) (GuardTaskDTO, error) {
	t := GuardTaskDTO{
		ID:            "task_1",
		CreatorUserID: in.CreatorUserID,
		DMRoomID:      in.DMRoomID,
		RoomID:        in.RoomID,
		RoomName:      in.RoomName,
		Peer:          in.Peer,
		TargetUserID:  in.TargetUserID,
		TargetName:    in.TargetName,
		Triggers:      in.Triggers,
		Enabled:       true,
	}
	c.tasks = append(c.tasks, t)
	return t, nil
}

func (c *guardClientStub) ToggleGuardTask(_ context.Context, _, taskID string) (GuardTaskDTO, error) {
	for i := range c.tasks {
		if c.tasks[i].ID == taskID {
			c.tasks[i].Enabled = !c.tasks[i].Enabled
			return c.tasks[i], nil
		}
	}
	return GuardTaskDTO{}, shared.NotFound("守护任务")
}

func (c *guardClientStub) DeleteGuardTask(_ context.Context, _, taskID string) error {
	for i := range c.tasks {
		if c.tasks[i].ID == taskID {
			c.tasks = append(c.tasks[:i], c.tasks[i+1:]...)
			return nil
		}
	}
	return shared.NotFound("守护任务")
}

func TestRoomsReportModerationEventFiltersSelfAndNonMemberRooms(t *testing.T) {
	now := time.Date(2026, 12, 29, 10, 0, 0, 0, time.UTC)
	botUser := roomUser(t, "mofu", "Mofu", true)
	adminUser := roomUser(t, "admin", "Admin", false)
	targetUser := roomUser(t, "victim", "Victim", false)
	botID, adminID, targetID := botUser.GetID(), adminUser.GetID(), targetUser.GetID()
	groupID, otherGroupID := shared.NewID(), shared.NewID()

	botRecord, err := domainchat.NewBot(shared.NewID(), botID, "Mofu", nil, now)
	require.NoError(t, err)
	group := domainchat.ReconstructConversation(groupID, adminID, domainchat.ConversationRoom, "本地守护群", nil, now, now)

	rs := &roomSite{
		bot:    botRecord,
		users:  []*domainuser.User{botUser, adminUser, targetUser},
		member: true,
	}
	h := &directChatHarness{
		roomSite: rs,
		convs:    map[shared.ID]*domainchat.Conversation{groupID: group},
		members: map[shared.ID]map[shared.ID]*domainchat.Member{
			groupID: {
				botID:    domainchat.ReconstructMember(groupID, botID, domainchat.MemberMember, now, nil, false),
				targetID: domainchat.ReconstructMember(groupID, targetID, domainchat.MemberAdmin, now, nil, true),
			},
		},
	}

	client := &guardClientStub{fakeBot: &fakeBot{}}
	rooms := NewRooms(client, "mofu", RoomPorts{
		Accounts: rs, Users: rs, Members: h, Chat: h,
		IsAdmin: func(u *domainuser.User) bool { return u.GetID().Equal(adminID) },
	})
	require.NotNil(t, rooms.guardTasks, "GuardTaskClient should auto-wire guardTasks")

	// 机器人自己发起的操作不上报，防止自触发。
	require.NoError(t, rooms.reportModerationEvent(context.Background(), appchat.MemberModerationEvent{
		EventID: "ev_self", Action: "mute", ConversationID: groupID, TargetUserID: targetID, ActorUserID: botID, OccurredAt: now,
	}))
	assert.Empty(t, client.reported)

	// 机器人不在的群不上报。
	require.NoError(t, rooms.reportModerationEvent(context.Background(), appchat.MemberModerationEvent{
		EventID: "ev_other", Action: "mute", ConversationID: otherGroupID, TargetUserID: targetID, ActorUserID: adminID, OccurredAt: now,
	}))
	assert.Empty(t, client.reported)

	// 真实禁言与踢出事件正常上报。
	require.NoError(t, rooms.reportModerationEvent(context.Background(), appchat.MemberModerationEvent{
		EventID: "ev_mute_1", Action: "mute", ConversationID: groupID, ConversationName: "本地守护群",
		TargetUserID: targetID, TargetName: "Victim", ActorUserID: adminID, Reason: "刷屏", OccurredAt: now,
	}))
	require.NoError(t, rooms.reportModerationEvent(context.Background(), appchat.MemberModerationEvent{
		EventID: "ev_kick_1", Action: "kick", ConversationID: groupID, ConversationName: "本地守护群",
		TargetUserID: targetID, TargetName: "Victim", ActorUserID: adminID, OccurredAt: now,
	}))
	require.Len(t, client.reported, 2)
	assert.Equal(t, "member.muted", client.reported[0].Type)
	assert.True(t, client.reported[0].Muted)
	assert.Equal(t, "ev_mute_1", client.reported[0].EventID)
	assert.Equal(t, "member.kicked", client.reported[1].Type)
	assert.Equal(t, "ev_kick_1", client.reported[1].EventID)
}

func TestExecuteGuardTaskVerifiesPermissionAndRecoversLocalRoom(t *testing.T) {
	now := time.Date(2026, 12, 29, 10, 0, 0, 0, time.UTC)
	botUser := roomUser(t, "mofu", "Mofu", true)
	siteAdmin := roomUser(t, "boss", "Boss", false)
	roomAdmin := roomUser(t, "mod", "Mod", false)
	normalUser := roomUser(t, "guest", "Guest", false)
	botID, siteAdminID, roomAdminID, normalUserID := botUser.GetID(), siteAdmin.GetID(), roomAdmin.GetID(), normalUser.GetID()
	groupID := shared.NewID()

	botRecord, err := domainchat.NewBot(shared.NewID(), botID, "Mofu", nil, now)
	require.NoError(t, err)
	group := domainchat.ReconstructConversation(groupID, siteAdminID, domainchat.ConversationRoom, "本地守护群", nil, now, now)
	kickedAt := now.Add(-time.Minute)

	rs := &roomSite{
		bot:    botRecord,
		users:  []*domainuser.User{botUser, siteAdmin, roomAdmin, normalUser},
		member: true,
	}
	h := &directChatHarness{
		roomSite: rs,
		convs:    map[shared.ID]*domainchat.Conversation{groupID: group},
		members: map[shared.ID]map[shared.ID]*domainchat.Member{
			groupID: {
				botID:        domainchat.ReconstructMember(groupID, botID, domainchat.MemberMember, now, nil, false),
				siteAdminID:  domainchat.ReconstructMember(groupID, siteAdminID, domainchat.MemberOwner, now, nil, true),
				roomAdminID:  domainchat.ReconstructMember(groupID, roomAdminID, domainchat.MemberAdmin, now, &kickedAt, false),
				normalUserID: domainchat.ReconstructMember(groupID, normalUserID, domainchat.MemberMember, now, nil, true),
			},
		},
	}

	client := &guardClientStub{fakeBot: &fakeBot{}}
	rooms := NewRooms(client, "mofu", RoomPorts{
		Accounts: rs, Users: rs, Members: h, Chat: h,
		IsAdmin: func(u *domainuser.User) bool { return u.GetID().Equal(siteAdminID) },
	})
	svc := NewService(Config{Secret: []byte("0123456789abcdef0123456789abcdef")}, client, newDirectMemoryStore(), &fakeSite{}, nil).WithRooms(rooms)

	// 1. 普通非群管用户的守护任务必须被拒绝。
	rawDenied, _ := json.Marshal(taskExecuteArgs{
		TaskID: "t_bad", RoomID: groupID.String(), Action: "unmute",
		TargetUserID: normalUserID.String(), CreatorUserID: normalUserID.String(), TriggerEventID: "ev_1",
	})
	res := svc.Execute(context.Background(), Call{
		ID: "call_1", Function: taskExecuteFunction, Own: true, Arguments: rawDenied, ExpiresAt: time.Now().Add(time.Minute),
	})
	assert.Equal(t, "error", res.Status)
	require.NotNil(t, res.Error)
	assert.Equal(t, "forbidden", res.Error.Code)

	// 2. 站长在本地群被禁言 -> 自动解除禁言成功。
	rawUnmute, _ := json.Marshal(taskExecuteArgs{
		TaskID: "t_unmute", RoomID: groupID.String(), Action: "unmute",
		TargetUserID: siteAdminID.String(), CreatorUserID: siteAdminID.String(), TriggerEventID: "ev_2",
	})
	res = svc.Execute(context.Background(), Call{
		ID: "call_2", Function: taskExecuteFunction, Own: true, Arguments: rawUnmute, ExpiresAt: time.Now().Add(time.Minute),
	})
	assert.Equal(t, "ok", res.Status)
	assert.Equal(t, []string{groupID.String() + ":" + siteAdminID.String()}, h.unmuted)

	// 3. 群管被踢出本地群（leftAt 非空）-> 自动重新邀请进群成功。
	rawInvite, _ := json.Marshal(taskExecuteArgs{
		TaskID: "t_invite", RoomID: groupID.String(), Action: "invite",
		TargetUserID: roomAdminID.String(), CreatorUserID: roomAdminID.String(), TriggerEventID: "ev_3",
	})
	res = svc.Execute(context.Background(), Call{
		ID: "call_3", Function: taskExecuteFunction, Own: true, Arguments: rawInvite, ExpiresAt: time.Now().Add(time.Minute),
	})
	assert.Equal(t, "ok", res.Status)
	assert.Equal(t, []string{groupID.String() + ":" + roomAdminID.String()}, h.invited)
}
