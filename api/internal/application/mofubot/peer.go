package mofubot

import (
	"context"
	"crypto/sha256"
	"encoding/base32"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"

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
	maxChatFunctions   = 24
	maxFunctionName    = 64
	maxToolSchemaBytes = 64 << 10
	maxFunctionNotes   = 2000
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
	Functions  []PeerFunction `json:"functions"`
	Granted    []PeerGranted  `json:"granted"`
	CanRelease bool           `json:"can_release"`
	// Request 是最近一次申请，没有申请过时为空。
	Request *PeerTicket `json:"request"`
}

// PeerFunction 是现有 Kizuna v1 功能和可选的新目录字段。
type PeerFunction struct {
	v1.BotFunction
	Category   string `json:"category,omitempty"`
	Approval   bool   `json:"approval,omitempty"`
	Delegation bool   `json:"delegation,omitempty"`
}

// PeerGranted 是一项已经获准的功能。
type PeerGranted struct {
	Name        string     `json:"name"`
	ExpiresAt   *time.Time `json:"expires_at,omitempty"`
	Scope       string     `json:"scope,omitempty"`
	RoomGranted bool       `json:"room_granted,omitempty"`
	Delegated   bool       `json:"delegated,omitempty"`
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
	// MessageID 是提出要求的消息的联邦 ID，对方据此核对是谁说的。Trigger 非空时可省略。
	MessageID           string `json:"message_id,omitempty"`
	Revision            string `json:"revision,omitempty"`
	RequestApproval     bool   `json:"request_approval,omitempty"`
	OperatorLocalUserID string `json:"operator_local_user_id,omitempty"`
	// Trigger 为空表示群内消息触发；"direct" 表示私聊指令/卡片确认触发；"auto" 表示事件守护规则自动触发。
	Trigger string `json:"trigger,omitempty"`
	// TriggerEventID 当 Trigger=="auto" 时指向真实触发规则的禁言/踢出联邦事件 ID。
	TriggerEventID string `json:"trigger_event_id,omitempty"`
}

// PeerCallState 是一次执行的状态。
type PeerCallState struct {
	Status   string `json:"status"`
	CardID   string `json:"card_id"`
	Note     string `json:"note"`
	Approver string `json:"approver"`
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

func peerBuiltin(name string) bool {
	switch name {
	case "member.kick", "member.mute", "member.invite", "message.redact", "room.update", "room.pins":
		return true
	}
	return false
}

var peerNameEncoding = base32.NewEncoding("abcdefghijklmnopqrstuvwxyz234567").WithPadding(base32.NoPadding)

// 内置工具保留名称。自定义名称可能含多个点、下划线，且本身已经长达 64 字符；
// 单独的命名空间和固定长度映射避免它们覆盖其他工具。
func peerName(name, revision string) string {
	sum := sha256.Sum256([]byte(name + "\x00" + revision))
	if peerBuiltin(name) {
		base := peerPrefix + strings.ReplaceAll(name, ".", "_")
		if revision == "" {
			return base
		}
		// 目录更新后，旧消息附上的同名工具不能转用新版本。
		return base + "_" + peerNameEncoding.EncodeToString(sum[:12])
	}
	return peerPrefix + "custom_" + peerNameEncoding.EncodeToString(sum[:])
}

func (g PeerGrants) grant(name string, now time.Time) *PeerGranted {
	for i := range g.Granted {
		v := &g.Granted[i]
		if v.Name == name && (v.ExpiresAt == nil || now.Before(*v.ExpiresAt)) {
			return v
		}
	}
	return nil
}

func (f PeerFunction) supportsApproval() bool {
	return f.Approval && f.roomAdminFunction()
}

func (f PeerFunction) supportsDelegation() bool {
	return f.Delegation && f.roomAdminFunction()
}

func (f PeerFunction) roomAdminFunction() bool {
	return peerBuiltin(f.Name) && f.Scope == v1.FunctionScopeRoom &&
		(f.Ask == v1.FunctionAskRoomAdmin || f.Ask == v1.FunctionAskLocalAdmin)
}

// waiting 判断是否还有没答复的申请。新的申请会取代它，因此要先等结果。
func (g PeerGrants) waiting(now time.Time) bool {
	return g.Request != nil && g.Request.Status == string(v1.CardPending) && now.Before(g.Request.ExpiresAt)
}

func peerToolNames(functions []PeerFunction) map[string]int {
	names := make(map[string]int, len(functions))
	for _, f := range functions {
		names[peerName(f.Name, f.Revision)]++
	}
	return names
}

// peerEligibility 只决定发话人能否提出操作；真正的执行和审批资格由持有方核对。
func peerEligibility(f PeerFunction, host string, member PeerMember, admin bool, grant *PeerGranted, pauses map[string]GrantPause) (fallback bool, err error) {
	if f.Name == "room.pins" {
		return false, refuse("unsupported_function", "本站读不到现有置顶列表，不能安全替换置顶")
	}
	if pause := pauses[f.Name]; pause.Site || pause.Room {
		return false, refuse("paused", "本站已暂停这项功能，需由本站管理员在后台恢复")
	}
	if !member.canAsk(host, f.Ask) {
		delegation := member.Local && admin && f.supportsDelegation()
		if !f.supportsApproval() && !delegation {
			return false, refuse("forbidden", "%s；对方未为当前身份开放单次审批或委托", askNote(f.Ask))
		}
		if !f.supportsApproval() && grant != nil && !grant.Delegated {
			return false, refuse("delegation_required", "机器人已有授权，但未获委托；需要重新申请并由对方明确同意委托给本站管理员")
		}
		fallback = true
	}
	if grant == nil && f.Scope != v1.FunctionScopeRoom {
		return false, refuse("forbidden", "这项功能需要全站授权，不能在群里申请")
	}
	return fallback, nil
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
	if errors.Is(err, context.DeadlineExceeded) {
		return refuse("unavailable", "等待对方站点超时，请先查看群里的卡片和实际状态，不要重复操作")
	}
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
		switch detail.Code {
		case "", v1.ErrorCodeCapabilityUnsupported:
			return refuse("unavailable", "对方站点还不支持这项跨站操作")
		default:
			return refuse("conflict", "对方站点报告功能版本、权限或群状态冲突，请查看当前状态后再试")
		}
	case http.StatusTooManyRequests:
		return refuse("rate_limited", "对方不久前没有同意，或者操作太频繁。被拒绝后要等 24 小时才能再申请")
	}
	return err
}
