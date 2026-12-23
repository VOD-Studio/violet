package assistant

import (
	"context"
	"sync"

	"github.com/VOD-Studio/mofubot/protocol"
)

// Event 是一轮对话中发给聊天窗口的事件。
type Event struct {
	Type string `json:"type"`
	// Text 是 delta 的增量文本，或 error 的说明。
	Text           string                 `json:"text,omitempty"`
	ConversationID string                 `json:"conversation_id,omitempty"`
	MessageID      int64                  `json:"message_id,omitempty"`
	Tool           *ToolEvent             `json:"tool,omitempty"`
	Call           *protocol.Call         `json:"call,omitempty"`
	CallID         string                 `json:"call_id,omitempty"`
	Confirmation   *protocol.Confirmation `json:"confirmation,omitempty"`
	// Local 表示确认结果应交给 MofuBot，而不是网站。
	Local bool   `json:"local,omitempty"`
	Data  *Extra `json:"data,omitempty"`
}

// 事件种类。
const (
	EventStart    = "start"
	EventThinking = "thinking"
	EventDelta    = "delta"
	EventTool     = "tool"
	EventConfirm  = "confirm"
	EventPageCall = "page_call"
	EventDone     = "done"
	EventError    = "error"
)

// ToolEvent 描述一次工具使用的进展。
type ToolEvent struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Status string `json:"status"`
	// Note 是耗时较长的工具正在做的事。
	Note string `json:"note,omitempty"`
}

// Turn 是正在进行的一轮对话。
//
// 它在后台运行，不随 HTTP 连接结束：页面跳转或网络中断后，窗口可以重新订阅并
// 从断点继续，已经开始的写操作也不会因此中途取消。
type Turn struct {
	ConversationID string

	cancel  context.CancelFunc
	mu      sync.Mutex
	events  []Event
	changed chan struct{}
	done    bool
}

func newTurn(conversationID string, cancel context.CancelFunc) *Turn {
	return &Turn{ConversationID: conversationID, cancel: cancel, changed: make(chan struct{})}
}

func (t *Turn) emit(e Event) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.events = append(t.events, e)
	close(t.changed)
	t.changed = make(chan struct{})
}

func (t *Turn) finish() {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.done = true
	close(t.changed)
	t.changed = make(chan struct{})
}

// Stop 中止这一轮。已经交给网站执行的操作不会撤回。
func (t *Turn) Stop() { t.cancel() }

// Follow 从第 from 个事件开始依次回调，直到这一轮结束或 ctx 取消。
func (t *Turn) Follow(ctx context.Context, from int, fn func(index int, e Event) error) error {
	for i := max(from, 0); ; {
		t.mu.Lock()
		events, done, changed := t.events, t.done, t.changed
		t.mu.Unlock()
		for ; i < len(events); i++ {
			if err := fn(i, events[i]); err != nil {
				return err
			}
		}
		if done {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-changed:
		}
	}
}
