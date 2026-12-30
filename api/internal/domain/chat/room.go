package chat

import (
	"context"
	"slices"
	"strings"
	"time"

	"violet-api/internal/domain/shared"
)

const (
	// EventManagementUpdated 待处理的加入申请或举报变化事件，只发给房主和房管。
	EventManagementUpdated ChatEventType = "management.updated"
	// EventMessagesCleared 一个人的消息被整批清掉的事件，客户端重新读取历史。
	EventMessagesCleared ChatEventType = "messages.cleared"
	// MaxReportReasonLength 举报原因最大字符数。
	MaxReportReasonLength = 200
)

// slowModeChoices 慢速模式可选的间隔，秒；0 为关闭。
var slowModeChoices = []int{0, 10, 60, 300}

// RoomRules 房间的发言与加入规则，频道和私聊恒为零值。
type RoomRules struct {
	// OnlyAdminsSpeak 只有房主、房管和自动账号能发言与点回应。
	OnlyAdminsSpeak bool
	// SlowModeSeconds 普通成员两次发言之间至少隔这么多秒，0 为不限。
	SlowModeSeconds int
	// JoinApproval 普通成员邀请的人要等房主或房管同意。
	JoinApproval bool
}

// Removal 查看者被移出房间的事实，在此之后的消息他看不到。
type Removal struct {
	// At 被移出的时刻。
	At time.Time
	// By 移出他的人，账号清理后为空。
	By *shared.ID
}

// Rules 返回房间规则。
func (c *Conversation) Rules() RoomRules { return c.rules }

// RestoreRules 从持久化数据恢复房间规则。
func (c *Conversation) RestoreRules(rules RoomRules) { c.rules = rules }

// SetRules 修改房间规则。
func (c *Conversation) SetRules(rules RoomRules) error {
	if c.kind != ConversationRoom {
		return shared.BadRequest("只有房间能设置这些规则")
	}
	if !slices.Contains(slowModeChoices, rules.SlowModeSeconds) {
		return shared.BadRequest("慢速模式的间隔无效")
	}
	c.rules = rules
	return nil
}

// Removal 返回查看者被移出的事实，仍是成员时为 nil。
func (c *Conversation) Removal() *Removal { return c.removal }

// RestoreRemoval 从持久化数据恢复查看者被移出的事实。
func (c *Conversation) RestoreRemoval(removal *Removal) { c.removal = removal }

// Shows 判断查看者能不能看到这条消息：被移出的人只看得到之前的。
func (c *Conversation) Shows(message *Message) bool {
	return c.removal == nil || !message.CreatedAt().After(c.removal.At)
}

// RemoveMemberInput 移出一个成员的参数。
type RemoveMemberInput struct {
	// ConversationID 房间 ID。
	ConversationID shared.ID
	// UserID 被移出的人。
	UserID shared.ID
	// ActorID 移出他的人。
	ActorID shared.ID
	// KeepReadable 房间留在他的列表里，还能翻旧消息。
	KeepReadable bool
	// Ban 以后不能再加入。
	Ban bool
	// At 移出时刻。
	At time.Time
}

// JoinRequest 等房主或房管同意的加入申请。
type JoinRequest struct {
	// UserID 想加入的人。
	UserID shared.ID
	// InvitedBy 邀请他的成员。
	InvitedBy shared.ID
	// CreatedAt 提出时间。
	CreatedAt time.Time
}

// MessageReport 对一条消息的举报。
type MessageReport struct {
	// ConversationID 消息所属会话。
	ConversationID shared.ID
	// MessageID 被举报的消息。
	MessageID shared.ID
	// ReporterID 举报的人。
	ReporterID shared.ID
	// Reason 举报原因。
	Reason string
	// CreatedAt 举报时间。
	CreatedAt time.Time
}

// NewMessageReport 举报一条别人发的消息。
func NewMessageReport(message *Message, reporterID shared.ID, reason string, now time.Time) (MessageReport, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" || len([]rune(reason)) > MaxReportReasonLength {
		return MessageReport{}, shared.BadRequest("写上举报的原因，不超过 200 字")
	}
	if message.DeletedAt() != nil || message.Type() == MessageSystem {
		return MessageReport{}, shared.BadRequest("这条消息不能举报")
	}
	if message.SenderID().Equal(reporterID) {
		return MessageReport{}, shared.BadRequest("不能举报自己的消息")
	}
	return MessageReport{ConversationID: message.ConversationID(), MessageID: message.ID(), ReporterID: reporterID, Reason: reason, CreatedAt: now}, nil
}

// RoomAction 房间操作记录的种类。
type RoomAction string

const (
	RoomActionMute            RoomAction = "mute"
	RoomActionUnmute          RoomAction = "unmute"
	RoomActionRemove          RoomAction = "remove"
	RoomActionUnban           RoomAction = "unban"
	RoomActionPromote         RoomAction = "promote"
	RoomActionDemote          RoomAction = "demote"
	RoomActionTransfer        RoomAction = "transfer"
	RoomActionOnlyAdminsSpeak RoomAction = "only_admins_speak"
	RoomActionSlowMode        RoomAction = "slow_mode"
	RoomActionJoinApproval    RoomAction = "join_approval"
	RoomActionAcceptJoin      RoomAction = "accept_join"
	RoomActionDeclineJoin     RoomAction = "decline_join"
	RoomActionResolveReport   RoomAction = "resolve_report"
)

// RoomLog 一条操作记录。
type RoomLog struct {
	// ID 递增序号，新的在前。
	ID int64
	// ConversationID 所属会话。
	ConversationID shared.ID
	// ActorID 做这件事的人，账号清理后为空。
	ActorID *shared.ID
	// Action 做了什么。
	Action RoomAction
	// TargetID 对谁做的，改规则时为空。
	TargetID *shared.ID
	// Detail 补充信息：禁言时长，移出时的附带处理，或规则改成的值。
	Detail string
	// CreatedAt 发生时间。
	CreatedAt time.Time
}

// RoomRepository 房间治理的持久化端口。
type RoomRepository interface {
	// SaveRules 只写 next 相对 before 改了的规则，不盖掉别人同时改的。
	SaveRules(ctx context.Context, conversationID shared.ID, before, next RoomRules) error
	// FindRemoved 查找用户被移出、但还能翻旧消息的房间，返回值带 Removal。
	FindRemoved(ctx context.Context, conversationID, userID shared.ID) (*Conversation, error)
	// DismissRemoved 把被移出的房间从用户的列表拿掉，没有这样的房间时返回 ErrConversationNotFound。
	DismissRemoved(ctx context.Context, conversationID, userID shared.ID) error
	// ClearMessages 删掉一个人在会话里的全部消息、它们的置顶与未处理的举报，返回带媒体的在内的全部消息 ID。
	ClearMessages(ctx context.Context, conversationID, senderID, actorID shared.ID, now time.Time) ([]shared.ID, error)
	// LastSentAt 返回用户在会话里最近一次发言的时间，删掉的也算；没有发过时为 nil。
	LastSentAt(ctx context.Context, conversationID, userID shared.ID) (*time.Time, error)

	// IsBanned 判断用户是否在不能再加入的名单里。
	IsBanned(ctx context.Context, conversationID, userID shared.ID) (bool, error)
	// Unban 从名单里去掉，返回原来是否在名单里。
	Unban(ctx context.Context, conversationID, userID shared.ID) (bool, error)
	// ListBanned 列出名单，新加的在前。
	ListBanned(ctx context.Context, conversationID shared.ID) ([]shared.ID, error)

	// SaveJoinRequest 记下加入申请，已有时不变。
	SaveJoinRequest(ctx context.Context, conversationID shared.ID, request JoinRequest) error
	// TakeJoinRequest 取出并删掉一条申请，没有时返回 nil。
	TakeJoinRequest(ctx context.Context, conversationID, userID shared.ID) (*JoinRequest, error)
	// ListJoinRequests 列出申请，先提的在前。
	ListJoinRequests(ctx context.Context, conversationID shared.ID) ([]JoinRequest, error)

	// SaveReport 保存举报，同一个人再次举报同一条时换成新的原因。
	SaveReport(ctx context.Context, report MessageReport) error
	// ListOpenReports 列出没处理的举报，先提的在前。
	ListOpenReports(ctx context.Context, conversationID shared.ID, limit int) ([]MessageReport, error)
	// ResolveReports 把一条消息的全部举报标为已处理，返回处理了几条。
	ResolveReports(ctx context.Context, conversationID, messageID shared.ID, now time.Time) (int64, error)

	// AppendLog 追加一条操作记录。
	AppendLog(ctx context.Context, log RoomLog) error
	// ListLogs 列出最近的操作记录，新的在前。
	ListLogs(ctx context.Context, conversationID shared.ID, limit int) ([]RoomLog, error)
}
