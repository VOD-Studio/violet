package mofubot

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

const taskExecuteFunction = "task_execute"

type clientGuardTasks struct {
	client GuardTaskClient
}

func (c clientGuardTasks) ListForUser(ctx context.Context, userID string) ([]GuardTaskDTO, error) {
	return c.client.ListGuardTasks(ctx, userID)
}

func (c clientGuardTasks) Create(ctx context.Context, in CreateGuardTaskInput) (GuardTaskDTO, error) {
	return c.client.CreateGuardTask(ctx, in)
}

func (c clientGuardTasks) Toggle(ctx context.Context, userID, taskID string) (GuardTaskDTO, error) {
	return c.client.ToggleGuardTask(ctx, userID, taskID)
}

func (c clientGuardTasks) Delete(ctx context.Context, userID, taskID string) error {
	return c.client.DeleteGuardTask(ctx, userID, taskID)
}

// MemberModerated 异步将群成员禁言或踢出事件上报给 MofuBot，触发匹配的自动守护任务。
func (r *Rooms) MemberModerated(ev appchat.MemberModerationEvent) {
	if ev.EventID == "" || ev.ConversationID.IsZero() || ev.TargetUserID.IsZero() {
		return
	}
	if ev.Action != "mute" && ev.Action != "kick" {
		return
	}
	r.enqueue(ev.ConversationID.String(), func(ctx context.Context) error {
		return r.reportModerationEvent(ctx, ev)
	})
}

func (r *Rooms) reportModerationEvent(ctx context.Context, ev appchat.MemberModerationEvent) error {
	gtc, ok := r.client.(GuardTaskClient)
	if !ok {
		return nil
	}
	bot, err := r.account(ctx)
	if err != nil || bot == nil {
		return err
	}
	// 忽略机器人自己发起的操作，也忽略作用在机器人自身上的事件。
	if ev.ActorUserID.Equal(bot.UserID()) || ev.TargetUserID.Equal(bot.UserID()) {
		return nil
	}
	if ev.ActorFederationID != "" && r.peers != nil {
		if resolver, ok := r.peers.(peerAddressResolver); ok && ev.ActorFederationID == resolver.LocalAddress(bot.UserID().String()) {
			return nil
		}
	}
	conv, err := r.Members.FindByIDForMember(ctx, ev.ConversationID, bot.UserID())
	if err != nil || conv == nil || conv.Kind() == domainchat.ConversationDirect || conv.IsArchived() {
		return nil
	}
	out := ChatEvent{
		EventID:      ev.EventID,
		RoomID:       ev.ConversationID.String(),
		RoomName:     cmp.Or(strings.TrimSpace(ev.ConversationName), strings.TrimSpace(conv.Title())),
		TargetUserID: ev.TargetUserID.String(),
		TargetName:   strings.TrimSpace(ev.TargetName),
		Reason:       strings.TrimSpace(ev.Reason),
		OccurredAt:   ev.OccurredAt,
	}
	if !ev.ActorUserID.IsZero() {
		out.ActorUserID = ev.ActorUserID.String()
	} else {
		out.ActorUserID = ev.ActorFederationID
	}
	switch ev.Action {
	case "mute":
		out.Type = "member.muted"
		out.Muted = true
	case "kick":
		out.Type = "member.kicked"
	default:
		return nil
	}
	return gtc.ReportChatEvent(ctx, out)
}

type taskExecuteArgs struct {
	TaskID         string `json:"task_id"`
	RoomID         string `json:"room_id"`
	RoomName       string `json:"room_name,omitempty"`
	Action         string `json:"action"`
	TargetUserID   string `json:"target_user_id"`
	TargetName     string `json:"target_name,omitempty"`
	CreatorUserID  string `json:"creator_user_id"`
	TriggerEventID string `json:"trigger_event_id"`
}

// executeGuardTask 响应 MofuBot 派发的自动守护执行请求：严格复核创建人当前权限后在本地或跨站群执行恢复。
func (r *Rooms) executeGuardTask(ctx context.Context, call Call) Result {
	var args taskExecuteArgs
	if err := json.Unmarshal(call.Arguments, &args); err != nil {
		return failure("invalid_arguments", "自动守护参数格式无效")
	}
	args.RoomID = strings.TrimSpace(args.RoomID)
	args.Action = strings.TrimSpace(args.Action)
	args.TargetUserID = strings.TrimSpace(args.TargetUserID)
	args.CreatorUserID = strings.TrimSpace(args.CreatorUserID)
	args.TriggerEventID = strings.TrimSpace(args.TriggerEventID)
	if args.RoomID == "" || args.TargetUserID == "" || args.CreatorUserID == "" || (args.Action != "unmute" && args.Action != "invite") {
		return failure("invalid_arguments", "自动守护参数不完整")
	}

	bot, err := r.account(ctx)
	if err != nil || bot == nil {
		return failure("unavailable", "机器人账号不可用")
	}
	creatorUID, err := shared.ParseID(args.CreatorUserID)
	if err != nil {
		return failure("forbidden", "任务创建人无效")
	}
	users, err := r.Users.FindByIDs(ctx, []shared.ID{creatorUID})
	if err != nil || len(users) != 1 || !users[0].IsActive() || users[0].IsBot() || users[0].IsShadow() {
		return failure("forbidden", "任务创建人账号不可用")
	}
	creator := users[0]

	// 只允许站长或目标群群主/管理员配置的守护任务执行；非站长为他人恢复时还须当前在群内。
	includeKicked := args.CreatorUserID == args.TargetUserID || r.IsAdmin(creator)
	rooms, err := r.eligibleRooms(ctx, bot.UserID(), creator, includeKicked)
	if err != nil {
		return failure("internal", "暂时无法核对群聊权限")
	}
	idx := slices.IndexFunc(rooms, func(rm eligibleRoom) bool { return rm.ID.String() == args.RoomID })
	if idx < 0 {
		return failure("forbidden", "创建人已不具备该群的管理资格，守护任务未执行")
	}
	rm := rooms[idx]

	if err := r.executeDirectModeration(ctx, bot.UserID(), rm, args.CreatorUserID, args.TargetUserID, args.Action, "auto", args.TriggerEventID); err != nil {
		msg := err.Error()
		var de *shared.DomainError
		if errors.As(err, &de) && de.Message != "" {
			msg = de.Message
		}
		return failure("execution_failed", msg)
	}
	roomLabel := cmp.Or(strings.TrimSpace(rm.Title), strings.TrimSpace(args.RoomName))
	var reply string
	if args.Action == "unmute" {
		reply = fmt.Sprintf("检测到你在「%s」被禁言，已按守护任务为你解除禁言。", roomLabel)
	} else {
		reply = fmt.Sprintf("检测到你在「%s」被移出群聊，已按守护任务为你重新邀请进群。", roomLabel)
	}
	raw, _ := json.Marshal(map[string]any{"done": true, "reply": reply})
	return Result{Status: "ok", Content: raw}
}
