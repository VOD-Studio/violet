package mofubot

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/rs/zerolog/log"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

const (
	// peerPrefix 区分其他站点开放的功能与本站登记的功能。
	peerPrefix = "peer_"
	// peerRequest 向其他站点申请权限。
	peerRequest = peerPrefix + "request_permissions"
	// peerOwner 与 peerAdmin 是能答复申请的人：用于整个网站的只有站长能同意。
	peerOwner = "对方站长或群主"
	peerAdmin = "对方站长"
	// peerLookup 限制转交消息前查询权限的时间，查不到就不附上功能。
	peerLookup = 3 * time.Second
	// maxChatFunctions 与 maxFunctionName 是接入协议的上限。
	maxChatFunctions = 24
	maxFunctionName  = 64
	// maxPeerNotes 是申请功能的说明里列出对方功能的字数。
	maxPeerNotes = 2000
	// maxMuteMinutes 是能说明的最长禁言时间，大约十年。
	maxMuteMinutes = 10 * 366 * 24 * 60
	// MofuBot 重启或更新期间收不到结果，隔一会儿再送，共约五分钟。
	cardRetries    = 10
	cardRetryDelay = 30 * time.Second
)

// PeerRooms 让自动账号在其他站点持有的聊天室里使用对方开放的功能。
// 能不能用、要不要确认由对方核对，这里只负责转达。
type PeerRooms interface {
	// Host 返回聊天室的持有方域名；由本站持有、没有跨站或已经归档时返回空。
	Host(ctx context.Context, room shared.ID) (string, error)
	Grants(ctx context.Context, room, bot shared.ID) (PeerGrants, error)
	RequestGrants(ctx context.Context, room, bot shared.ID, in PeerGrantRequest) (PeerGrants, error)
	Call(ctx context.Context, room, bot shared.ID, in PeerCall) (PeerCallState, error)
	Members(ctx context.Context, room shared.ID) ([]PeerMember, error)
	// MessageAddress 返回消息的联邦 ID，还没有同步到持有方时返回空。
	MessageAddress(ctx context.Context, room, message shared.ID) (string, error)
}

// PeerCards 记下跨站卡片对应 MofuBot 的哪次调用，卡片有结果后据此回传。
type PeerCards interface {
	SavePeerCard(ctx context.Context, cardID, callID string, ttl time.Duration) error
	// ClaimPeerCard 取走记录，没有时返回空。
	ClaimPeerCard(ctx context.Context, cardID string) (callID string, err error)
}

// PeerGrants 是对方开放的功能与自动账号现在的权限。
type PeerGrants struct {
	Functions []v1.BotFunction `json:"functions"`
	Granted   []PeerGranted    `json:"granted"`
	// Request 是最近一次申请，没有申请过时为空。
	Request *PeerTicket `json:"request"`
}

// PeerGranted 是一项已经获准的功能。
type PeerGranted struct {
	Name string `json:"name"`
}

// PeerTicket 是一次申请的状态。
type PeerTicket struct {
	Status    string    `json:"status"`
	Functions []string  `json:"functions"`
	Reason    string    `json:"reason"`
	CardID    string    `json:"card_id"`
	CreatedAt time.Time `json:"created_at"`
	ExpiresAt time.Time `json:"expires_at"`
}

// PeerGrantRequest 是一次权限申请。
type PeerGrantRequest struct {
	Scope     string   `json:"scope"`
	Functions []string `json:"functions,omitempty"`
	All       bool     `json:"all,omitempty"`
	Reason    string   `json:"reason,omitempty"`
	// RequestedBy 是提出要求的本站用户，其他站点的成员提出时为空。
	RequestedBy string `json:"requested_by_local_user_id,omitempty"`
}

// PeerCall 请对方执行一项功能。
type PeerCall struct {
	Function  string          `json:"function"`
	Arguments json.RawMessage `json:"arguments,omitempty"`
	// MessageID 是提出要求的消息的联邦 ID，对方据此核对是谁说的。
	MessageID string `json:"message_id"`
}

// PeerCallState 是一次执行的状态。
type PeerCallState struct {
	Status string `json:"status"`
	CardID string `json:"card_id"`
	Note   string `json:"note"`
}

// PeerMember 是跨站聊天室里的一名成员。
type PeerMember struct {
	UserID  string
	Address string
	// Local 表示是本站的用户。
	Local, Bot bool
	Role       v1.MemberRole
}

// ChatFunction 是随一条消息交给 MofuBot 的功能，字段与接入协议一致。
type ChatFunction struct {
	Name        string          `json:"name"`
	Title       string          `json:"title"`
	Description string          `json:"description"`
	Parameters  json.RawMessage `json:"parameters,omitempty"`
	Risk        string          `json:"risk"`
}

// WithPeers 让自动账号能向其他站点申请权限并使用获准的功能。
func (r *Rooms) WithPeers(peers PeerRooms, cards PeerCards) *Rooms {
	r.peers, r.cards = peers, cards
	return r
}

// peerName 把对方的功能名换成接入协议接受的写法；换不了的返回空。
func peerName(name string) string {
	name = peerPrefix + strings.ReplaceAll(name, ".", "_")
	if len(name) > maxFunctionName || name == peerRequest {
		return ""
	}
	return name
}

// peerUsable 判断本站能不能正确地使用一项功能。
// 更换置顶要给出完整列表，本站读不到现在置顶了什么，勉强使用会取消别人的置顶。
func peerUsable(f v1.BotFunction) bool { return f.Name != "room.pins" && peerName(f.Name) != "" }

func (g PeerGrants) granted(name string) bool {
	return slices.ContainsFunc(g.Granted, func(v PeerGranted) bool { return v.Name == name })
}

// waiting 判断是否还有没答复的申请。新的申请会取代它，因此要先等结果。
func (g PeerGrants) waiting(now time.Time) bool {
	return g.Request != nil && g.Request.Status == string(v1.CardPending) && now.Before(g.Request.ExpiresAt)
}

// peerFunctions 列出 asker 在这个聊天室里能让自动账号使用的功能。查不到时返回空，不影响转交消息。
func (r *Rooms) peerFunctions(ctx context.Context, room, bot shared.ID, asker string) []ChatFunction {
	if r.peers == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, peerLookup)
	defer cancel()
	host, err := r.peers.Host(ctx, room)
	if err != nil || host == "" {
		return nil
	}
	grants, err := r.peers.Grants(ctx, room, bot)
	if err != nil {
		if status, _ := appchat.FederationStatus(err); status >= http.StatusInternalServerError {
			log.Warn().Err(err).Str("room_id", room.String()).Msg("查询 MofuBot 在其他站点的权限失败")
		}
		return nil
	}
	members, err := r.peers.Members(ctx, room)
	if err != nil {
		log.Warn().Err(err).Str("room_id", room.String()).Msg("查询跨站聊天室成员失败")
		return nil
	}
	var out []ChatFunction
	if mayRequest(members, asker) {
		if f, ok := requestFunction(host, grants, time.Now()); ok {
			out = append(out, f)
		}
	}
	names := map[string]bool{}
	for _, f := range grants.Functions {
		name := peerName(f.Name)
		if !peerUsable(f) || !grants.granted(f.Name) || names[name] || len(out) == maxChatFunctions {
			continue
		}
		names[name] = true
		risk := "confirm"
		if f.Risk == v1.FunctionRiskWrite {
			risk = "write"
		}
		out = append(out, ChatFunction{
			Name: name, Title: f.Title, Description: fmt.Sprintf("由「%s」提供，%s。对方的说明：%s", host, askNote(f.Ask), about(f)),
			Parameters: peerParameters(f), Risk: risk,
		})
	}
	return out
}

func about(f v1.BotFunction) string {
	if f.Description == "" {
		return f.Title
	}
	return f.Description
}

// askNote 说明谁能让机器人使用，对方会按自己的记录核对。
func askNote(ask v1.FunctionAsk) string {
	switch ask {
	case v1.FunctionAskRoomAdmin:
		return "只有群主和管理员能叫你用"
	case v1.FunctionAskLocalAdmin:
		return "只有对方站点的群主和管理员能叫你用"
	}
	return "只有对方站点的成员能叫你用"
}

// mayRequest 判断一名成员能不能让自动账号提出申请：本站的用户，或聊天室的群主和管理员。
func mayRequest(members []PeerMember, userID string) bool {
	return slices.ContainsFunc(members, func(m PeerMember) bool {
		return m.UserID == userID && !m.Bot && (m.Local || m.Role == v1.MemberRoleOwner || m.Role == v1.MemberRoleAdmin)
	})
}

// requestFunction 描述申请权限的功能；没有可申请的内容时返回 false。
func requestFunction(host string, grants PeerGrants, now time.Time) (ChatFunction, bool) {
	var names, room, site []string
	for _, f := range grants.Functions {
		if !peerUsable(f) || grants.granted(f.Name) {
			continue
		}
		names = append(names, f.Name)
		note := f.Name + "（" + clip(about(f), 60) + "）"
		if f.Scope == v1.FunctionScopeSite {
			site = append(site, note)
		} else {
			room = append(room, note)
		}
	}
	if len(names) == 0 {
		return ChatFunction{}, false
	}
	var b strings.Builder
	fmt.Fprintf(&b, "这个聊天室由「%s」持有。向它申请使用对方的功能，申请卡片会发到聊天室，由%s决定同意哪些、同意多久。", host, peerOwner)
	if grants.waiting(now) {
		b.WriteString("上一次申请还在等答复，不要再申请。")
	}
	notes := ""
	if len(room) > 0 {
		notes += "可以只用于这个聊天室的：" + strings.Join(room, "、") + "。"
	}
	if len(site) > 0 {
		notes += "只能用于整个网站的：" + strings.Join(site, "、") + "。"
	}
	b.WriteString(clip(notes, maxPeerNotes))
	parameters, err := json.Marshal(map[string]any{"type": "object", "properties": map[string]any{
		"functions": map[string]any{"type": "array", "items": map[string]any{"type": "string", "enum": names}, "description": "要申请的功能，只申请对方提到的"},
		"all":       map[string]any{"type": "boolean", "description": "申请所选范围内的全部功能，对方明确要全部时才用"},
		"scope": map[string]any{"type": "string", "enum": []string{string(v1.FunctionScopeRoom), string(v1.FunctionScopeSite)},
			"description": "room 只用于这个聊天室，是默认值；site 用于对方网站的全部聊天室"},
		"reason": map[string]any{"type": "string", "description": "一句话说明为什么需要，会显示在卡片上"},
	}})
	if err != nil {
		return ChatFunction{}, false
	}
	return ChatFunction{Name: peerRequest, Title: "申请权限", Description: b.String(), Parameters: parameters, Risk: "confirm"}, true
}

// peerParameters 把对方的参数说明换成模型能填的写法，填好之后由 peerArguments 换回去。
func peerParameters(f v1.BotFunction) json.RawMessage {
	properties := map[string]any{}
	var required []string
	if f.Parameters != nil {
		for name, s := range f.Parameters.Properties {
			switch {
			case f.Name == "room.update" && name == "avatar_media_id":
				continue // 需要对方站点的图片编号，这里拿不到
			case f.Name == "member.mute" && name == "muted_until":
				properties["minutes"] = map[string]any{"type": "integer", "minimum": 1, "description": "禁言多少分钟，省略表示一直"}
			default:
				properties[name] = peerSchema(s)
			}
		}
		required = f.Parameters.Required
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
		note += " 填这个聊天室里成员的名字"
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

// refusal 是可以直接告诉模型的原因。
type refusal struct{ code, message string }

func (e refusal) Error() string { return e.message }

func refuse(code, format string, args ...any) error {
	return refusal{code, fmt.Sprintf(format, args...)}
}

// callPeer 执行随消息附上的一项功能。
func (r *Rooms) callPeer(ctx context.Context, call Call, now time.Time) Result {
	result, err := r.usePeer(ctx, call, now)
	if err == nil {
		return result
	}
	if known, ok := errors.AsType[refusal](err); ok {
		return failure(known.code, known.message)
	}
	log.Warn().Err(err).Str("function", call.Function).Str("room_id", call.Asker.RoomID).Msg("使用其他站点的功能失败")
	return failure("unavailable", "对方站点暂时没有响应，过一会儿再试")
}

func (r *Rooms) usePeer(ctx context.Context, call Call, now time.Time) (Result, error) {
	none := Result{}
	if r.peers == nil {
		return none, refuse("unknown_function", "网站没有开放该功能")
	}
	message, reason, err := r.askedBy(ctx, *call.Asker, now)
	if err != nil {
		return none, err
	}
	if message == nil {
		return none, refuse("forbidden", "%s", reason)
	}
	room := message.ConversationID()
	bot, err := r.member(ctx, room)
	if err != nil {
		return none, err
	}
	if host, err := r.peers.Host(ctx, room); err != nil {
		return none, err
	} else if bot == nil || host == "" {
		return none, refuse("unknown_function", "这个聊天室没有其他站点的功能可用")
	}
	grants, err := r.peers.Grants(ctx, room, bot.UserID())
	if err != nil {
		return none, peerRefusal(err, "对方站点不让你查询权限")
	}
	members, err := r.peers.Members(ctx, room)
	if err != nil {
		return none, err
	}
	if call.Function == peerRequest {
		return r.requestPeer(ctx, call, message, bot, grants, members, now)
	}
	i := slices.IndexFunc(grants.Functions, func(f v1.BotFunction) bool { return peerUsable(f) && peerName(f.Name) == call.Function })
	if i < 0 || !grants.granted(grants.Functions[i].Name) {
		return none, refuse("forbidden", "还没有获得这项权限，或者已经被收回")
	}
	f := grants.Functions[i]
	args, err := r.peerArguments(ctx, room, f, call.Arguments, members, now)
	if err != nil {
		return none, err
	}
	address, err := r.messageAddress(ctx, room, message.ID())
	if err != nil {
		return none, err
	}
	state, err := r.peers.Call(ctx, room, bot.UserID(), PeerCall{Function: f.Name, Arguments: args, MessageID: address})
	if err != nil {
		return none, peerRefusal(err, "对方站点没有允许："+askNote(f.Ask)+"，要在消息里 @ 你")
	}
	switch v1.CardStatus(state.Status) {
	case v1.CardDone:
		return Result{Status: "ok", Content: peerContent(map[string]any{"done": true, "note": state.Note})}, nil
	case v1.CardPending, v1.CardAnswering:
		// 执行前的确认由提出要求的人自己答复，30 分钟内有效。
		return r.waitForCard(ctx, call.ID, state.CardID, f.Title, "", now.Add(askedTTL), f.Risk == v1.FunctionRiskDanger, now), nil
	}
	return failure("rejected_by_site", cardNote(state.Note, "对方站点没有办成")), nil
}

func (r *Rooms) requestPeer(ctx context.Context, call Call, message *domainchat.Message, bot *domainchat.Bot, grants PeerGrants, members []PeerMember, now time.Time) (Result, error) {
	none := Result{}
	asker := message.SenderID().String()
	if !mayRequest(members, asker) {
		return none, refuse("forbidden", "只有本站的用户，或者这个聊天室的群主和管理员，可以让你申请权限")
	}
	if grants.waiting(now) {
		return none, refuse("already_asked", "上一次申请还在等%s答复，不用再申请", peerOwner)
	}
	var in PeerGrantRequest
	if len(call.Arguments) > 0 {
		var args struct {
			Functions []string `json:"functions"`
			All       bool     `json:"all"`
			Scope     string   `json:"scope"`
			Reason    string   `json:"reason"`
		}
		if json.Unmarshal(call.Arguments, &args) != nil {
			return none, refuse("invalid_arguments", "参数不正确")
		}
		in = PeerGrantRequest{Scope: args.Scope, Functions: args.Functions, All: args.All, Reason: clip(args.Reason, 300)}
	}
	if in.Scope == "" {
		in.Scope = string(v1.FunctionScopeRoom)
	}
	if in.Scope != string(v1.FunctionScopeRoom) && in.Scope != string(v1.FunctionScopeSite) {
		return none, refuse("invalid_arguments", "scope 只能是 room 或 site")
	}
	if in.All {
		in.Functions = nil
	} else if len(in.Functions) == 0 {
		return none, refuse("invalid_arguments", "要说明申请哪些功能")
	}
	for _, name := range in.Functions {
		i := slices.IndexFunc(grants.Functions, func(f v1.BotFunction) bool { return f.Name == name && peerUsable(f) })
		if i < 0 {
			return none, refuse("invalid_arguments", "对方没有开放 %s", clip(name, maxFunctionName))
		}
		if grants.Functions[i].Scope == v1.FunctionScopeSite && in.Scope != string(v1.FunctionScopeSite) {
			return none, refuse("invalid_arguments", "%s 只能用于整个网站，scope 要填 site", name)
		}
	}
	if slices.ContainsFunc(members, func(m PeerMember) bool { return m.UserID == asker && m.Local }) {
		in.RequestedBy = asker
	}
	state, err := r.peers.RequestGrants(ctx, message.ConversationID(), bot.UserID(), in)
	if err != nil {
		return none, peerRefusal(err, "对方站点没有接受申请")
	}
	if state.Request == nil || !state.waiting(now) || state.Request.CardID == "" {
		return none, refuse("rejected_by_site", "对方站点没有发出申请卡片")
	}
	approver := peerOwner
	if in.Scope == string(v1.FunctionScopeSite) {
		approver = peerAdmin
	}
	return r.waitForCard(ctx, call.ID, state.Request.CardID, "申请权限", approver, state.Request.ExpiresAt, false, now), nil
}

// waitForCard 告诉 MofuBot 卡片已经发出，并记下结果该回传给哪次调用。
func (r *Rooms) waitForCard(ctx context.Context, callID, cardID, title, approver string, expires time.Time, danger bool, now time.Time) Result {
	if err := r.cards.SavePeerCard(ctx, cardID, callID, expires.Sub(now)+time.Hour); err != nil {
		// 卡片已经在聊天室里，照常可以答复，只是结果不会告诉 MofuBot。
		log.Warn().Err(err).Str("call_id", callID).Msg("保存跨站卡片对应的调用失败")
	}
	return Result{Status: "confirmation_required", Confirmation: &ResultConfirmation{
		ID: cardID, Title: title, Danger: danger, ExpiresAt: expires, Approver: approver,
	}}
}

// peerRefusal 把对方站点的拒绝换成说得清楚的原因，其他错误原样返回。
func peerRefusal(err error, forbidden string) error {
	switch status, _ := appchat.FederationStatus(err); status {
	case http.StatusBadRequest:
		return refuse("invalid_arguments", "参数不符合对方站点的要求")
	case http.StatusForbidden:
		return refuse("forbidden", "%s", forbidden)
	case http.StatusNotFound:
		return refuse("not_found", "对方站点找不到这个聊天室或消息")
	case http.StatusConflict:
		return refuse("unavailable", "对方站点还不支持给机器人权限，或者聊天室已经归档")
	case http.StatusTooManyRequests:
		return refuse("rate_limited", "对方不久前没有同意，或者操作太频繁。被拒绝后要等 24 小时才能再申请")
	}
	return err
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

// peerArguments 把模型填的名字、消息和时长换成对方认得的写法。没有声明的参数留给对方拒绝。
func (r *Rooms) peerArguments(ctx context.Context, room shared.ID, f v1.BotFunction, raw json.RawMessage, members []PeerMember, now time.Time) (json.RawMessage, error) {
	in := map[string]json.RawMessage{}
	if len(raw) > 0 && json.Unmarshal(raw, &in) != nil {
		return nil, refuse("invalid_arguments", "参数必须是 JSON 对象")
	}
	out := map[string]any{}
	if minutes, ok := in["minutes"]; ok && f.Name == "member.mute" {
		// 省略表示一直禁言，因此填错时必须拒绝，不能当作没填。
		var n *int
		if json.Unmarshal(minutes, &n) != nil || n != nil && (*n < 1 || *n > maxMuteMinutes) {
			return nil, refuse("invalid_arguments", "minutes 要填 1 到 %d 之间的整数", maxMuteMinutes)
		}
		if n != nil {
			out["muted_until"] = now.Add(time.Duration(*n) * time.Minute).UTC().Format(time.RFC3339)
		}
		delete(in, "minutes")
	}
	var properties map[string]v1.ParameterSchema
	if f.Parameters != nil {
		properties = f.Parameters.Properties
	}
	for name, value := range in {
		if string(value) == "null" {
			continue
		}
		s := properties[name]
		if s.Items != nil && s.Items.Format != "" {
			var list []string
			if json.Unmarshal(value, &list) != nil {
				return nil, refuse("invalid_arguments", "%s 要填列表", name)
			}
			for i := range list {
				var err error
				if list[i], err = r.peerReference(ctx, room, s.Items.Format, list[i], members); err != nil {
					return nil, err
				}
			}
			out[name] = list
			continue
		}
		if s.Format == "" {
			out[name] = value
			continue
		}
		var text string
		if json.Unmarshal(value, &text) != nil {
			return nil, refuse("invalid_arguments", "%s 要填文字", name)
		}
		address, err := r.peerReference(ctx, room, s.Format, text, members)
		if err != nil {
			return nil, err
		}
		out[name] = address
	}
	return json.Marshal(out)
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
		if m.Address == name {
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

// finishPeerCard 在卡片有了最终结果后回传给 MofuBot，送不到时放回记录，稍后再送 retries 次。
func (r *Rooms) finishPeerCard(room string, card appchat.FederationCard, retries int) func(context.Context) error {
	return func(ctx context.Context) error {
		result, ok := cardResult(card.Content)
		if !ok {
			return nil
		}
		callID, err := r.cards.ClaimPeerCard(ctx, card.ID)
		if err != nil || callID == "" {
			return err
		}
		sent := r.client.Finish(ctx, callID, result)
		if sent == nil || retries == 0 {
			return sent
		}
		// 发送可能已经用完这次的时限，放回记录另外计时。
		restore, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		if err := r.cards.SavePeerCard(restore, card.ID, callID, time.Hour); err != nil {
			return errors.Join(sent, err)
		}
		r.later(cardRetryDelay, func() { r.enqueue(room, r.finishPeerCard(room, card, retries-1)) })
		return sent
	}
}

// cardResult 把卡片的结果换成调用的结果，还没有最终结果时返回 false。
func cardResult(card v1.CardState) (Result, bool) {
	if card.Result == nil {
		return Result{}, false
	}
	switch card.Result.Status {
	case v1.CardApproved:
		content := map[string]any{"granted": approvedFunctions(card)}
		if card.Result.ExpiresAt != nil {
			content["expires_at"] = card.Result.ExpiresAt
		}
		return Result{Status: "ok", Content: peerContent(content)}, true
	case v1.CardDone:
		return Result{Status: "ok", Content: peerContent(map[string]any{"done": true, "note": card.Result.Note})}, true
	case v1.CardRejected:
		return Result{Status: "rejected"}, true
	case v1.CardFailed:
		return failure("rejected_by_site", cardNote(card.Result.Note, "对方站点没有办成")), true
	case v1.CardExpired:
		return failure("expired", "没有人答复，已经过期"), true
	case v1.CardWithdrawn:
		return failure("withdrawn", "申请已经撤回"), true
	}
	return Result{}, false
}

func cardNote(note, fallback string) string {
	if note == "" {
		return fallback
	}
	return clip(note, 300)
}

// approvedFunctions 列出实际同意的功能的名称。
func approvedFunctions(card v1.CardState) []string {
	var ids []string
	_ = json.Unmarshal(card.Result.Values["functions"], &ids)
	titles := map[string]string{}
	for _, block := range card.Blocks {
		if block.ID == "functions" {
			for _, option := range block.Options {
				titles[option.ID] = option.Text
			}
		}
	}
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if title := titles[id]; title != "" {
			out = append(out, title)
		}
	}
	return out
}

func peerContent(values map[string]any) json.RawMessage {
	if note, ok := values["note"].(string); ok && note == "" {
		delete(values, "note")
	}
	raw, _ := json.Marshal(values)
	return raw
}
