package mofubot

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"strings"
	"time"

	domainchat "violet-api/internal/domain/chat"
	domain "violet-api/internal/domain/mofubot"
	"violet-api/internal/domain/shared"
)

// localPrefix 区分随消息附上的本站聊天室功能与网站登记的功能。
const localPrefix = "room_"

// 本站聊天室里能让 MofuBot 代办的事，实际调用的接口见 localTargets。
const (
	localRemove = localPrefix + "remove_member"
	localLeave  = localPrefix + "leave"
	localRename = localPrefix + "rename"
	localRedact = localPrefix + "delete_message"
)

// localTargets 是各项功能对应的接口，由提出的人确认后以他的身份执行，权限由接口核对。
var localTargets = map[string]string{
	localRemove: "DELETE /chat/conversations/{conversationId}/members/{userId}",
	localLeave:  "DELETE /chat/conversations/{conversationId}/members/me",
	localRename: "PATCH /chat/conversations/{conversationId}",
	localRedact: "DELETE /chat/conversations/{conversationId}/messages/{messageId}",
}

// LocalTargets 返回这些接口，供测试核对它们都已开放。
func LocalTargets() []string { return slices.Sorted(maps.Values(localTargets)) }

// noGrant 说明本站的聊天室与其他站点持有的不同，没有申请这一步。
const noGrant = "这个聊天室就在本站，不用申请权限：对方要你申请时，告诉他直接说要做什么就行。"

func localParameters(name, kind, description, format string) json.RawMessage {
	property := map[string]any{"type": kind, "description": description}
	if format != "" {
		property["format"] = format
	}
	raw, _ := json.Marshal(map[string]any{"type": "object", "properties": map[string]any{name: property}, "required": []string{name}})
	return raw
}

func localLeaveFunction() ChatFunction {
	return ChatFunction{Name: localLeave, Title: "退出聊天室", Risk: "confirm",
		Description: "让对方自己退出这个聊天室。对方要你把他自己移出（踢出）这个聊天室时也用它。",
		Parameters:  json.RawMessage(`{"type":"object","properties":{}}`)}
}

// localFunctions 列出在本站持有的聊天室里能用的功能。模型不知道聊天室和成员的编号，只填名字。
func localFunctions(kind domainchat.ConversationKind, redact bool) []ChatFunction {
	var out []ChatFunction
	if kind == domainchat.ConversationRoom {
		out = append(out,
			ChatFunction{Name: localRemove, Title: "移出成员", Risk: "confirm",
				Description: "把一名成员移出（踢出）这个聊天室，只有群主能叫你用。对方要你把他自己移出去时也用它。" + noGrant,
				Parameters:  localParameters("member", "string", "成员的名字，说的是他自己时填他的名字", "")},
			ChatFunction{Name: localRename, Title: "修改群名", Risk: "confirm",
				Description: "修改这个聊天室的名字，只有群主能叫你用。" + noGrant,
				Parameters:  localParameters("title", "string", "新的名字", "")})
	}
	if redact {
		out = append(out, ChatFunction{Name: localRedact, Title: "撤回消息", Risk: "confirm",
			Description: "撤回（删除）这个聊天室里的一条消息，只有能管理聊天的管理员能叫你用。" + noGrant,
			Parameters:  localParameters("message", "string", "要撤回的消息", "chat-message")})
	}
	return append(out, localLeaveFunction())
}

// roomFunctions 列出 asker 在这个聊天室里能让自动账号使用的功能。
func (r *Rooms) roomFunctions(ctx context.Context, conversation *domainchat.Conversation, bot shared.ID, asker string) ([]ChatFunction, error) {
	if r.peers != nil {
		// 查不到由谁持有时不附上，免得把别人的聊天室当成本站的。
		lookup, cancel := context.WithTimeout(ctx, peerLookup)
		host, err := r.peers.Host(lookup, conversation.ID())
		cancel()
		if err != nil {
			return nil, nil
		}
		if host != "" {
			return r.peerFunctions(ctx, conversation.ID(), bot, asker), nil
		}
	}
	redact, err := r.allowed(ctx, asker, r.CanRedact)
	if err != nil {
		return nil, err
	}
	return localFunctions(conversation.Kind(), redact), nil
}

// localCall 是换算成接口参数的一次代办。
type localCall struct {
	target    string
	arguments map[string]any
	details   []domain.Detail
}

// askLocal 把随消息附上的功能换成对应的接口，再请提出的人确认。
func (s *Service) askLocal(ctx context.Context, call Call) Result {
	found, err := s.rooms.resolveLocal(ctx, call, s.now())
	if known, ok := errors.AsType[refusal](err); ok {
		return failure(known.code, known.message)
	}
	if err != nil {
		return failure("internal", "暂时无法核对聊天室的成员")
	}
	for _, f := range s.functions {
		if f.Method+" "+f.Path == found.target {
			raw, err := json.Marshal(found.arguments)
			if err != nil {
				return failure("internal", "暂时无法发起确认")
			}
			call.Arguments = raw
			return s.ask(ctx, f, call, localTitles[call.Function], found.details)
		}
	}
	return failure("unknown_function", "网站没有开放该功能")
}

// localTitles 是卡片上的说法，接口的名称是给管理后台看的。
var localTitles = map[string]string{localRemove: "移出成员", localLeave: "退出聊天室", localRename: "修改群名", localRedact: "撤回消息"}

// resolveLocal 核对提出的人有没有资格，并把名字换成编号。先核对再发卡片，免得点了同意才说不行。
func (r *Rooms) resolveLocal(ctx context.Context, call Call, now time.Time) (*localCall, error) {
	message, reason, err := r.askedBy(ctx, *call.Asker, now)
	if err != nil {
		return nil, err
	}
	if message == nil {
		return nil, refuse("forbidden", "%s", reason)
	}
	room, asker := message.ConversationID(), message.SenderID()
	conversation, err := r.Members.FindByIDForMember(ctx, room, asker)
	if err != nil {
		return nil, err
	}
	member, err := r.Members.FindMember(ctx, room, asker)
	if err != nil {
		return nil, err
	}
	var in struct {
		Member  string `json:"member"`
		Title   string `json:"title"`
		Message string `json:"message"`
	}
	if len(call.Arguments) > 0 && json.Unmarshal(call.Arguments, &in) != nil {
		return nil, refuse("invalid_arguments", "参数不正确")
	}
	owner := member.Role() == domainchat.MemberOwner
	out := &localCall{target: localTargets[call.Function], arguments: map[string]any{"conversationId": room.String()},
		details: []domain.Detail{{Label: "聊天室", Value: conversation.Title()}}}
	add := func(label, value string) {
		out.details = append(out.details, domain.Detail{Label: label, Value: value})
	}
	if conversation.Kind() != domainchat.ConversationRoom && (call.Function == localRemove || call.Function == localRename) {
		return nil, refuse("forbidden", "频道由站长在后台管理，私聊没有成员管理")
	}
	switch call.Function {
	case localRemove:
		target, err := r.memberNamed(ctx, room, in.Member)
		if err != nil {
			return nil, err
		}
		if target.id.Equal(asker) {
			if owner {
				return nil, refuse("forbidden", "对方是群主，不能把自己移出去。想离开可以退出聊天室，群主会转给最早加入的成员")
			}
			out.target = localTargets[localLeave]
			add("成员", target.name)
			return out, nil
		}
		if !owner {
			return nil, refuse("forbidden", "只有群主可以移出别人，对方不是群主")
		}
		out.arguments["userId"] = target.id.String()
		add("成员", target.name)
	case localRename:
		title := strings.TrimSpace(in.Title)
		if !owner {
			return nil, refuse("forbidden", "只有群主可以修改群名，对方不是群主")
		}
		if title == "" {
			return nil, refuse("invalid_arguments", "要填新的群名")
		}
		out.arguments["body"] = map[string]any{"title": title}
		add("改成", title)
	case localRedact:
		id, err := shared.ParseID(in.Message)
		if err != nil {
			return nil, refuse("invalid_arguments", "找不到要撤回的消息")
		}
		redact, err := r.allowed(ctx, asker.String(), r.CanRedact)
		if err != nil {
			return nil, err
		}
		if !redact {
			return nil, refuse("forbidden", "只有能管理聊天的管理员可以撤回消息，对方没有这个权限")
		}
		found, err := r.Members.FindMessage(ctx, room, id)
		if shared.IsDomainError(err, shared.CodeNotFound) || err == nil && found.DeletedAt() != nil {
			return nil, refuse("not_found", "这条消息已经不在了")
		}
		if err != nil {
			return nil, err
		}
		out.arguments["messageId"] = id.String()
		senders, err := r.Users.FindByIDs(ctx, []shared.ID{found.SenderID()})
		if err != nil {
			return nil, err
		}
		if len(senders) == 1 {
			add("发送者", senders[0].DisplayName().String())
		}
		if text := strings.TrimSpace(found.Content()); text != "" {
			add("内容", clip(text, 200))
		}
	case localLeave:
	default:
		return nil, refuse("unknown_function", "网站没有开放该功能")
	}
	return out, nil
}

type namedMember struct {
	id   shared.ID
	name string
}

// memberNamed 按名字、用户名或编号找现在的成员。
func (r *Rooms) memberNamed(ctx context.Context, room shared.ID, name string) (namedMember, error) {
	name = strings.TrimPrefix(strings.TrimSpace(name), "@")
	members, err := r.Members.ListMembers(ctx, room, false)
	if err != nil {
		return namedMember{}, err
	}
	ids := make([]shared.ID, len(members))
	for i, m := range members {
		ids[i] = m.UserID()
	}
	users, err := r.Users.FindByIDs(ctx, ids)
	if err != nil {
		return namedMember{}, err
	}
	var found []namedMember
	var usernames []string
	for _, user := range users {
		username := user.Username().String()
		if strings.EqualFold(username, name) {
			return namedMember{user.GetID(), user.DisplayName().String()}, nil
		}
		if strings.EqualFold(user.DisplayName().String(), name) {
			found, usernames = append(found, namedMember{user.GetID(), user.DisplayName().String()}), append(usernames, username)
		}
	}
	switch len(found) {
	case 0:
		return namedMember{}, refuse("not_found", "这个聊天室里没有叫「%s」的成员", clip(name, 40))
	case 1:
		return found[0], nil
	}
	return namedMember{}, refuse("ambiguous", "有 %d 位成员叫「%s」，问清楚是哪一位，再填他的用户名：%s", len(found), clip(name, 40), strings.Join(slices.Compact(usernames)[:min(len(usernames), 5)], "、"))
}
