package plugin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"slices"

	"github.com/VOD-Studio/mofubot/internal/rpc"
)

// Tool 是交给模型使用的工具。
type Tool struct {
	ToolInfo
	Run func(ctx context.Context, args json.RawMessage, s Scope) (Result, error)
}

// Command 是用户直接输入的命令。
type Command struct {
	CommandInfo
	Run func(ctx context.Context, args string, s Scope) (Result, error)
}

// Model 是一种模型来源。Embed 为空表示不支持文本向量。
type Model struct {
	ModelInfo
	Generate func(ctx context.Context, p ProviderConfig, r Request, emit func(Delta)) (*Response, error)
	Embed    func(ctx context.Context, p ProviderConfig, model string, inputs []string) ([][]float32, error)
}

// Plugin 汇总插件提供的能力，不需要的字段留空。
type Plugin struct {
	// Init 在其他能力可用之前执行，返回错误会使启动失败并显示在后台。
	Init     func(ctx context.Context, h *Host, p InitializeParams) error
	Tools    []Tool
	Commands []Command
	Models   []Model
	Before   func(ctx context.Context, s Scope) (BeforeResult, error)
	Context  func(ctx context.Context, s Scope) (string, error)
	After    func(ctx context.Context, s Scope, reply string) error
}

// Host 用于在插件中使用 MofuBot 的能力。
type Host struct{ conn *rpc.Conn }

// Generate 用后台配置的模型完成一次调用。
func (h *Host) Generate(ctx context.Context, p HostGenerateParams) (string, error) {
	var out Result
	err := h.conn.Call(ctx, MethodHostGenerate, p, &out)
	return out.Text, err
}

// Search 检索网站的公开内容。
func (h *Host) Search(ctx context.Context, p HostSearchParams) ([]Hit, error) {
	var out []Hit
	err := h.conn.Call(ctx, MethodHostSearch, p, &out)
	return out, err
}

// Render 把 HTML 渲染成图片，结果的 Image 可以直接作为工具或命令的结果。
//
// 后台没有配置浏览器时返回错误。网页里的图片等资源只能来自公开网站，或写成 data URL。
func (h *Host) Render(ctx context.Context, p HostRenderParams) (Result, error) {
	var out Result
	err := h.conn.Call(ctx, MethodHostRender, p, &out)
	return out, err
}

// Serve 运行插件，直到 MofuBot 关闭标准输入。
//
// 标准输出用于通信，插件不能向其中打印内容；日志写到标准错误，可以在后台查看。
func (p *Plugin) Serve() {
	out := os.Stdout
	// 防止依赖库误用标准输出破坏通信。
	os.Stdout = os.Stderr
	if err := p.ServeIO(context.Background(), os.Stdin, out); err != nil {
		fmt.Fprintln(os.Stderr, "插件退出:", err)
		os.Exit(1)
	}
}

// ServeIO 在指定的输入输出上运行，便于测试。
func (p *Plugin) ServeIO(ctx context.Context, r io.Reader, w io.Writer) error {
	h := &Host{}
	h.conn = rpc.New(r, w, func(ctx context.Context, method string, params json.RawMessage) (any, error) {
		return p.handle(ctx, h, method, params)
	})
	return h.conn.Run(ctx)
}

func (p *Plugin) capabilities() Capabilities {
	var c Capabilities
	for _, t := range p.Tools {
		c.Tools = append(c.Tools, t.ToolInfo)
	}
	for _, v := range p.Commands {
		c.Commands = append(c.Commands, v.CommandInfo)
	}
	for _, m := range p.Models {
		c.Models = append(c.Models, m.ModelInfo)
	}
	if p.Before != nil {
		c.Hooks = append(c.Hooks, HookBefore)
	}
	if p.Context != nil {
		c.Hooks = append(c.Hooks, HookContext)
	}
	if p.After != nil {
		c.Hooks = append(c.Hooks, HookAfter)
	}
	return c
}

func decode[T any](raw json.RawMessage) (v T, err error) {
	if err := json.Unmarshal(raw, &v); err != nil {
		return v, &rpc.Error{Code: rpc.CodeInvalidParams, Message: err.Error()}
	}
	return v, nil
}

func notFound(what, name string) error {
	return &rpc.Error{Code: rpc.CodeMethodNotFound, Message: fmt.Sprintf("%s %q 不存在", what, name)}
}

func (p *Plugin) handle(ctx context.Context, h *Host, method string, raw json.RawMessage) (any, error) {
	switch method {
	case MethodInitialize:
		in, err := decode[InitializeParams](raw)
		if err != nil {
			return nil, err
		}
		if p.Init != nil {
			if err := p.Init(ctx, h, in); err != nil {
				return nil, err
			}
		}
		return p.capabilities(), nil
	case MethodTool:
		in, err := decode[ToolParams](raw)
		if err != nil {
			return nil, err
		}
		i := slices.IndexFunc(p.Tools, func(t Tool) bool { return t.Name == in.Name })
		if i < 0 {
			return nil, notFound("工具", in.Name)
		}
		return p.Tools[i].Run(ctx, in.Arguments, in.Scope)
	case MethodCommand:
		in, err := decode[CommandParams](raw)
		if err != nil {
			return nil, err
		}
		i := slices.IndexFunc(p.Commands, func(c Command) bool { return c.Name == in.Name })
		if i < 0 {
			return nil, notFound("命令", in.Name)
		}
		return p.Commands[i].Run(ctx, in.Args, in.Scope)
	case MethodBefore, MethodContext, MethodAfter:
		in, err := decode[HookParams](raw)
		if err != nil {
			return nil, err
		}
		switch {
		case method == MethodBefore && p.Before != nil:
			return p.Before(ctx, in.Scope)
		case method == MethodContext && p.Context != nil:
			text, err := p.Context(ctx, in.Scope)
			return Result{Text: text}, err
		case method == MethodAfter && p.After != nil:
			return struct{}{}, p.After(ctx, in.Scope, in.Reply)
		}
	case MethodGenerate:
		in, err := decode[GenerateParams](raw)
		if err != nil {
			return nil, err
		}
		i := slices.IndexFunc(p.Models, func(m Model) bool { return m.ID == in.Kind })
		if i < 0 {
			return nil, notFound("模型来源", in.Kind)
		}
		return p.Models[i].Generate(ctx, in.Provider, in.Request, func(d Delta) {
			_ = h.conn.Notify(MethodDelta, DeltaParams{Stream: in.Stream, Delta: d})
		})
	case MethodEmbed:
		in, err := decode[EmbedParams](raw)
		if err != nil {
			return nil, err
		}
		i := slices.IndexFunc(p.Models, func(m Model) bool { return m.ID == in.Kind })
		if i < 0 {
			return nil, notFound("模型来源", in.Kind)
		}
		if p.Models[i].Embed == nil {
			return nil, errors.New("该来源不支持文本向量")
		}
		return p.Models[i].Embed(ctx, in.Provider, in.Model, in.Inputs)
	}
	return nil, notFound("方法", method)
}
