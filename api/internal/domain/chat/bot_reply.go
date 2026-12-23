package chat

import (
	"time"
)

// BotReplyStatus 描述一条 bot 回复的生成阶段。
type BotReplyStatus string

const (
	BotReplyPending   BotReplyStatus = "pending"
	BotReplyThinking  BotReplyStatus = "thinking"
	BotReplyStreaming BotReplyStatus = "streaming"
	BotReplyCompleted BotReplyStatus = "completed"
	BotReplyFailed    BotReplyStatus = "failed"
)

// BotToolCallStatus 描述一次工具调用的执行阶段。
//
// 终态回复里仍可能保留 running 调用：bot 中断时不会回填状态，
// 读模型照原样返回，由前端渲染为「已中断」。
type BotToolCallStatus string

const (
	// BotToolCallRunning 调用已发起、尚未返回。
	BotToolCallRunning BotToolCallStatus = "running"
	// BotToolCallCompleted 调用成功返回。
	BotToolCallCompleted BotToolCallStatus = "completed"
	// BotToolCallFailed 调用失败，原因见 Error。
	BotToolCallFailed BotToolCallStatus = "failed"
)

// BotToolCall 是 bot 上报的一次工具调用快照。
//
// 字段值只做长度与枚举校验，不做内容解析：arguments 与 result 可能是任意
// 工具方言，服务端原样保存与返回。
type BotToolCall struct {
	// ID 调用方的稳定标识；非空时必须在本条回复内唯一，重试快照据此对齐同一次调用。
	ID string `json:"id,omitempty"`
	// Name 工具名，去除首尾空白后必填。
	Name string `json:"name"`
	// Status 执行阶段；空值按 completed 处理。
	Status BotToolCallStatus `json:"status,omitempty"`
	// Arguments 调用参数的原始文本，原样保存。
	Arguments string `json:"arguments,omitempty"`
	// Result 工具返回内容的原始文本，原样保存。
	Result string `json:"result,omitempty"`
	// Error 失败原因；成功调用为空。
	Error string `json:"error,omitempty"`
	// DurationMS 调用耗时（毫秒）。
	DurationMS int64 `json:"duration_ms,omitempty"`
}

// BotReply 是消息附带的生成状态；普通消息没有该对象。
type BotReply struct {
	// status 当前生成阶段，完成与失败为终态。
	status BotReplyStatus
	// thinking bot 主动上报的可展示思考内容。
	thinking string
	// toolCalls bot 上报的工具调用累计快照，按调用顺序排列。
	toolCalls []BotToolCall
	// revision bot 累计更新的递增版本。
	revision int64
	// updatedAt 最近一次成功上报时间。
	updatedAt time.Time
}

// ReconstructBotReply 从已保存快照恢复生成信息。
func ReconstructBotReply(status BotReplyStatus, thinking string, toolCalls []BotToolCall, revision int64, updatedAt time.Time) *BotReply {
	return &BotReply{status: status, thinking: thinking, toolCalls: append([]BotToolCall(nil), toolCalls...), revision: revision, updatedAt: updatedAt}
}

// BotReply 返回当前生成状态；nil 表示普通消息。
func (m *Message) BotReply() *BotReply { return m.botReply }

// Status 返回生成阶段。
func (r *BotReply) Status() BotReplyStatus { return r.status }

// Thinking 返回思考内容。
func (r *BotReply) Thinking() string { return r.thinking }

// ToolCalls 返回工具调用快照的副本，调用方修改不影响已存状态。
func (r *BotReply) ToolCalls() []BotToolCall {
	return append([]BotToolCall(nil), r.toolCalls...)
}

// Revision 返回更新版本。
func (r *BotReply) Revision() int64 { return r.revision }

// UpdatedAt 返回最近上报时间。
func (r *BotReply) UpdatedAt() time.Time { return r.updatedAt }
