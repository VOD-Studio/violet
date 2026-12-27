package mofubot

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/rs/zerolog/log"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/shared"
)

const (
	// peerPrefix 区分其他站点开放的功能与本站登记的功能。
	peerPrefix = "peer_"
	peerOwner  = "对方站长或群主"
	// Kizuna 只接受原消息发出后十分钟内提出的操作，授权卡本身可以更晚答复。
	peerAskWindow = 10 * time.Minute
	peerAdmin     = "对方站长"
	// peerLookup 限制转交消息前查询权限的时间，查不到就不附上功能。
	peerLookup = 3 * time.Second
	// maxChatFunctions 与 maxFunctionName 是接入协议的上限。
	maxChatFunctions = 24
	maxFunctionName  = 64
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
	// 权限申请的答复期限可能远长于原操作的时限。分开保留调用编号和操作参数。
	SavePeerAction(ctx context.Context, cardID, callID string, ttl time.Duration, action PeerAction) error
	ClaimPeerCard(ctx context.Context, cardID string) (callID string, err error)
	ClaimPeerAction(ctx context.Context, cardID string) (*PeerAction, error)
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
	Name      string     `json:"name"`
	ExpiresAt *time.Time `json:"expires_at,omitempty"`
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
	// Continue 是获准后会接着办理的原要求，卡片据此说明会不会接着办。旧版边车会忽略它。
	Continue *PeerContinue `json:"continue,omitempty"`
}

// PeerContinue 是权限申请背后的原要求。
type PeerContinue struct {
	Until time.Time `json:"until"`
	// AskedBy 是提出要求的人的联邦地址，可以来自任一站点。
	AskedBy string `json:"asked_by,omitempty"`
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
	if len(name) > maxFunctionName {
		return ""
	}
	return name
}

// peerUsable 判断本站能不能正确地使用一项功能。
// 更换置顶要给出完整列表，本站读不到现在置顶了什么，勉强使用会取消别人的置顶。
func peerUsable(f v1.BotFunction) bool { return f.Name != "room.pins" && peerName(f.Name) != "" }

func (g PeerGrants) granted(name string, now time.Time) bool {
	return slices.ContainsFunc(g.Granted, func(v PeerGranted) bool { return v.Name == name && (v.ExpiresAt == nil || now.Before(*v.ExpiresAt)) })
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
	members, err := r.peers.Members(ctx, room)
	if err != nil {
		log.Warn().Err(err).Str("room_id", room.String()).Msg("查询跨站聊天室成员失败")
		return nil
	}
	member, ok := peerAsker(members, asker)
	if !ok {
		return nil
	}
	var out []ChatFunction
	limit := maxChatFunctions
	if member.Local {
		// 为本站成员预留退群槽位，避免对端开放满 24 项功能时挤掉 room_leave。
		limit--
	}
	grants, err := r.peers.Grants(ctx, room, bot)
	if err != nil {
		if status, _ := appchat.FederationStatus(err); status >= http.StatusInternalServerError {
			log.Warn().Err(err).Str("room_id", room.String()).Msg("查询 MofuBot 在其他站点的权限失败")
		}
	} else {
		now := time.Now()
		names := map[string]bool{}
		for _, f := range grants.Functions {
			name := peerName(f.Name)
			if !peerUsable(f) || names[name] || len(out) == limit {
				continue
			}
			names[name] = true
			if !member.canAsk(host, f.Ask) {
				continue
			}
			note := askNote(f.Ask)
			if !grants.granted(f.Name, now) {
				if f.Scope != v1.FunctionScopeRoom {
					continue
				}
				note += "。有人明确要求这项操作时直接用它，网站会先在本群申请这一项权限，获准后再办理"
			}
			risk := "confirm"
			if f.Risk == v1.FunctionRiskWrite {
				risk = "write"
			}
			out = append(out, ChatFunction{
				Name: name, Title: f.Title, Description: fmt.Sprintf("由「%s」提供，%s。对方的说明：%s", host, note, about(f)),
				Parameters: peerParameters(f), Risk: risk,
			})
		}
	}
	// 本站成员在跨站群里依然可以自己退出聊天室，不依赖对方是否开放踢人权限。
	if member.Local {
		out = append(out, localLeaveFunction())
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

func peerAsker(members []PeerMember, userID string) (PeerMember, bool) {
	for _, m := range members {
		if m.UserID == userID && !m.Bot {
			return m, true
		}
	}
	return PeerMember{}, false
}

// local 指群归属站，不能用本站的管理员身份冒充对方用户。执行时持有方还会再核对。
func (m PeerMember) canAsk(host string, ask v1.FunctionAsk) bool {
	_, domain, ok := strings.Cut(m.Address, "@")
	if !ok {
		return false
	}
	admin := m.Role == v1.MemberRoleOwner || m.Role == v1.MemberRoleAdmin
	switch ask {
	case v1.FunctionAskRoomAdmin:
		return admin
	case v1.FunctionAskLocalAdmin:
		return domain == host && admin
	case v1.FunctionAskLocalUser:
		return domain == host
	}
	return false
}

// refusal 是可以直接告诉模型的原因。
type refusal struct{ code, message string }

func (e refusal) Error() string { return e.message }

func refuse(code, format string, args ...any) error {
	return refusal{code, fmt.Sprintf(format, args...)}
}

// peerRefusal 把对方站点的拒绝换成说得清楚的原因，其他错误原样返回。
func peerRefusal(err error, forbidden string) error {
	switch status, detail := appchat.FederationStatus(err); status {
	case http.StatusBadRequest:
		return refuse("invalid_arguments", "参数不符合对方站点的要求")
	case http.StatusForbidden:
		switch detail.Code {
		case "SENDER_NOT_MEMBER":
			return refuse("forbidden", "对方没有把这个账号识别为群内机器人，请核对机器人是否已经加入该群、成员身份是否同步")
		case "PEER_NOT_ALLOWED":
			return refuse("forbidden", "对方没有允许本站互通，请两边站长核对互通设置")
		}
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
