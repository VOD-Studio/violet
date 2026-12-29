package mofubot

import "time"

// ActionKind 是机器人在私聊中发出的交互卡片类型。
type ActionKind string

const (
	// ActionPickSend 选择群聊并让机器人发送消息。
	ActionPickSend ActionKind = "pick_send"
	// ActionPickUnmute 选择群聊解除禁言。
	ActionPickUnmute ActionKind = "pick_unmute"
	// ActionPickInvite 选择群聊邀请成员进群。
	ActionPickInvite ActionKind = "pick_invite"
	// ActionPickTask 选择群聊并设置自动守护任务（被禁言自动解禁 / 被踢自动邀请）。
	ActionPickTask ActionKind = "pick_task"
	// ActionManageTask 查看并启停/删除已创建的自动守护任务。
	ActionManageTask ActionKind = "manage_task"
)

// ActionOption 是交互卡片中的一个可选项（例如一个聊天室或一条任务）。
type ActionOption struct {
	// ID 选项唯一标识（聊天室 ID 或任务 ID）。
	ID string `json:"id"`
	// Label 主展示名称。
	Label string `json:"label"`
	// Description 补充说明（如角色、目标成员、触发条件）。
	Description string `json:"description,omitempty"`
	// Badge 简短角标（如“本站群”或“跨站 · example.com”）。
	Badge string `json:"badge,omitempty"`
	// Meta 次要状态标签（如“站长”“群主”“已禁言”）。
	Meta string `json:"meta,omitempty"`
	// Peer 为空表示本站聊天室，否则为跨站持有方域名。
	Peer string `json:"peer,omitempty"`
	// Active 在任务管理卡片中表示任务当前是否启用。
	Active *bool `json:"active,omitempty"`
}

// ActionCardResult 是交互卡片处理后的终态回执。
type ActionCardResult struct {
	// Status 取值 ok、rejected 或 error。
	Status string `json:"status"`
	// Message 面向用户的简短结果说明。
	Message string `json:"message"`
	// At 处理完成时间。
	At time.Time `json:"at"`
}

// ActionCard 是机器人发到私聊中的可点击交互卡片，仅发起者本人可见和提交。
type ActionCard struct {
	// ID 卡片唯一标识。
	ID string `json:"id"`
	// CallID 来自自然语言工具调用时对应的 MofuBot 调用编号，用于提交后回传结果；斜杠命令为空。
	CallID string `json:"call_id,omitempty"`
	// UserID 唯一有权查看与提交的发起者用户 ID。
	UserID string `json:"user_id"`
	// DMRoomID 发出该卡片的私聊会话 ID。
	DMRoomID string `json:"dm_room_id"`
	// Kind 卡片动作种类。
	Kind ActionKind `json:"kind"`
	// Title 卡片主标题。
	Title string `json:"title"`
	// Description 卡片说明文字。
	Description string `json:"description,omitempty"`
	// Options 可点击的选项列表。
	Options []ActionOption `json:"options"`
	// DefaultOption 默认预选的选项 ID，为空表示未预选。
	DefaultOption string `json:"default_option,omitempty"`
	// Message 发送消息时的预填文本。
	Message string `json:"message,omitempty"`
	// NeedsMessage 为真时在卡片内显示消息内容输入框。
	NeedsMessage bool `json:"needs_message,omitempty"`
	// TargetUserID 解禁/邀请/任务的目标用户 ID（为空时默认发起者本人）。
	TargetUserID string `json:"target_user_id,omitempty"`
	// TargetName 目标用户展示名。
	TargetName string `json:"target_name,omitempty"`
	// Triggers 守护任务的预选触发事件（on_muted、on_kicked）。
	Triggers []string `json:"triggers,omitempty"`
	// SubmitText 主提交按钮文案。
	SubmitText string `json:"submit_text,omitempty"`
	// ExpiresAt 过期时间，过期后未处理的卡片不可再提交。
	ExpiresAt time.Time `json:"expires_at"`
	// Result 非空表示卡片已经结束，刷新后保留终态展示。
	Result *ActionCardResult `json:"result,omitempty"`
}

// AllowedBy 判断用户在指定时刻是否有权查看该卡片。
func (c *ActionCard) AllowedBy(userID string) bool {
	return userID != "" && c.UserID == userID
}

// Pending 判断卡片此刻是否仍可提交。
func (c *ActionCard) Pending(now time.Time) bool {
	return c.Result == nil && now.Before(c.ExpiresAt)
}
