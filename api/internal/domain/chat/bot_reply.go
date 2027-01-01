package chat

import (
	"slices"
	"strings"
	"time"

	"violet-api/internal/domain/shared"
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

// BotStepThink 是思考步骤的 Kind，其余步骤都是使用工具。
const BotStepThink = "think"

const (
	maxBotSteps       = 40
	maxBotStepSources = 10
	maxBotStepTasks   = 8
	// maxBotStepLabel 限制名称、检索词和标题的长度，maxBotStepText 限制单段思考的长度。
	maxBotStepLabel = 200
	maxBotStepText  = 8000
)

// BotSource 是工具找到的一个网页或一项内容，来自外部，不可信。
type BotSource struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}

// BotStepTask 是一步里分给几个助手同时去做的一件事。
type BotStepTask struct {
	// Title 交代的事情。
	Title string `json:"title"`
	// Status 执行阶段。
	Status BotToolCallStatus `json:"status"`
	// Note 正在用的功能和对象，在思考或已经结束时为空。
	Note string `json:"note,omitempty"`
	// DurationMS 用时（毫秒）。
	DurationMS int64 `json:"duration_ms,omitempty"`
}

// BotToolCall 是生成回复时的一步：一段思考，或一次工具调用。
type BotToolCall struct {
	// ID 调用方的稳定标识；非空时必须在本条回复内唯一，重试快照据此对齐同一次调用。
	ID string `json:"id,omitempty"`
	// Kind 是 BotStepThink，或为空表示工具调用。
	Kind string `json:"kind,omitempty"`
	// Name 给用户看的名称；早先外部程序上报的是工具名。
	Name string `json:"name"`
	// Icon 适合这一步的图标，取值由 MofuBot 的接入协议约定，不认识的按普通工具显示。
	Icon string `json:"icon,omitempty"`
	// Detail 使用的对象，例如检索词或网址。
	Detail string `json:"detail,omitempty"`
	// Text 思考的内容。
	Text string `json:"text,omitempty"`
	// Sources 工具找到的内容。
	Sources []BotSource `json:"sources,omitempty"`
	// Tasks 分给几个助手同时去做的事，其他步骤没有。
	Tasks []BotStepTask `json:"tasks,omitempty"`
	// Plan 是这一步列出的计划，之后随进度更新。
	Plan []BotPlanItem `json:"plan,omitempty"`
	// Output 是命令输出的末尾，Omitted 是前面省略的行数。
	Output  string `json:"output,omitempty"`
	Omitted int    `json:"omitted,omitempty"`
	// Files 是这一步改动的文件。
	Files []BotFileChange `json:"files,omitempty"`
	// Attachments 是这一步看的图片或文件。
	Attachments []BotStepAttachment `json:"attachments,omitempty"`
	// Status 执行阶段；空值按 completed 处理。
	Status BotToolCallStatus `json:"status,omitempty"`
	// Arguments 调用参数的原始文本，只有早先外部程序的回复才有。
	Arguments string `json:"arguments,omitempty"`
	// Result 工具返回内容的原始文本，只有早先外部程序的回复才有。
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
	// thinking 早先外部程序上报的思考内容；现在的思考写在 toolCalls 里。
	thinking string
	// toolCalls 生成过程的累计快照，按先后排列。
	toolCalls []BotToolCall
	// details 其余内容，见 BotReplyDetails。
	details BotReplyDetails
	// revision 每次更新加一，前端据此丢弃过期的内容。
	revision int64
	// updatedAt 最近一次成功上报时间。
	updatedAt time.Time
}

// ReconstructBotReply 从已保存快照恢复生成信息。
func ReconstructBotReply(status BotReplyStatus, thinking string, toolCalls []BotToolCall, details BotReplyDetails, revision int64, updatedAt time.Time) *BotReply {
	return &BotReply{status: status, thinking: thinking, toolCalls: append([]BotToolCall(nil), toolCalls...), details: details, revision: revision, updatedAt: updatedAt}
}

// NewBotReplyMessage 创建一条正在生成的回复，首次内容由 AdvanceBotReply 写入。
func NewBotReplyMessage(conversationID, senderID shared.ID, idempotencyKey string, now time.Time, replyToID *shared.ID) (*Message, error) {
	if conversationID.IsZero() || senderID.IsZero() {
		return nil, shared.BadRequest("消息归属不能为空")
	}
	if err := validateIdempotencyKey(idempotencyKey); err != nil {
		return nil, err
	}
	if err := validateReplyToID(replyToID); err != nil {
		return nil, err
	}
	m := newMessage(conversationID, senderID, MessageText, "", nil, nil, replyToID, idempotencyKey, now)
	m.botReply = &BotReply{status: BotReplyPending, updatedAt: now}
	return m, nil
}

// BotReplyUpdate 是一条回复到目前为止的完整内容。
type BotReplyUpdate struct {
	Content string
	Steps   []BotToolCall
	Status  BotReplyStatus
	Details BotReplyDetails
}

// AdvanceBotReply 用到目前为止的完整内容替换上一次的，结束后不能再更新。
//
// 完成时正文可以为空，例如只画了一张图，这时必须带有步骤。
func (m *Message) AdvanceBotReply(in BotReplyUpdate, now time.Time) error {
	if m.botReply == nil || m.deletedAt != nil {
		return shared.Conflict("这条消息不能继续生成")
	}
	if m.botReply.Settled() {
		return shared.Conflict("回复已经结束")
	}
	content, status := strings.TrimSpace(in.Content), in.Status
	if len([]rune(content)) > MaxMessageContentLength {
		return shared.BadRequest("回复内容过长")
	}
	steps := clipBotSteps(in.Steps)
	switch status {
	case BotReplyPending, BotReplyThinking, BotReplyFailed:
	case BotReplyStreaming:
		if content == "" {
			status = BotReplyThinking
		}
	case BotReplyCompleted:
		if content == "" && len(steps) == 0 {
			return shared.BadRequest("完成的回复不能为空")
		}
	default:
		return shared.BadRequest("回复状态无效")
	}
	m.content = content
	next := &BotReply{status: status, toolCalls: steps, revision: m.botReply.revision + 1, updatedAt: now}
	next.details = in.Details.clip(next.Settled())
	m.botReply = next
	m.UpdatedAt = now
	return nil
}

// clipBotSteps 截断过长的步骤。过程只用于展示，不值得因为它丢掉回答。
func clipBotSteps(steps []BotToolCall) []BotToolCall {
	steps = slices.Clone(steps[max(len(steps)-maxBotSteps, 0):])
	for i := range steps {
		s := &steps[i]
		s.ID, s.Name, s.Detail = clipRunes(s.ID, maxBotStepLabel), clipRunes(s.Name, maxBotStepLabel), clipRunes(s.Detail, maxBotStepLabel)
		s.Text, s.DurationMS = clipRunes(s.Text, maxBotStepText), max(s.DurationMS, 0)
		var sources []BotSource
		for _, source := range s.Sources {
			if len(sources) < maxBotStepSources && webAddress(source.URL) {
				sources = append(sources, BotSource{Title: clipRunes(source.Title, maxBotStepLabel), URL: source.URL})
			}
		}
		s.Sources = sources
		s.Plan, s.Files, s.Attachments = clipBotPlan(s.Plan), clipBotFiles(s.Files), clipBotAttachments(s.Attachments)
		s.Output, s.Omitted = clipRunes(s.Output, maxBotStepText), max(s.Omitted, 0)
		s.Tasks = slices.Clone(s.Tasks[:min(len(s.Tasks), maxBotStepTasks)])
		for j := range s.Tasks {
			t := &s.Tasks[j]
			t.Title, t.Note, t.DurationMS = clipRunes(t.Title, maxBotStepLabel), clipRunes(t.Note, maxBotStepLabel), max(t.DurationMS, 0)
		}
	}
	return steps
}

// clipRunes 同时去掉 jsonb 不能保存的 NUL。
func clipRunes(s string, limit int) string {
	s = strings.ReplaceAll(s, "\x00", "")
	if r := []rune(s); len(r) > limit {
		return string(r[:limit])
	}
	return s
}

// BotReply 返回当前生成状态；nil 表示普通消息。
func (m *Message) BotReply() *BotReply { return m.botReply }

// botReplyTimeout 之后仍没有更新，说明生成它的服务已经中断。
const botReplyTimeout = 10 * time.Minute

// Settled 判断回复是否已经结束。
func (r *BotReply) Settled() bool {
	return r.status == BotReplyCompleted || r.status == BotReplyFailed
}

// StatusAt 返回 now 时应当展示的阶段：中断的回复视为失败，不会一直显示正在生成。
//
// 等人同意时本来就没有更新，从到期那一刻起算。
func (r *BotReply) StatusAt(now time.Time) BotReplyStatus {
	since := r.updatedAt
	if a := r.details.Approval; a != nil && a.ExpiresAt.After(since) {
		since = since.Add(min(a.ExpiresAt.Sub(since), maxApprovalWait))
	}
	if !r.Settled() && now.Sub(since) > botReplyTimeout {
		return BotReplyFailed
	}
	return r.status
}

// Status 返回生成阶段。
func (r *BotReply) Status() BotReplyStatus { return r.status }

// Thinking 返回思考内容。
func (r *BotReply) Thinking() string { return r.thinking }

// ToolCalls 返回工具调用快照的副本，调用方修改不影响已存状态。
func (r *BotReply) ToolCalls() []BotToolCall {
	return append([]BotToolCall(nil), r.toolCalls...)
}

// Details 返回正文和过程以外的内容。
func (r *BotReply) Details() BotReplyDetails { return r.details }

// Revision 返回更新版本。
func (r *BotReply) Revision() int64 { return r.revision }

// UpdatedAt 返回最近上报时间。
func (r *BotReply) UpdatedAt() time.Time { return r.updatedAt }
