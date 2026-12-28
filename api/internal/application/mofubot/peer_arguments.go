package mofubot

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"

	"violet-api/internal/domain/shared"
)

// peerParameters 把对方的参数说明换成模型能填的写法，填好之后由 peerArguments 换回去。
func peerParameters(f v1.BotFunction) json.RawMessage {
	properties := map[string]any{}
	var required []string
	if f.Parameters != nil {
		for name, s := range f.Parameters.Properties {
			switch {
			case f.Name == "room.update" && name == "avatar_media_id":
				continue // 需要对方站点的图片编号，这里拿不到
			case f.Name == "member.mute" && (name == "minutes" || name == "muted_until"):
				properties["minutes"] = map[string]any{"type": "integer", "minimum": 1, "maximum": maxMuteMinutes, "description": "禁言多少分钟，省略表示一直"}
			default:
				properties[name] = peerSchema(s)
			}
		}
		for _, name := range f.Parameters.Required {
			if f.Name == "member.mute" && name == "muted_until" {
				name = "minutes"
			}
			if _, ok := properties[name]; ok && !slices.Contains(required, name) {
				required = append(required, name)
			}
		}
	}
	schema := map[string]any{"type": "object", "properties": properties}
	if len(required) > 0 {
		schema["required"] = required
	}
	raw, err := json.Marshal(schema)
	if err != nil {
		return nil
	}
	return raw
}

func peerSchema(s v1.ParameterSchema) map[string]any {
	out := map[string]any{"type": s.Type}
	note := strings.TrimSpace(s.Title + " " + s.Description)
	switch s.Format {
	case v1.ParameterFormatUser:
		note += " 填这个聊天室里成员的名字或联邦地址"
	case v1.ParameterFormatMessage:
		out["format"] = "chat-message"
	}
	if note = strings.TrimSpace(note); note != "" {
		out["description"] = note
	}
	if len(s.Enum) > 0 {
		out["enum"] = s.Enum
	}
	if s.Minimum != nil {
		out["minimum"] = *s.Minimum
	}
	if s.Maximum != nil {
		out["maximum"] = *s.Maximum
	}
	if s.MaxLength > 0 {
		out["maxLength"] = s.MaxLength
	}
	if s.MaxItems > 0 {
		out["maxItems"] = s.MaxItems
	}
	if s.Items != nil {
		out["items"] = peerSchema(*s.Items)
	}
	return out
}

// messageAddress 返回消息的联邦 ID。刚发出的消息可能还在同步，稍等一会儿。
func (r *Rooms) messageAddress(ctx context.Context, room, message shared.ID) (string, error) {
	for range 10 {
		address, err := r.peers.MessageAddress(ctx, room, message)
		if err != nil || address != "" {
			return address, err
		}
		sleep(ctx, 300*time.Millisecond)
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
	}
	return "", refuse("not_found", "这条消息还没有同步到对方站点，稍后再试")
}

// peerArguments 在申请前就固定成员和消息的联邦 ID。禁言时长在真正调用时才换算成时间。
func (r *Rooms) peerArguments(ctx context.Context, room shared.ID, f v1.BotFunction, raw json.RawMessage, members []PeerMember, minutes *int) (json.RawMessage, error) {
	in := map[string]json.RawMessage{}
	if len(raw) > 0 && (json.Unmarshal(raw, &in) != nil || in == nil) {
		return nil, refuse("invalid_arguments", "参数必须是 JSON 对象")
	}
	var properties map[string]v1.ParameterSchema
	if f.Parameters != nil {
		properties = f.Parameters.Properties
	}
	var durationField string
	if f.Name == "member.mute" {
		if value, ok := in["minutes"]; ok {
			// 省略表示一直禁言，因此填错时必须拒绝，不能当作没填。
			if string(value) != "null" {
				if json.Unmarshal(value, minutes) != nil || *minutes < 1 || *minutes > maxMuteMinutes {
					return nil, refuse("invalid_arguments", "minutes 要填 1 到 %d 之间的整数", maxMuteMinutes)
				}
				if until := in["muted_until"]; len(until) != 0 && string(until) != "null" {
					return nil, refuse("invalid_arguments", "请只指定一种禁言时长")
				}
				durationField = peerMuteDuration(properties, *minutes)
				if durationField == "" {
					return nil, refuse("invalid_arguments", "禁言时长超出对方支持的范围")
				}
			}
			delete(in, "minutes")
		}
	}
	out := make(map[string]json.RawMessage, len(in))
	for name, value := range in {
		schema, ok := properties[name]
		if !ok || (f.Name == "room.update" && name == "avatar_media_id") {
			return nil, refuse("invalid_arguments", "这项操作不接受参数「%s」", clip(name, 64))
		}
		if string(value) == "null" {
			continue
		}
		mapped, err := r.peerValue(ctx, room, name, schema, value, members)
		if err != nil {
			return nil, err
		}
		out[name] = mapped
	}
	if f.Parameters != nil {
		for _, name := range f.Parameters.Required {
			if _, ok := out[name]; !ok && name != durationField {
				return nil, refuse("invalid_arguments", "缺少必填参数「%s」", name)
			}
		}
	}
	return json.Marshal(out)
}

func peerMuteDuration(properties map[string]v1.ParameterSchema, minutes int) string {
	if s, ok := properties["minutes"]; ok && peerNumberAllowed(s, float64(minutes)) {
		return "minutes"
	}
	if _, ok := properties["muted_until"]; ok {
		return "muted_until"
	}
	return ""
}

func peerNumberAllowed(s v1.ParameterSchema, n float64) bool {
	return (s.Minimum == nil || n >= *s.Minimum) && (s.Maximum == nil || n <= *s.Maximum)
}

func (r *Rooms) peerValue(ctx context.Context, room shared.ID, name string, s v1.ParameterSchema, raw json.RawMessage, members []PeerMember) (json.RawMessage, error) {
	invalid := func(reason string) (json.RawMessage, error) {
		return nil, refuse("invalid_arguments", "参数「%s」%s", name, reason)
	}
	switch s.Type {
	case "string":
		var text string
		if raw[0] != '"' || json.Unmarshal(raw, &text) != nil {
			return invalid("要填文字")
		}
		switch s.Format {
		case v1.ParameterFormatUser, v1.ParameterFormatMessage:
			var err error
			if text, err = r.peerReference(ctx, room, s.Format, text, members); err != nil {
				return nil, err
			}
			raw, _ = json.Marshal(text)
		}
		if (len(s.Enum) != 0 && !slices.Contains(s.Enum, text)) || (s.MaxLength > 0 && utf8.RuneCountInString(text) > s.MaxLength) {
			return invalid("不符合对方允许的值或长度")
		}
	case "array":
		var entries []json.RawMessage
		if s.Items == nil || raw[0] != '[' || json.Unmarshal(raw, &entries) != nil {
			return invalid("要填列表")
		}
		if s.MaxItems > 0 && len(entries) > s.MaxItems {
			return invalid("超过允许的列表长度")
		}
		for i, entry := range entries {
			mapped, err := r.peerValue(ctx, room, name, *s.Items, entry, members)
			if err != nil {
				return nil, err
			}
			entries[i] = mapped
		}
		return json.Marshal(entries)
	case "boolean":
		if raw[0] != 't' && raw[0] != 'f' {
			return invalid("要填布尔值")
		}
	case "number", "integer":
		n := json.Number(raw)
		value, err := n.Float64()
		if err != nil || !peerNumberAllowed(s, value) {
			return invalid("要填对方允许范围内的数字")
		}
		if s.Type == "integer" {
			if _, err := n.Int64(); err != nil {
				return invalid("要填整数")
			}
		}
	default:
		return invalid("的类型不受支持")
	}
	return raw, nil
}

// peerReason 用一句话说明是谁为了什么事要这项权限，写在给群主和站长看的申请卡上。
func (r *Rooms) peerReason(ctx context.Context, f v1.BotFunction, asker PeerMember, action PeerAction, members []PeerMember) string {
	var args struct {
		Target string `json:"target"`
		Muted  *bool  `json:"muted"`
		Reason string `json:"reason"`
	}
	_ = json.Unmarshal(action.Input.Arguments, &args)
	who := r.peerDisplayName(ctx, asker.Address, members)
	var what string
	switch {
	case f.Name == "member.kick":
		what = "想请「" + r.peerDisplayName(ctx, args.Target, members) + "」离开"
	case f.Name == "member.mute" && args.Muted != nil && !*args.Muted:
		what = "想解除「" + r.peerDisplayName(ctx, args.Target, members) + "」的禁言"
	case f.Name == "member.mute":
		what = "想把「" + r.peerDisplayName(ctx, args.Target, members) + "」禁言"
		if action.MuteMinutes > 0 {
			what += " " + minutesText(action.MuteMinutes)
		}
	default:
		what = "想让我" + f.Title
	}
	if reason := strings.TrimRight(strings.TrimSpace(args.Reason), "。.！!"); reason != "" {
		what += "，原因是" + clip(reason, 80)
	}
	return who + what + "。"
}

// peerDisplayName 返回成员显示的名字，查不到时用地址里的名称。
func (r *Rooms) peerDisplayName(ctx context.Context, address string, members []PeerMember) string {
	for _, m := range members {
		if m.Address != address {
			continue
		}
		if id, err := shared.ParseID(m.UserID); err == nil {
			if users, err := r.Users.FindByIDs(ctx, []shared.ID{id}); err == nil && len(users) == 1 {
				return clip(users[0].DisplayName().String(), 40)
			}
		}
	}
	name, _, _ := strings.Cut(address, "@")
	return name
}

func minutesText(n int) string {
	switch {
	case n%(24*60) == 0:
		return fmt.Sprintf("%d 天", n/(24*60))
	case n%60 == 0:
		return fmt.Sprintf("%d 小时", n/60)
	}
	return fmt.Sprintf("%d 分钟", n)
}

// peerReference 把成员的名字或消息编号换成联邦 ID。
func (r *Rooms) peerReference(ctx context.Context, room shared.ID, format, text string, members []PeerMember) (string, error) {
	if format == v1.ParameterFormatMessage {
		id, err := shared.ParseID(text)
		if err != nil {
			return "", refuse("invalid_arguments", "找不到要处理的消息")
		}
		return r.messageAddress(ctx, room, id)
	}
	return r.memberAddress(ctx, strings.TrimPrefix(strings.TrimSpace(text), "@"), members)
}

// memberAddress 按名字找成员，重名时列出地址让对方说清楚。
func (r *Rooms) memberAddress(ctx context.Context, name string, members []PeerMember) (string, error) {
	addresses := map[string]string{}
	var ids []shared.ID
	for _, m := range members {
		if m.Address == name || m.UserID == name {
			return m.Address, nil
		}
		if id, err := shared.ParseID(m.UserID); err == nil {
			ids, addresses[id.String()] = append(ids, id), m.Address
		}
	}
	users, err := r.Users.FindByIDs(ctx, ids)
	if err != nil {
		return "", err
	}
	var found []string
	for _, user := range users {
		if strings.EqualFold(user.DisplayName().String(), name) || strings.EqualFold(user.Username().String(), name) {
			found = append(found, addresses[user.GetID().String()])
		}
	}
	switch len(found) {
	case 0:
		return "", refuse("not_found", "这个聊天室里没有叫「%s」的成员", clip(name, 40))
	case 1:
		return found[0], nil
	}
	return "", refuse("ambiguous", "有 %d 位成员叫「%s」，问清楚是哪一位，再填他的地址：%s", len(found), clip(name, 40), strings.Join(found[:min(len(found), 5)], "、"))
}
