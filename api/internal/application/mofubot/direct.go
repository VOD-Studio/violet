package mofubot

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/rs/zerolog/log"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	domain "violet-api/internal/domain/mofubot"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

const (
	actionPath    = "/chat/action/"
	actionText    = "请选择操作："
	actionTTL     = 30 * time.Minute
	actionDoneTTL = 24 * time.Hour
	actionLockTTL = 20 * time.Second
	cmdPrefix     = "cmd_"
	dmPrefix      = "dm_"
	maxDirectRoom = 200
)

// directRoomLister 是 RoomMembers 的可选扩展接口，供私聊指令列出机器人所在的群。
type directRoomLister interface {
	ListForMember(ctx context.Context, userID shared.ID, cursor *domainchat.ConversationCursor, limit int) ([]*domainchat.Conversation, error)
}

// botModerator 是 RoomChat 的可选扩展接口，供机器人在本站权威群执行解禁与邀请。
type botModerator interface {
	UnmuteMemberByBot(ctx context.Context, botUserID, conversationID, targetUserID shared.ID) error
	InviteMemberByBot(ctx context.Context, botUserID, conversationID, inviteeID shared.ID) error
}

// peerAddressResolver 是 PeerRooms 的可选扩展接口，返回本站用户的联邦地址。
type peerAddressResolver interface {
	LocalAddress(localUserID string) string
}

// GuardTaskPort 是私聊任务卡片和任务管理接口与事件守护任务引擎之间的协作端口（由 Phase 3 实现并注入）。
type GuardTaskPort interface {
	ListForUser(ctx context.Context, userID string) ([]GuardTaskDTO, error)
	Create(ctx context.Context, in CreateGuardTaskInput) (GuardTaskDTO, error)
	Toggle(ctx context.Context, userID, taskID string) (GuardTaskDTO, error)
	Delete(ctx context.Context, userID, taskID string) error
}

// GuardTaskDTO 描述一条自动守护任务。
type GuardTaskDTO struct {
	ID            string   `json:"id"`
	RoomID        string   `json:"room_id"`
	RoomName      string   `json:"room_name"`
	Peer          string   `json:"peer,omitempty"`
	TargetUserID  string   `json:"target_user_id"`
	TargetName    string   `json:"target_name"`
	Triggers      []string `json:"triggers"`
	Enabled       bool     `json:"enabled"`
	CreatorUserID string   `json:"creator_user_id"`
	DMRoomID      string   `json:"dm_room_id"`
}

// CreateGuardTaskInput 是创建一条自动守护任务的入参。
type CreateGuardTaskInput struct {
	CreatorUserID string
	DMRoomID      string
	RoomID        string
	RoomName      string
	Peer          string
	TargetUserID  string
	TargetName    string
	Triggers      []string
}

// WithGuardTasks 注入自动守护任务服务。
func (r *Rooms) WithGuardTasks(tasks GuardTaskPort) *Rooms {
	r.guardTasks = tasks
	return r
}

// DirectCommands 返回向 MofuBot 登记的私聊斜杠命令，命中后不经过对话模型直接派发给本站。
func DirectCommands() []SiteCommand {
	return []SiteCommand{
		{
			Name:        "rooms",
			Aliases:     []string{"群列表", "群"},
			Description: "列出你可指挥的群聊",
			Locales:     map[string]string{"en": "List groups you can manage via the bot"},
			DirectOnly:  true,
		},
		{
			Name:        "send",
			Aliases:     []string{"发消息", "群发"},
			Description: "选择群聊并让机器人发送消息，后面可直接跟内容",
			Locales:     map[string]string{"en": "Pick a group and send a message as the bot"},
			DirectOnly:  true,
		},
		{
			Name:        "unmute",
			Aliases:     []string{"解禁", "解除禁言"},
			Description: "选择群聊为自己或成员解除禁言",
			Locales:     map[string]string{"en": "Pick a group to unmute yourself or a member"},
			DirectOnly:  true,
		},
		{
			Name:        "invite",
			Aliases:     []string{"邀请", "拉群"},
			Description: "选择群聊邀请自己或成员加入",
			Locales:     map[string]string{"en": "Pick a group to invite yourself or a member back"},
			DirectOnly:  true,
		},
		{
			Name:        "task",
			Aliases:     []string{"任务", "守护"},
			Description: "设置或管理群自动守护任务（被禁言自动解禁、被踢自动邀请）",
			Locales:     map[string]string{"en": "Configure or manage auto-guard tasks (auto unmute / auto re-invite)"},
			DirectOnly:  true,
		},
	}
}

// directFunctions 返回仅在私聊里向有管理权限用户提供的跨群工具。
// 只描述工具用途，不改动人设提示词，闲聊与角色互动不受影响。
func directFunctions() []ChatFunction {
	return []ChatFunction{
		{
			Name:        dmPrefix + "list_rooms",
			Title:       "列出可指挥的群聊",
			Description: "列出当前用户在私聊中可指挥机器人操作的群聊（含本站群与跨站群）。仅在对方问起有哪些群或要操作群时调用。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{}}`),
			Risk:        "write",
		},
		{
			Name:        dmPrefix + "send_message",
			Title:       "向指定群发消息",
			Description: "向用户选择的群聊发送一条消息。调用后网站会在私聊中弹出可点击的选群卡片，让用户选择群并确认发送；未指定群名时也能直接调用。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"room":{"type":"string","description":"可选，目标群名（不填或不确定时留空，网站会列出所有可选群让用户点选）"},"message":{"type":"string","description":"可选，要发送到群里的消息正文"}}}`),
			Risk:        "confirm",
		},
		{
			Name:        dmPrefix + "unmute",
			Title:       "群聊解除禁言",
			Description: "在用户选择的群聊中为本人或指定成员解除禁言。调用后网站会在私聊中弹出可点击的选群卡片，由用户确认执行。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"room":{"type":"string","description":"可选，目标群名"},"target":{"type":"string","description":"可选，要解除禁言的成员用户名，留空表示解除发话人自己"}}}`),
			Risk:        "confirm",
		},
		{
			Name:        dmPrefix + "invite",
			Title:       "邀请加入群聊",
			Description: "邀请本人或指定成员加入（或重新加入）某个群聊。调用后网站会在私聊中弹出可点击的选群卡片，由用户确认执行。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"room":{"type":"string","description":"可选，目标群名"},"target":{"type":"string","description":"可选，要邀请的成员用户名，留空表示邀请发话人自己"}}}`),
			Risk:        "confirm",
		},
		{
			Name:        dmPrefix + "task_create",
			Title:       "布置群守护任务",
			Description: "为当前用户设置群自动守护任务（如有人禁言我就自动解禁、有人踢出我就自动邀请进群）。调用后网站会在私聊中弹出选群与规则配置卡片。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"room":{"type":"string","description":"可选，目标群名，留空可在卡片中点选或选择全部可管理群"},"on_muted":{"type":"boolean","description":"是否在被禁言时自动解禁"},"on_kicked":{"type":"boolean","description":"是否在被踢出时自动邀请回群"}}}`),
			Risk:        "confirm",
		},
		{
			Name:        dmPrefix + "task_list",
			Title:       "管理群守护任务",
			Description: "在私聊中弹出当前用户的群守护任务管理卡片，供查看、启停或删除任务。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{}}`),
			Risk:        "write",
		},
	}
}

type eligibleRoom struct {
	ID       shared.ID
	Kind     domainchat.ConversationKind
	Title    string
	Peer     string
	Role     string
	Silenced bool
	Active   bool
}

// hasDirectAccess 判断私聊用户是否拥有跨群指令资格（站长，或至少是一个机器人所在群的群主/管理员）。
func (r *Rooms) hasDirectAccess(ctx context.Context, botID shared.ID, userID string) bool {
	uid, err := shared.ParseID(userID)
	if err != nil {
		return false
	}
	users, err := r.Users.FindByIDs(ctx, []shared.ID{uid})
	if err != nil || len(users) != 1 || !users[0].IsActive() || users[0].IsBot() || users[0].IsShadow() {
		return false
	}
	if r.IsAdmin(users[0]) {
		return true
	}
	rooms, err := r.eligibleRooms(ctx, botID, users[0], false)
	return err == nil && len(rooms) > 0
}

// eligibleRooms 列出用户在私聊中可指挥机器人操作的群聊（站长可操作机器人所在全部群，普通用户仅限自己任群主/管理员的群）。
func (r *Rooms) eligibleRooms(ctx context.Context, botID shared.ID, user *domainuser.User, includeKicked bool) ([]eligibleRoom, error) {
	lister, ok := r.Members.(directRoomLister)
	if !ok {
		return nil, nil
	}
	convs, err := lister.ListForMember(ctx, botID, nil, maxDirectRoom)
	if err != nil {
		return nil, err
	}
	isSiteAdmin := r.IsAdmin(user)
	out := make([]eligibleRoom, 0, len(convs))
	for _, conv := range convs {
		if conv == nil || conv.Kind() == domainchat.ConversationDirect || conv.IsArchived() {
			continue
		}
		botMember, err := r.Members.FindMember(ctx, conv.ID(), botID)
		if err != nil || !botMember.IsActive() || botMember.IsSilenced() {
			continue
		}
		member, memErr := r.Members.FindMember(ctx, conv.ID(), user.GetID())
		hasMember := memErr == nil && member != nil
		active := hasMember && member.IsActive()
		isRoomAdmin := hasMember && member.Role().IsAdmin()
		if !isSiteAdmin {
			if !isRoomAdmin || (!active && !includeKicked) {
				continue
			}
		}
		roleLabel := "站长"
		if hasMember && member.Role() == domainchat.MemberOwner {
			roleLabel = "群主"
		} else if hasMember && member.Role() == domainchat.MemberAdmin {
			roleLabel = "群管"
		}
		var peer string
		if r.peers != nil {
			lookup, cancel := context.WithTimeout(ctx, peerLookup)
			host, hostErr := r.peers.Host(lookup, conv.ID())
			cancel()
			if hostErr == nil {
				peer = host
			}
		}
		title := strings.TrimSpace(conv.Title())
		if title == "" {
			title = "未命名群聊"
		}
		out = append(out, eligibleRoom{
			ID:       conv.ID(),
			Kind:     conv.Kind(),
			Title:    title,
			Peer:     peer,
			Role:     roleLabel,
			Silenced: hasMember && member.IsSilenced(),
			Active:   active,
		})
	}
	return out, nil
}

// filterInvitableRooms 过滤不支持邀请成员入群的频道会话，仅保留群聊。
func filterInvitableRooms(rooms []eligibleRoom) []eligibleRoom {
	out := make([]eligibleRoom, 0, len(rooms))
	for _, rm := range rooms {
		if rm.Kind == domainchat.ConversationChannel {
			continue
		}
		out = append(out, rm)
	}
	return out
}

func roomOptions(rooms []eligibleRoom, highlightMuted bool) []domain.ActionOption {
	opts := make([]domain.ActionOption, 0, len(rooms))
	for _, rm := range rooms {
		badge := "本站群"
		if rm.Peer != "" {
			badge = "跨站 · " + rm.Peer
		}
		meta := rm.Role
		if highlightMuted && rm.Silenced {
			meta = "已禁言 · " + meta
		} else if !rm.Active {
			meta = "未在群内 · " + meta
		}
		opts = append(opts, domain.ActionOption{
			ID:    rm.ID.String(),
			Label: rm.Title,
			Badge: badge,
			Meta:  meta,
			Peer:  rm.Peer,
		})
	}
	return opts
}

func matchRoomOption(rooms []eligibleRoom, hint string) string {
	hint = strings.TrimSpace(hint)
	if hint == "" {
		return ""
	}
	var partial string
	partialCount := 0
	for _, rm := range rooms {
		if strings.EqualFold(rm.Title, hint) || rm.ID.String() == hint {
			return rm.ID.String()
		}
		if strings.Contains(strings.ToLower(rm.Title), strings.ToLower(hint)) {
			partial = rm.ID.String()
			partialCount++
		}
	}
	if partialCount == 1 {
		return partial
	}
	return ""
}

// executeDirect 统一处理私聊斜杠指令（cmd_*）与私聊自然语言工具调用（dm_*）。
func (s *Service) executeDirect(ctx context.Context, call Call) Result {
	if s.rooms == nil || call.Asker == nil {
		return failure("unavailable", "网站未启用站内聊天室")
	}
	user, reason, err := s.rooms.asker(ctx, *call.Asker, s.now())
	if err != nil {
		return failure("internal", "暂时无法核对发起人身份")
	}
	if user == nil {
		return failure("forbidden", reason)
	}
	convID, err := shared.ParseID(call.Asker.RoomID)
	if err != nil {
		return failure("invalid_call", "会话编号无效")
	}
	conv, err := s.rooms.Members.FindByIDForMember(ctx, convID, user.GetID())
	if err != nil || conv.Kind() != domainchat.ConversationDirect {
		return failure("forbidden", "这类指令只能在与机器人的私聊中使用")
	}
	bot, err := s.rooms.account(ctx)
	if err != nil || bot == nil {
		return failure("unavailable", "机器人账号不可用")
	}

	isCmd := strings.HasPrefix(call.Function, cmdPrefix)
	name := strings.TrimPrefix(strings.TrimPrefix(call.Function, cmdPrefix), dmPrefix)

	var cmdIn struct {
		Args string `json:"args"`
	}
	if isCmd && len(call.Arguments) > 0 {
		_ = json.Unmarshal(call.Arguments, &cmdIn)
	}

	switch name {
	case "rooms", "list_rooms":
		rooms, err := s.rooms.eligibleRooms(ctx, bot.UserID(), user, true)
		if err != nil {
			return failure("internal", "暂时无法读取群聊列表")
		}
		if len(rooms) == 0 {
			return directOK(isCmd, "你目前没有可指挥的群聊（需要你是站长，或对应群的群主/管理员，且机器人已在群内）。", map[string]any{"rooms": []any{}})
		}
		var b strings.Builder
		b.WriteString("你目前可指挥的群聊：\n")
		items := make([]map[string]any, 0, len(rooms))
		for i, rm := range rooms {
			kind := "本站群"
			if rm.Peer != "" {
				kind = "跨站 · " + rm.Peer
			}
			fmt.Fprintf(&b, "%d. %s（%s · %s）\n", i+1, rm.Title, kind, rm.Role)
			items = append(items, map[string]any{"name": rm.Title, "kind": kind, "role": rm.Role, "silenced": rm.Silenced, "in_room": rm.Active})
		}
		b.WriteString("\n发 /send、/unmute、/invite 或 /task 可在交互卡片里点选群聊操作。")
		return directOK(isCmd, strings.TrimSpace(b.String()), map[string]any{"rooms": items})

	case "send", "send_message":
		var in struct {
			Room    string `json:"room"`
			Message string `json:"message"`
		}
		if isCmd {
			in.Message = strings.TrimSpace(cmdIn.Args)
		} else if len(call.Arguments) > 0 {
			_ = json.Unmarshal(call.Arguments, &in)
		}
		rooms, err := s.rooms.eligibleRooms(ctx, bot.UserID(), user, false)
		if err != nil {
			return failure("internal", "暂时无法读取群聊列表")
		}
		if len(rooms) == 0 {
			return failure("forbidden", "你目前没有可指挥发消息的群聊（需要你是站长，或对应群的群主/管理员，且机器人已在群内且未被禁言）")
		}
		card := domain.ActionCard{
			ID:            randomID(),
			UserID:        user.GetID().String(),
			DMRoomID:      convID.String(),
			Kind:          domain.ActionPickSend,
			Title:         "选择要发送消息的群",
			Description:   "选择一个群聊并确认内容，将由机器人发送到该群",
			Options:       roomOptions(rooms, false),
			DefaultOption: matchRoomOption(rooms, in.Room),
			Message:       strings.TrimSpace(in.Message),
			NeedsMessage:  true,
			SubmitText:    "发送到选中群",
			ExpiresAt:     s.now().Add(actionTTL),
		}
		if len(rooms) == 1 && card.DefaultOption == "" {
			card.DefaultOption = rooms[0].ID.String()
		}
		return s.issueActionCard(ctx, call, isCmd, card)

	case "unmute":
		var in struct {
			Room   string `json:"room"`
			Target string `json:"target"`
		}
		if isCmd {
			in.Room = strings.TrimSpace(cmdIn.Args)
		} else if len(call.Arguments) > 0 {
			_ = json.Unmarshal(call.Arguments, &in)
		}
		rooms, err := s.rooms.eligibleRooms(ctx, bot.UserID(), user, false)
		if err != nil {
			return failure("internal", "暂时无法读取群聊列表")
		}
		if len(rooms) == 0 {
			return failure("forbidden", "你目前没有可指挥解除禁言的群聊")
		}
		targetID, targetName, err := s.resolveDirectTarget(ctx, user, in.Target)
		if err != nil {
			return failure("not_found", err.Error())
		}
		defaultOpt := matchRoomOption(rooms, in.Room)
		if defaultOpt == "" {
			// 如果恰好只有一个群里该用户正在被禁言，默认选中它。
			mutedCount := 0
			for _, rm := range rooms {
				if rm.Silenced && targetID == user.GetID().String() {
					defaultOpt = rm.ID.String()
					mutedCount++
				}
			}
			if mutedCount != 1 {
				defaultOpt = ""
			}
		}
		card := domain.ActionCard{
			ID:            randomID(),
			UserID:        user.GetID().String(),
			DMRoomID:      convID.String(),
			Kind:          domain.ActionPickUnmute,
			Title:         "选择要解除禁言的群",
			Description:   fmt.Sprintf("解除「%s」在所选群聊中的禁言", targetName),
			Options:       roomOptions(rooms, true),
			DefaultOption: defaultOpt,
			TargetUserID:  targetID,
			TargetName:    targetName,
			SubmitText:    "解除禁言",
			ExpiresAt:     s.now().Add(actionTTL),
		}
		return s.issueActionCard(ctx, call, isCmd, card)

	case "invite":
		var in struct {
			Room   string `json:"room"`
			Target string `json:"target"`
		}
		if isCmd {
			in.Room = strings.TrimSpace(cmdIn.Args)
		} else if len(call.Arguments) > 0 {
			_ = json.Unmarshal(call.Arguments, &in)
		}
		rooms, err := s.rooms.eligibleRooms(ctx, bot.UserID(), user, true)
		if err != nil {
			return failure("internal", "暂时无法读取群聊列表")
		}
		rooms = filterInvitableRooms(rooms)
		if len(rooms) == 0 {
			return failure("forbidden", "你目前没有可指挥邀请入群的群聊")
		}
		targetID, targetName, err := s.resolveDirectTarget(ctx, user, in.Target)
		if err != nil {
			return failure("not_found", err.Error())
		}
		card := domain.ActionCard{
			ID:            randomID(),
			UserID:        user.GetID().String(),
			DMRoomID:      convID.String(),
			Kind:          domain.ActionPickInvite,
			Title:         "选择要邀请进群的聊天室",
			Description:   fmt.Sprintf("邀请「%s」加入所选群聊", targetName),
			Options:       roomOptions(rooms, false),
			DefaultOption: matchRoomOption(rooms, in.Room),
			TargetUserID:  targetID,
			TargetName:    targetName,
			SubmitText:    "邀请入群",
			ExpiresAt:     s.now().Add(actionTTL),
		}
		return s.issueActionCard(ctx, call, isCmd, card)

	case "task", "task_create", "task_list":
		if name == "task_list" || (isCmd && isTaskListArg(cmdIn.Args)) {
			return s.issueTaskManageCard(ctx, call, isCmd, user, convID)
		}
		var in struct {
			Room     string `json:"room"`
			OnMuted  *bool  `json:"on_muted"`
			OnKicked *bool  `json:"on_kicked"`
		}
		if isCmd {
			in.Room = strings.TrimSpace(cmdIn.Args)
		} else if len(call.Arguments) > 0 {
			_ = json.Unmarshal(call.Arguments, &in)
		}
		rooms, err := s.rooms.eligibleRooms(ctx, bot.UserID(), user, true)
		if err != nil {
			return failure("internal", "暂时无法读取群聊列表")
		}
		if len(rooms) == 0 {
			return failure("forbidden", "你目前没有可配置守护任务的群聊（需要你是站长或对应群的群主/管理员）")
		}
		opts := append([]domain.ActionOption{{
			ID:    "*",
			Label: "全部可管理群聊",
			Badge: "全范围",
			Meta:  fmt.Sprintf("共 %d 个群", len(rooms)),
		}}, roomOptions(rooms, false)...)
		triggers := []string{}
		if in.OnMuted == nil && in.OnKicked == nil {
			triggers = []string{"on_muted", "on_kicked"}
		} else {
			if in.OnMuted != nil && *in.OnMuted {
				triggers = append(triggers, "on_muted")
			}
			if in.OnKicked != nil && *in.OnKicked {
				triggers = append(triggers, "on_kicked")
			}
			if len(triggers) == 0 {
				triggers = []string{"on_muted", "on_kicked"}
			}
		}
		defaultOpt := matchRoomOption(rooms, in.Room)
		if defaultOpt == "" && in.Room == "" {
			defaultOpt = "*"
		}
		card := domain.ActionCard{
			ID:            randomID(),
			UserID:        user.GetID().String(),
			DMRoomID:      convID.String(),
			Kind:          domain.ActionPickTask,
			Title:         "设置群自动守护任务",
			Description:   fmt.Sprintf("当「%s」在所选群被禁言或踢出时，由机器人自动恢复（跨站群需对方已授予自动规则权限）", displayName(user)),
			Options:       opts,
			DefaultOption: defaultOpt,
			TargetUserID:  user.GetID().String(),
			TargetName:    displayName(user),
			Triggers:      triggers,
			SubmitText:    "创建守护任务",
			ExpiresAt:     s.now().Add(actionTTL),
		}
		return s.issueActionCard(ctx, call, isCmd, card)
	}
	return failure("unknown_function", "不支持的私聊指令")
}

func isTaskListArg(args string) bool {
	s := strings.ToLower(strings.TrimSpace(args))
	return s == "list" || s == "ls" || s == "查看" || s == "列表" || s == "管理"
}

func (s *Service) issueTaskManageCard(ctx context.Context, call Call, isCmd bool, user *domainuser.User, convID shared.ID) Result {
	if s.rooms.guardTasks == nil {
		return failure("unavailable", "自动守护任务服务暂未启用")
	}
	tasks, err := s.rooms.guardTasks.ListForUser(ctx, user.GetID().String())
	if err != nil {
		return failure("internal", "暂时无法读取守护任务列表")
	}
	if len(tasks) == 0 {
		return directOK(isCmd, "你还没有设置任何群守护任务。发送 /task 可选择群并开启「被禁言自动解禁 / 被踢自动邀请」。", map[string]any{"tasks": []any{}})
	}
	opts := make([]domain.ActionOption, 0, len(tasks))
	for _, t := range tasks {
		active := t.Enabled
		badge := "本站群"
		if t.RoomID == "*" {
			badge = "全部可管理群"
		} else if t.Peer != "" {
			badge = "跨站 · " + t.Peer
		}
		status := "运行中"
		if !t.Enabled {
			status = "已暂停"
		}
		opts = append(opts, domain.ActionOption{
			ID:          t.ID,
			Label:       cmp.Or(t.RoomName, "全部可管理群聊"),
			Description: formatGuardTriggers(t.Triggers) + " · 守护对象：" + cmp.Or(t.TargetName, "本人"),
			Badge:       badge,
			Meta:        status,
			Peer:        t.Peer,
			Active:      &active,
		})
	}
	card := domain.ActionCard{
		ID:          randomID(),
		UserID:      user.GetID().String(),
		DMRoomID:    convID.String(),
		Kind:        domain.ActionManageTask,
		Title:       "我的群守护任务",
		Description: "点击单条任务即可暂停、恢复或删除",
		Options:     opts,
		ExpiresAt:   s.now().Add(actionTTL),
	}
	return s.issueActionCard(ctx, call, isCmd, card)
}

func formatGuardTriggers(triggers []string) string {
	var parts []string
	if slices.Contains(triggers, "on_muted") {
		parts = append(parts, "被禁言自动解禁")
	}
	if slices.Contains(triggers, "on_kicked") {
		parts = append(parts, "被踢自动邀请")
	}
	if len(parts) == 0 {
		return "无触发条件"
	}
	return strings.Join(parts, " + ")
}

func directOK(isCmd bool, reply string, data map[string]any) Result {
	if isCmd {
		raw, _ := json.Marshal(map[string]string{"reply": reply})
		return Result{Status: "ok", Content: raw}
	}
	if data == nil {
		data = map[string]any{}
	}
	data["summary"] = reply
	raw, _ := json.Marshal(data)
	return Result{Status: "ok", Content: raw}
}

func (s *Service) resolveDirectTarget(ctx context.Context, asker *domainuser.User, raw string) (string, string, error) {
	raw = strings.TrimPrefix(strings.TrimSpace(raw), "@")
	if raw == "" || raw == "我" || raw == "我自己" || strings.EqualFold(raw, "me") || strings.EqualFold(raw, asker.Username().String()) || strings.EqualFold(raw, displayName(asker)) {
		return asker.GetID().String(), displayName(asker), nil
	}
	if !s.rooms.IsAdmin(asker) {
		return "", "", errors.New("只有站长可以在私聊中指定其他成员，请留空以操作自己")
	}
	uname, err := domainuser.ParseUsername(raw)
	if err != nil {
		return "", "", fmt.Errorf("找不到名为「%s」的本站用户", clip(raw, 40))
	}
	target, err := s.rooms.Users.FindByUsername(ctx, uname)
	if err != nil || target == nil || !target.IsActive() {
		return "", "", fmt.Errorf("找不到名为「%s」的本站用户", clip(raw, 40))
	}
	return target.GetID().String(), displayName(target), nil
}

func (s *Service) issueActionCard(ctx context.Context, call Call, isCmd bool, card domain.ActionCard) Result {
	actionStore, ok := s.store.(ActionCardStore)
	if !ok {
		return failure("unavailable", "当前存储不支持交互卡片")
	}
	if !isCmd {
		card.CallID = call.ID
	}
	site, err := s.describeSite(ctx)
	if err != nil {
		return failure("internal", "暂时无法生成卡片链接")
	}
	if err := actionStore.SaveActionCard(ctx, card, actionTTL); err != nil {
		return failure("internal", "暂时无法保存交互卡片")
	}
	link := strings.TrimRight(site.URL, "/") + actionPath + card.ID
	if err := s.rooms.postActionCard(ctx, *call.Asker, card.Title, link); err != nil {
		log.Warn().Err(err).Str("room_id", call.Asker.RoomID).Msg("发送私聊交互卡片失败")
		return failure("unavailable", "交互卡片没有发出去")
	}
	if isCmd {
		// 斜杠命令已直接发出卡片，不需要 MofuBot 再走模型补充发言。
		return Result{Status: "ok", Content: json.RawMessage(`{"reply":""}`)}
	}
	return Result{
		Status: "confirmation_required",
		Confirmation: &ResultConfirmation{
			ID:        card.ID,
			Title:     card.Title,
			ExpiresAt: card.ExpiresAt,
		},
	}
}

func (r *Rooms) postActionCard(ctx context.Context, asker Asker, title, link string) error {
	bot, err := r.account(ctx)
	if err != nil {
		return err
	}
	if bot == nil {
		return ErrChatDisabled
	}
	conversationID, err := shared.ParseID(asker.RoomID)
	if err != nil {
		return err
	}
	replyTo, err := shared.ParseID(asker.MessageID)
	if err != nil {
		return err
	}
	_, err = r.Chat.SendBotMessage(ctx, appchat.SendMessageInput{
		UserID: bot.UserID(), ConversationID: conversationID, Type: domainchat.MessageText, ReplyToID: replyTo,
		Content: actionText + title + "\n" + link, IdempotencyKey: messageID(link),
	})
	return err
}

// GetActionCard 读取当前登录用户私聊中的交互卡片。
func (s *Service) GetActionCard(ctx context.Context, id, userID string) (*domain.ActionCard, error) {
	actionStore, ok := s.store.(ActionCardStore)
	if !ok {
		return nil, shared.NotFound("卡片")
	}
	card, err := actionStore.ActionCard(ctx, id)
	if err != nil {
		return nil, err
	}
	if card == nil {
		return nil, shared.NotFound("这张卡片已过期或不存在")
	}
	if !card.AllowedBy(userID) {
		return nil, shared.Forbidden("只有发起指令的人可以查看和操作这张卡片")
	}
	if card.Result == nil && !s.now().Before(card.ExpiresAt) {
		return nil, shared.NotFound("这张卡片已过期")
	}
	// 任务管理卡片每次打开刷新最新任务列表。
	if card.Kind == domain.ActionManageTask && s.rooms != nil && s.rooms.guardTasks != nil {
		if tasks, err := s.rooms.guardTasks.ListForUser(ctx, userID); err == nil {
			opts := make([]domain.ActionOption, 0, len(tasks))
			for _, t := range tasks {
				active := t.Enabled
				badge := "本站群"
				if t.RoomID == "*" {
					badge = "全部可管理群"
				} else if t.Peer != "" {
					badge = "跨站 · " + t.Peer
				}
				status := "运行中"
				if !t.Enabled {
					status = "已暂停"
				}
				opts = append(opts, domain.ActionOption{
					ID:          t.ID,
					Label:       cmp.Or(t.RoomName, "全部可管理群聊"),
					Description: formatGuardTriggers(t.Triggers) + " · 守护对象：" + cmp.Or(t.TargetName, "本人"),
					Badge:       badge,
					Meta:        status,
					Peer:        t.Peer,
					Active:      &active,
				})
			}
			card.Options = opts
		}
	}
	return card, nil
}

// SubmitActionCardInput 是用户在私聊交互卡片上提交的选择。
type SubmitActionCardInput struct {
	Cancel    bool     `json:"cancel,omitempty"`
	OptionID  string   `json:"option_id,omitempty"`
	Message   string   `json:"message,omitempty"`
	Triggers  []string `json:"triggers,omitempty"`
	SubAction string   `json:"sub_action,omitempty"`
}

// SubmitActionCard 执行用户在私聊交互卡片上的选择，重新校验权限并返回最新卡片状态。
func (s *Service) SubmitActionCard(ctx context.Context, id, userID string, in SubmitActionCardInput) (*domain.ActionCard, error) {
	actionStore, ok := s.store.(ActionCardStore)
	if !ok || s.rooms == nil {
		return nil, shared.NotFound("卡片")
	}
	card, err := actionStore.ActionCard(ctx, id)
	if err != nil {
		return nil, err
	}
	if card == nil {
		return nil, shared.NotFound("这张卡片已过期或不存在")
	}
	if !card.AllowedBy(userID) {
		return nil, shared.Forbidden("只有发起指令的人可以操作这张卡片")
	}
	if card.Result != nil {
		return card, nil
	}
	if !s.now().Before(card.ExpiresAt) {
		return nil, shared.NotFound("这张卡片已过期")
	}

	// 任务管理卡片支持多次启停/删除单条任务，不消费整张卡片。
	if card.Kind == domain.ActionManageTask && !in.Cancel {
		if s.rooms.guardTasks == nil {
			return nil, shared.BadRequest("自动守护任务服务暂未启用")
		}
		if strings.TrimSpace(in.OptionID) == "" {
			return nil, shared.BadRequest("请选择要操作的任务")
		}
		switch in.SubAction {
		case "toggle":
			if _, err := s.rooms.guardTasks.Toggle(ctx, userID, in.OptionID); err != nil {
				return nil, err
			}
		case "delete":
			if err := s.rooms.guardTasks.Delete(ctx, userID, in.OptionID); err != nil {
				return nil, err
			}
		default:
			return nil, shared.BadRequest("不支持的任务操作")
		}
		return s.GetActionCard(ctx, id, userID)
	}

	claimed, err := actionStore.ClaimActionCard(ctx, id, actionLockTTL)
	if err != nil {
		return nil, err
	}
	if !claimed {
		return nil, shared.Conflict("正在处理中，请稍候")
	}
	releaseOnValidationErr := true
	defer func() {
		if releaseOnValidationErr {
			_ = actionStore.ReleaseActionCard(ctx, id)
		}
	}()

	if in.Cancel {
		releaseOnValidationErr = false
		card.Result = &domain.ActionCardResult{Status: "rejected", Message: "已取消操作", At: s.now().UTC()}
		_ = actionStore.SaveActionCard(ctx, *card, actionDoneTTL)
		s.finishActionCall(card.CallID, Result{Status: "rejected"})
		return card, nil
	}

	optIdx := slices.IndexFunc(card.Options, func(o domain.ActionOption) bool { return o.ID == in.OptionID })
	if optIdx < 0 {
		return nil, shared.BadRequest("请先选择一个有效选项")
	}
	chosen := card.Options[optIdx]

	uid, err := shared.ParseID(userID)
	if err != nil {
		return nil, shared.Unauthorized("未登录")
	}
	users, err := s.rooms.Users.FindByIDs(ctx, []shared.ID{uid})
	if err != nil || len(users) != 1 || !users[0].IsActive() {
		return nil, shared.Forbidden("当前账号不可用")
	}
	user := users[0]
	bot, err := s.rooms.account(ctx)
	if err != nil || bot == nil {
		return nil, shared.BadRequest("机器人账号当前不可用")
	}

	var resultMsg string
	var execErr error

	switch card.Kind {
	case domain.ActionPickSend:
		text := strings.TrimSpace(in.Message)
		if text == "" {
			text = strings.TrimSpace(card.Message)
		}
		if text == "" {
			return nil, shared.BadRequest("请输入要发送到群里的内容")
		}
		if len([]rune(text)) > domainchat.MaxMessageContentLength {
			return nil, shared.BadRequest("消息内容超过字数上限")
		}
		rooms, err := s.rooms.eligibleRooms(ctx, bot.UserID(), user, false)
		if err != nil {
			return nil, err
		}
		if !slices.ContainsFunc(rooms, func(rm eligibleRoom) bool { return rm.ID.String() == chosen.ID }) {
			return nil, shared.Forbidden("你已没有权限向该群发送消息，或机器人已不在群内")
		}
		roomID, err := shared.ParseID(chosen.ID)
		if err != nil {
			return nil, shared.BadRequest("群编号无效")
		}
		releaseOnValidationErr = false
		card.Message = text
		_, execErr = s.rooms.Chat.SendBotMessage(ctx, appchat.SendMessageInput{
			UserID:         bot.UserID(),
			ConversationID: roomID,
			Type:           domainchat.MessageText,
			Content:        text,
			IdempotencyKey: "dm-send:" + card.ID,
		})
		if execErr == nil {
			resultMsg = "已发送到「" + chosen.Label + "」"
		}

	case domain.ActionPickUnmute:
		targetID := cmp.Or(card.TargetUserID, userID)
		if targetID != userID && !s.rooms.IsAdmin(user) {
			return nil, shared.Forbidden("仅站长可代其他成员解除禁言")
		}
		rooms, err := s.rooms.eligibleRooms(ctx, bot.UserID(), user, false)
		if err != nil {
			return nil, err
		}
		idx := slices.IndexFunc(rooms, func(rm eligibleRoom) bool { return rm.ID.String() == chosen.ID })
		if idx < 0 {
			return nil, shared.Forbidden("你已没有权限在该群解除禁言")
		}
		releaseOnValidationErr = false
		execErr = s.rooms.executeDirectModeration(ctx, bot.UserID(), rooms[idx], userID, targetID, "unmute", "direct", "")
		if execErr == nil {
			resultMsg = fmt.Sprintf("已在「%s」为「%s」解除禁言", chosen.Label, cmp.Or(card.TargetName, displayName(user)))
		}

	case domain.ActionPickInvite:
		targetID := cmp.Or(card.TargetUserID, userID)
		if targetID != userID && !s.rooms.IsAdmin(user) {
			return nil, shared.Forbidden("仅站长可代其他成员邀请入群")
		}
		rooms, err := s.rooms.eligibleRooms(ctx, bot.UserID(), user, true)
		if err != nil {
			return nil, err
		}
		rooms = filterInvitableRooms(rooms)
		idx := slices.IndexFunc(rooms, func(rm eligibleRoom) bool { return rm.ID.String() == chosen.ID })
		if idx < 0 {
			return nil, shared.Forbidden("你已没有权限邀请成员加入该群")
		}
		releaseOnValidationErr = false
		execErr = s.rooms.executeDirectModeration(ctx, bot.UserID(), rooms[idx], userID, targetID, "invite", "direct", "")
		if execErr == nil {
			resultMsg = fmt.Sprintf("已邀请「%s」加入「%s」", cmp.Or(card.TargetName, displayName(user)), chosen.Label)
		}

	case domain.ActionPickTask:
		if s.rooms.guardTasks == nil {
			return nil, shared.BadRequest("自动守护任务服务暂未启用")
		}
		targetID := cmp.Or(card.TargetUserID, userID)
		if targetID != userID && !s.rooms.IsAdmin(user) {
			return nil, shared.Forbidden("仅站长可为其他成员配置守护任务")
		}
		triggers := normalizeGuardTriggers(in.Triggers)
		if len(triggers) == 0 {
			triggers = normalizeGuardTriggers(card.Triggers)
		}
		if len(triggers) == 0 {
			return nil, shared.BadRequest("请至少选择一种触发条件")
		}
		var peer string
		if chosen.ID != "*" {
			rooms, err := s.rooms.eligibleRooms(ctx, bot.UserID(), user, true)
			if err != nil {
				return nil, err
			}
			idx := slices.IndexFunc(rooms, func(rm eligibleRoom) bool { return rm.ID.String() == chosen.ID })
			if idx < 0 {
				return nil, shared.Forbidden("你没有权限为该群设置守护任务")
			}
			peer = rooms[idx].Peer
		}
		releaseOnValidationErr = false
		card.Triggers = triggers
		_, execErr = s.rooms.guardTasks.Create(ctx, CreateGuardTaskInput{
			CreatorUserID: userID,
			DMRoomID:      card.DMRoomID,
			RoomID:        chosen.ID,
			RoomName:      chosen.Label,
			Peer:          peer,
			TargetUserID:  targetID,
			TargetName:    cmp.Or(card.TargetName, displayName(user)),
			Triggers:      triggers,
		})
		if execErr == nil {
			resultMsg = fmt.Sprintf("已为「%s」开启：%s", chosen.Label, formatGuardTriggers(triggers))
		}
	default:
		return nil, shared.BadRequest("不支持的卡片类型")
	}

	if execErr != nil {
		msg := execErr.Error()
		var de *shared.DomainError
		if errors.As(execErr, &de) && de.Message != "" {
			msg = de.Message
		}
		card.Result = &domain.ActionCardResult{Status: "error", Message: msg, At: s.now().UTC()}
		_ = actionStore.SaveActionCard(ctx, *card, actionDoneTTL)
		s.finishActionCall(card.CallID, failure("execution_failed", msg))
		return card, nil
	}

	card.Result = &domain.ActionCardResult{Status: "ok", Message: resultMsg, At: s.now().UTC()}
	_ = actionStore.SaveActionCard(ctx, *card, actionDoneTTL)
	raw, _ := json.Marshal(map[string]any{"done": true, "message": resultMsg, "room": chosen.Label})
	s.finishActionCall(card.CallID, Result{Status: "ok", Content: raw})
	return card, nil
}

func (s *Service) finishActionCall(callID string, res Result) {
	if callID == "" {
		return
	}
	background := context.WithoutCancel(context.Background())
	go func() {
		ctx, cancel := context.WithTimeout(background, 30*time.Second)
		defer cancel()
		if err := s.client.Finish(ctx, callID, res); err != nil {
			log.Warn().Err(err).Str("call_id", callID).Msg("回传私聊交互卡片结果失败")
		}
	}()
}

func normalizeGuardTriggers(list []string) []string {
	var out []string
	for _, t := range list {
		if (t == "on_muted" || t == "on_kicked") && !slices.Contains(out, t) {
			out = append(out, t)
		}
	}
	return out
}

// executeDirectModeration 在本站权威群或跨站联邦群中执行解禁或邀请操作（私聊卡片和自动守护任务共用）。
func (r *Rooms) executeDirectModeration(ctx context.Context, botID shared.ID, rm eligibleRoom, operatorUserID, targetUserID, action, trigger, triggerEventID string) error {
	if rm.Peer == "" {
		mod, ok := r.Chat.(botModerator)
		if !ok {
			return shared.BadRequest("当前站内聊天未开启机器人群管理能力")
		}
		targetUID, err := shared.ParseID(targetUserID)
		if err != nil {
			return shared.BadRequest("目标用户编号无效")
		}
		switch action {
		case "unmute":
			return mod.UnmuteMemberByBot(ctx, botID, rm.ID, targetUID)
		case "invite":
			return mod.InviteMemberByBot(ctx, botID, rm.ID, targetUID)
		default:
			return shared.BadRequest("不支持的管理操作")
		}
	}
	if r.peers == nil {
		return shared.BadRequest("当前站点未启用联邦跨站能力")
	}
	var targetAddr string
	if resolver, ok := r.peers.(peerAddressResolver); ok {
		targetAddr = resolver.LocalAddress(targetUserID)
	}
	if targetAddr == "" {
		if members, err := r.peers.Members(ctx, rm.ID); err == nil {
			for _, m := range members {
				if m.UserID == targetUserID {
					targetAddr = m.Address
					break
				}
			}
		}
	}
	if targetAddr == "" {
		return shared.BadRequest("无法确定目标用户的联邦地址")
	}
	fnName := "member.mute"
	argsMap := map[string]any{"target": targetAddr, "muted": false}
	if action == "invite" {
		fnName = "member.invite"
		argsMap = map[string]any{"target": targetAddr}
	}
	grants, err := r.peers.Grants(ctx, rm.ID, botID)
	if err != nil {
		return peerRefusal(err, "查询跨站群权限失败")
	}
	var revision string
	for _, f := range grants.Functions {
		if f.Name == fnName {
			revision = f.Revision
			break
		}
	}
	if revision == "" {
		return shared.Forbidden("对方站点尚未开放「" + fnName + "」功能")
	}
	rawArgs, _ := json.Marshal(argsMap)
	state, err := r.peers.Call(ctx, rm.ID, botID, PeerCall{
		Function:            fnName,
		Arguments:           rawArgs,
		Revision:            revision,
		OperatorLocalUserID: operatorUserID,
		Trigger:             trigger,
		TriggerEventID:      triggerEventID,
	})
	if err != nil {
		if status, detail := appchat.FederationStatus(err); status == http.StatusForbidden {
			if trigger == "auto" {
				return shared.Forbidden("跨站自动执行未获授权（请确认对方在权限申请卡上已开启该功能的自动规则与站长委托）")
			}
			if detail.Code == "PERMISSION_DENIED" || detail.Code == "FORBIDDEN" {
				return shared.Forbidden("跨站权限不足（请确认对方已授予机器人该权限，且发起人是群管或已获站长委托）")
			}
		}
		if status, _ := appchat.FederationStatus(err); status == http.StatusTooManyRequests {
			return shared.BadRequest("自动恢复触发过于频繁，已进入冷却保护")
		}
		return peerRefusal(err, "跨站操作未被对方站点允许")
	}
	if state.Status == "failed" || state.Status == "rejected" {
		return shared.BadRequest(cmp.Or(state.Note, "跨站操作执行失败"))
	}
	return nil
}
