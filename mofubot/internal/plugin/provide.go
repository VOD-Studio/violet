package plugin

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/rpc"
	"github.com/VOD-Studio/mofubot/sdk/plugin"
)

const (
	callTimeout = 2 * time.Minute
	// maxImage 限制随回答保存的图片大小，按 data URL 的长度计算。
	maxImage = 4 << 20
	// hookTimeout 之内没有结果就跳过钩子，慢插件不能拖住每一次回答。
	hookTimeout = 5 * time.Second
)

type active struct {
	id   string
	name string
	*process
}

// available 按安装 ID 的顺序返回当前对话可用的插件。
func (m *Manager) available(s assistant.Scope) []active {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []active
	for id, i := range m.items {
		if i.process != nil && i.settings.Allows(s) {
			out = append(out, active{id, i.manifest.Name, i.process})
		}
	}
	slices.SortFunc(out, func(a, b active) int { return strings.Compare(a.id, b.id) })
	return out
}

// isAdmin 判断提出要求的是不是网站管理员。聊天室里没有 Identity，只看 Admin。
func isAdmin(s assistant.Scope) bool {
	return s.Admin || s.Identity != nil && s.Identity.Admin
}

func scope(s assistant.Scope) plugin.Scope {
	out := plugin.Scope{SiteID: s.SiteID, ConversationID: s.ConversationID, Owner: s.Owner, Persona: s.Persona.Name, Text: s.Text}
	out.Speaker, out.UserName, out.Room = s.Speaker.ID, s.Speaker.Name, s.Room
	if !s.Room {
		out.Speaker = s.Owner
	}
	if s.Identity != nil {
		out.UserName = s.Identity.Name
	}
	out.Admin = isAdmin(s)
	return out
}

func (a active) call(ctx context.Context, timeout time.Duration, method string, params, result any) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	return a.conn.Call(ctx, method, params, result)
}

// run 执行工具或命令，并把失败转换为可以展示的说明。
func (a active) run(ctx context.Context, s assistant.Scope, method string, params any) (string, error) {
	var out plugin.Result
	err := a.call(ctx, callTimeout, method, params, &out)
	if err != nil {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		message := "插件「" + a.name + "」没有响应"
		if e, ok := errors.AsType[*rpc.Error](err); ok {
			message = e.Message
		} else {
			slog.Warn("插件调用失败", "plugin", a.id, "method", method, "error", err)
		}
		return "", &assistant.ToolError{Status: "error", Message: message}
	}
	if out.Image == "" {
		return out.Text, nil
	}
	if problem := unusable(out.Image); problem != "" {
		slog.Warn("插件给的图片不能用", "plugin", a.id, "method", method, "reason", problem, "bytes", len(out.Image))
		if out.Text == "" {
			return "", &assistant.ToolError{Status: "error", Message: "图片没有发出来：" + problem}
		}
		return out.Text + "\n（图片没有发出来：" + problem + "）", nil
	}
	s.SetSticker(out.Image, nil)
	if out.Text == "" && (method == plugin.MethodTool || !s.Room) {
		out.Text = "图片已附在回答中"
	}
	return out.Text, nil
}

// unusable 说明图片为什么不能用，能用时为空。
func unusable(image string) string {
	switch {
	case !strings.HasPrefix(image, "data:image/"):
		return "格式不正确"
	case len(image) > maxImage:
		return "图片太大"
	}
	return ""
}

// Tools 实现 assistant.Extension。
func (m *Manager) Tools(_ context.Context, s assistant.Scope) []assistant.Tool {
	var out []assistant.Tool
	for _, a := range m.available(s) {
		for _, t := range a.caps.Tools {
			if t.Admin && !isAdmin(s) {
				continue
			}
			title := t.Title
			if title == "" {
				title = t.Name
			}
			ask := !t.ReadOnly && !t.OwnData
			out = append(out, assistant.Tool{
				Name: strings.ReplaceAll(a.id, "-", "_") + "__" + t.Name, Title: title, Description: t.Description, Parameters: t.Parameters,
				ReadOnly: t.ReadOnly, External: true, Write: ask, Confirm: ask, Extra: true, Group: a.name,
				Run: func(ctx context.Context, args json.RawMessage) (string, error) {
					return a.run(ctx, s, plugin.MethodTool, plugin.ToolParams{Name: t.Name, Arguments: args, Scope: scope(s)})
				},
			})
		}
	}
	return out
}

// Commands 实现 assistant.Commander。
func (m *Manager) Commands(_ context.Context, s assistant.Scope) []assistant.Command {
	var out []assistant.Command
	for _, a := range m.available(s) {
		for _, c := range a.caps.Commands {
			if c.Admin && !isAdmin(s) {
				continue
			}
			out = append(out, assistant.Command{Name: c.Name, Aliases: c.Aliases, Description: c.Description, Source: a.name, Admin: c.Admin, Run: func(ctx context.Context, args string) (string, error) {
				return a.run(ctx, s, plugin.MethodCommand, plugin.CommandParams{Name: c.Name, Args: args, Scope: scope(s)})
			}})
		}
	}
	return out
}

// hook 依次调用声明了钩子的插件，失败时跳过。
func (m *Manager) hook(ctx context.Context, s assistant.Scope, name string, call func(a active) error) {
	for _, a := range m.available(s) {
		if slices.Contains(a.caps.Hooks, name) {
			if err := call(a); err != nil && ctx.Err() == nil {
				slog.Warn("插件钩子失败", "plugin", a.id, "hook", name, "error", err)
			}
		}
	}
}

// Before 实现 assistant.Interceptor。
func (m *Manager) Before(ctx context.Context, s assistant.Scope) (text, reply string) {
	text = s.Text
	m.hook(ctx, s, plugin.HookBefore, func(a active) error {
		if reply != "" {
			return nil
		}
		s.Text = text
		var out plugin.BeforeResult
		if err := a.call(ctx, hookTimeout, plugin.MethodBefore, plugin.HookParams{Scope: scope(s)}, &out); err != nil {
			return err
		}
		if out.Text != "" {
			text = out.Text
		}
		reply = out.Reply
		return nil
	})
	return text, reply
}

// Context 实现 assistant.Extension。
func (m *Manager) Context(ctx context.Context, s assistant.Scope) string {
	var notes []string
	m.hook(ctx, s, plugin.HookContext, func(a active) error {
		var out plugin.Result
		err := a.call(ctx, hookTimeout, plugin.MethodContext, plugin.HookParams{Scope: scope(s)}, &out)
		if out.Text != "" {
			notes = append(notes, out.Text)
		}
		return err
	})
	return strings.Join(notes, "\n")
}

// After 实现 assistant.Extension。
func (m *Manager) After(ctx context.Context, s assistant.Scope, reply string) {
	m.hook(ctx, s, plugin.HookAfter, func(a active) error {
		return a.call(ctx, callTimeout, plugin.MethodAfter, plugin.HookParams{Scope: scope(s), Reply: reply}, nil)
	})
}

func kindID(id, model string) string { return "plugin:" + id + "/" + model }

func (m *Manager) register(manifest *plugin.Manifest, list []plugin.ModelInfo) {
	for _, v := range list {
		llm.Register(llm.Kind{
			ID: kindID(manifest.ID, v.ID), Label: v.Label + "（插件：" + manifest.Name + "）", DefaultBaseURL: v.DefaultBaseURL, Help: v.Help,
			New: func(cfg llm.ProviderConfig) (llm.Provider, error) {
				return &provider{manager: m, plugin: manifest.ID, kind: v.ID, config: plugin.ProviderConfig{BaseURL: cfg.BaseURL, APIKey: cfg.APIKey, Headers: cfg.Headers, Options: cfg.Options}}, nil
			},
		})
	}
	m.Models.Reset()
}

func (m *Manager) unregister(id string) {
	for _, k := range llm.Kinds() {
		if strings.HasPrefix(k.ID, kindID(id, "")) {
			llm.Unregister(k.ID)
		}
	}
	m.Models.Reset()
}

// provider 把模型调用转交给插件。它不保存进程，插件重启后仍可继续使用。
type provider struct {
	manager *Manager
	plugin  string
	kind    string
	config  plugin.ProviderConfig
}

func (p *provider) conn() (*rpc.Conn, error) {
	p.manager.mu.Lock()
	defer p.manager.mu.Unlock()
	if i := p.manager.items[p.plugin]; i != nil && i.process != nil {
		return i.process.conn, nil
	}
	return nil, errors.New("提供模型的插件 " + p.plugin + " 没有运行")
}

func (p *provider) Generate(ctx context.Context, req llm.Request, emit func(llm.Delta)) (*llm.Response, error) {
	conn, err := p.conn()
	if err != nil {
		return nil, err
	}
	m := p.manager
	m.mu.Lock()
	m.next++
	stream := strconv.Itoa(m.next)
	m.streams[stream] = emit
	m.mu.Unlock()
	defer func() {
		m.mu.Lock()
		delete(m.streams, stream)
		m.mu.Unlock()
	}()
	var out llm.Response
	if err := conn.Call(ctx, plugin.MethodGenerate, plugin.GenerateParams{Kind: p.kind, Provider: p.config, Request: req, Stream: stream}, &out); err != nil {
		return nil, err
	}
	out.Message.Role = llm.RoleAssistant
	return &out, nil
}

// Embed 实现 llm.Embedder。
func (p *provider) Embed(ctx context.Context, model string, inputs []string) ([][]float32, error) {
	conn, err := p.conn()
	if err != nil {
		return nil, err
	}
	var out [][]float32
	err = conn.Call(ctx, plugin.MethodEmbed, plugin.EmbedParams{Kind: p.kind, Provider: p.config, Model: model, Inputs: inputs}, &out)
	if err == nil && len(out) != len(inputs) {
		return nil, errors.New("插件返回的向量数量不正确")
	}
	return out, err
}
