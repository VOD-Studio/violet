package assistant

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

const confirmTimeout = 5 * time.Minute

// pending 是等待用户同意的操作，只有发起对话的人可以决定。
type pending struct {
	siteID, owner string
	decision      chan bool
}

// confirm 请求用户同意执行工具。网站功能不走这里，它们由页面直接向网站确认。
func (r *run) confirm(ctx context.Context, callID, title string, details []protocol.ConfirmationDetail) error {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	id := hex.EncodeToString(b)
	p := &pending{siteID: r.req.Site.ID, owner: r.req.Owner, decision: make(chan bool, 1)}
	r.Assistant.mu.Lock()
	if r.pending == nil {
		r.pending = map[string]*pending{}
	}
	r.pending[id] = p
	r.Assistant.mu.Unlock()
	defer func() {
		r.Assistant.mu.Lock()
		delete(r.pending, id)
		r.Assistant.mu.Unlock()
	}()
	r.turn.emit(Event{Type: EventConfirm, CallID: callID, Local: true, Confirmation: &protocol.Confirmation{
		ID: id, Title: title, Details: details, ExpiresAt: time.Now().Add(confirmTimeout),
	}})
	timer := time.NewTimer(confirmTimeout)
	defer timer.Stop()
	select {
	case ok := <-p.decision:
		if ok {
			return nil
		}
		return &ToolError{Status: "rejected", Message: "用户没有同意，操作没有执行"}
	case <-timer.C:
		return &ToolError{Status: "rejected", Message: "用户没有在时限内确认，操作没有执行"}
	case <-ctx.Done():
		return &ToolError{Status: "rejected", Message: "对话已停止，操作没有执行"}
	}
}

// active 是正在执行的工具，供工具在运行中与用户沟通。
type active struct {
	run  *run
	id   string
	note func(string)
}

type activeKey struct{}

// Ask 在工具运行中请求用户同意另一件事，被拒绝或等不到回答时返回 *ToolError。
func Ask(ctx context.Context, title string, details []protocol.ConfirmationDetail) error {
	a, ok := ctx.Value(activeKey{}).(active)
	if !ok || a.run.scope.Room {
		return &ToolError{Status: "rejected", Message: "这里没有人能同意这项操作"}
	}
	return a.run.confirm(ctx, a.id, title, details)
}

// Progress 在窗口里说明工具正在做什么。
func Progress(ctx context.Context, note string) {
	if a, ok := ctx.Value(activeKey{}).(active); ok {
		a.note(clip(note, 80))
	}
}

// Decide 提交用户对操作的决定。
func (a *Assistant) Decide(siteID, owner, id string, approve bool) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	p := a.pending[id]
	if p == nil || p.siteID != siteID || p.owner != owner {
		return store.ErrNotFound
	}
	delete(a.pending, id)
	p.decision <- approve
	return nil
}

// argumentDetails 如实列出模型填写的参数，让用户看到将要执行的内容。
func argumentDetails(raw, parameters json.RawMessage) []protocol.ConfirmationDetail {
	var described struct {
		Properties map[string]struct {
			Title string `json:"title"`
		} `json:"properties"`
	}
	_ = json.Unmarshal(parameters, &described)
	var args map[string]any
	_ = json.Unmarshal(raw, &args)
	out := make([]protocol.ConfirmationDetail, 0, len(args))
	for _, k := range slices.Sorted(maps.Keys(args)) {
		value, ok := args[k].(string)
		if !ok {
			text, _ := json.Marshal(args[k])
			value = string(text)
		}
		out = append(out, protocol.ConfirmationDetail{Label: cmp.Or(described.Properties[k].Title, k), Value: clip(value, 500)})
	}
	return out
}

// Command 是用户以 / 开头直接输入的命令，不经过模型。
type Command struct {
	// Name 用英文，方便在各个平台上输入。
	Name string `json:"name"`
	// Aliases 也能使用，输入时可以提示，命令列表里不单独列出。
	Aliases     []string `json:"aliases,omitempty"`
	Description string   `json:"description"`
	// Source 是提供它的插件的名称，MofuBot 自己的命令为空。
	Source string `json:"source,omitempty"`
	// Admin 表示只有网站管理员看得到、用得了。
	Admin bool `json:"admin,omitempty"`
	// Mention 表示在群里要 @ 它才执行。
	Mention bool                                                   `json:"-"`
	Run     func(ctx context.Context, args string) (string, error) `json:"-"`
}

// Match 返回名称或别名为 name 的命令，没有时为 -1。名称优先于别名。
func Match(commands []Command, name string) int {
	if i := slices.IndexFunc(commands, func(c Command) bool { return c.Name == name }); i >= 0 {
		return i
	}
	return slices.IndexFunc(commands, func(c Command) bool { return slices.Contains(c.Aliases, name) })
}

// Help 写出命令列表。
func Help(commands []Command) string {
	text := "可以使用这些命令："
	for _, c := range commands {
		text += fmt.Sprintf("\n- `/%s` ", c.Name)
		if c.Mention {
			text += "@ 我，"
		}
		text += c.Description
		if c.Source != "" {
			text += "（" + c.Source + "）"
		}
	}
	return text
}

// HelpCommand 列出当前可以使用的命令。
const HelpCommand = "help"

// Commands 返回当前用户可以使用的命令。
func (a *Assistant) Commands(ctx context.Context, s Scope) []Command {
	out := []Command{}
	for _, e := range a.Extensions {
		c, ok := e.(Commander)
		if !ok {
			continue
		}
		for _, command := range c.Commands(ctx, s) {
			if command.Name != HelpCommand && !slices.ContainsFunc(out, func(v Command) bool { return v.Name == command.Name }) {
				out = append(out, command)
			}
		}
	}
	if len(out) > 0 {
		out = append(out, Command{Name: HelpCommand, Description: "查看可用的命令", Mention: s.Room, Run: func(context.Context, string) (string, error) {
			return Help(out), nil
		}})
	}
	return out
}
