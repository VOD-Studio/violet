// Package plugin 用于编写 MofuBot 插件。
//
// 插件是由 MofuBot 启动的独立程序，通过标准输入输出收发按行分隔的 JSON-RPC 2.0
// 消息，因此可以用任何语言编写；本包是 Go 语言的封装。约定见 README.md。
package plugin

import (
	"encoding/json"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

// ProtocolVersion 是插件协议版本，不兼容的变化才会递增。
const ProtocolVersion = 1

// MofuBot 调用插件的方法。
const (
	MethodInitialize = "initialize"
	MethodTool       = "tool/call"
	MethodCommand    = "command/run"
	MethodBefore     = "hook/before"
	MethodContext    = "hook/context"
	MethodAfter      = "hook/after"
	MethodGenerate   = "model/generate"
	MethodEmbed      = "model/embed"
)

// 插件调用 MofuBot 的方法。
const (
	// MethodDelta 是通知，携带 model/generate 的流式增量。
	MethodDelta        = "model/delta"
	MethodHostGenerate = "host/generate"
	MethodHostSearch   = "host/search"
	MethodHostRender   = "host/render"
)

// 可以声明的钩子。
const (
	// HookBefore 在回答前执行，可以改写用户的话或直接给出回答。聊天室里只在有人找 MofuBot 说话时执行。
	HookBefore = "before"
	// HookContext 为这一轮补充背景信息。
	HookContext = "context"
	// HookAfter 在回答保存后执行，聊天室里是发出之后。
	HookAfter = "after"
)

// Manifest 是插件目录中的 plugin.json。
type Manifest struct {
	// ID 由小写字母、数字和连字符组成，安装后不能改变。
	ID          string `json:"id"`
	Name        string `json:"name"`
	Version     string `json:"version"`
	Description string `json:"description,omitempty"`
	Author      string `json:"author,omitempty"`
	Homepage    string `json:"homepage,omitempty"`
	// Protocol 是插件使用的协议版本。
	Protocol int `json:"protocol"`
	// Command 是启动命令，以 ./ 开头的程序相对插件目录查找。
	Command []string `json:"command"`
	// Platforms 按“系统/架构”覆盖 Command，用于同一个安装包支持多种平台。
	Platforms map[string][]string `json:"platforms,omitempty"`
	// Config 是可以在后台填写的配置项。
	Config []ConfigField `json:"config,omitempty"`
}

// ConfigField 是一个配置项。
type ConfigField struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	// Type 为 text、secret、number、boolean 或 select。secret 加密保存且不会再次显示。
	Type     string   `json:"type"`
	Help     string   `json:"help,omitempty"`
	Required bool     `json:"required,omitempty"`
	Default  any      `json:"default,omitempty"`
	Options  []string `json:"options,omitempty"`
}

// InitializeParams 是启动后的第一个请求。
type InitializeParams struct {
	Protocol int            `json:"protocol"`
	Host     string         `json:"host"`
	Config   map[string]any `json:"config"`
	// DataDir 供插件保存自己的数据，升级和停用后保留。
	DataDir string `json:"data_dir"`
}

// Capabilities 是插件提供的能力，作为 initialize 的结果返回。
type Capabilities struct {
	Tools    []ToolInfo    `json:"tools,omitempty"`
	Commands []CommandInfo `json:"commands,omitempty"`
	Hooks    []string      `json:"hooks,omitempty"`
	Models   []ModelInfo   `json:"models,omitempty"`
}

// ToolInfo 描述一个交给模型使用的工具。
type ToolInfo struct {
	Name        string `json:"name"`
	Title       string `json:"title"`
	Description string `json:"description"`
	// Parameters 是 JSON Schema，留空表示没有参数。
	Parameters json.RawMessage `json:"parameters,omitempty"`
	// ReadOnly 表示没有副作用。
	ReadOnly bool `json:"read_only,omitempty"`
	// OwnData 表示只改动 Scope.Speaker 自己存在插件里的数据，例如备忘。
	// 两者都没有的工具每次执行前都要用户在窗口里同意，聊天室里没有地方询问，因此不提供。
	OwnData bool `json:"own_data,omitempty"`
	// Admin 表示只有网站管理员可以使用。
	Admin bool `json:"admin,omitempty"`
}

// CommandInfo 描述一个以 / 开头的命令。命令由用户在窗口或聊天室里直接输入，不经过模型。
type CommandInfo struct {
	// Name 建议用英文，Description 用使用者的语言。
	Name        string `json:"name"`
	Description string `json:"description"`
	// Aliases 是也能使用、但不列出的名称。执行时插件收到的仍是 Name。
	Aliases []string `json:"aliases,omitempty"`
	Admin   bool     `json:"admin,omitempty"`
}

// ModelInfo 描述一种模型来源，启用后出现在后台的来源种类中。
type ModelInfo struct {
	ID             string `json:"id"`
	Label          string `json:"label"`
	Help           string `json:"help,omitempty"`
	DefaultBaseURL string `json:"default_base_url,omitempty"`
}

// Scope 说明当前是谁在哪里对话。用户的登录凭据不会交给插件。
type Scope struct {
	SiteID         string `json:"site_id"`
	ConversationID string `json:"conversation_id"`
	// Owner 是用户在该网站内的稳定标识，在聊天室里是聊天室。
	Owner string `json:"owner"`
	// Speaker 是说话的人，保存个人数据时用它区分。聊天室里没有具体的人时为空。
	Speaker string `json:"speaker,omitempty"`
	// Room 表示在聊天室里，结果所有人都能看到。
	Room     bool   `json:"room,omitempty"`
	UserName string `json:"user_name,omitempty"`
	Admin    bool   `json:"admin,omitempty"`
	Persona  string `json:"persona"`
	Text     string `json:"text"`
}

// ToolParams 是 tool/call 的参数。
type ToolParams struct {
	Name      string          `json:"name"`
	Arguments json.RawMessage `json:"arguments"`
	Scope     Scope           `json:"scope"`
}

// CommandParams 是 command/run 的参数。
type CommandParams struct {
	Name  string `json:"name"`
	Args  string `json:"args"`
	Scope Scope  `json:"scope"`
}

// Result 是工具或命令的结果。
type Result struct {
	Text string `json:"text"`
	// Image 是附带在回答中的图片（data URL），最长 4 MB，超过时不会发出。
	Image string `json:"image,omitempty"`
}

// HookParams 是钩子的参数，Reply 只在 hook/after 中有值。
type HookParams struct {
	Scope Scope  `json:"scope"`
	Reply string `json:"reply,omitempty"`
}

// BeforeResult 是 hook/before 的结果，两项都为空时不做改变。
type BeforeResult struct {
	// Text 替换交给模型的用户消息，对话记录仍保存原文。
	Text string `json:"text,omitempty"`
	// Reply 直接作为回答，不再调用模型。
	Reply string `json:"reply,omitempty"`
}

// 模型调用的类型与 MofuBot 内部一致，字段说明见 internal/llm。
type (
	Request    = llm.Request
	Response   = llm.Response
	Message    = llm.Message
	Part       = llm.Part
	Role       = llm.Role
	ToolCall   = llm.ToolCall
	ToolResult = llm.ToolResult
	ToolSpec   = llm.ToolSpec
	Usage      = llm.Usage
	Delta      = llm.Delta
)

// 消息角色。
const (
	RoleUser      = llm.RoleUser
	RoleAssistant = llm.RoleAssistant
	RoleTool      = llm.RoleTool
)

// ProviderConfig 是后台为模型来源填写的接口信息。
type ProviderConfig struct {
	BaseURL string            `json:"base_url,omitempty"`
	APIKey  string            `json:"api_key,omitempty"`
	Headers map[string]string `json:"headers,omitempty"`
	Options map[string]any    `json:"options,omitempty"`
}

// GenerateParams 是 model/generate 的参数。
type GenerateParams struct {
	Kind     string         `json:"kind"`
	Provider ProviderConfig `json:"provider"`
	Request  Request        `json:"request"`
	// Stream 用于标识这次调用的增量通知。
	Stream string `json:"stream"`
}

// DeltaParams 是 model/delta 通知的参数。
type DeltaParams struct {
	Stream string `json:"stream"`
	Delta  Delta  `json:"delta"`
}

// EmbedParams 是 model/embed 的参数。
type EmbedParams struct {
	Kind     string         `json:"kind"`
	Provider ProviderConfig `json:"provider"`
	Model    string         `json:"model"`
	Inputs   []string       `json:"inputs"`
}

// HostGenerateParams 让 MofuBot 用后台配置的模型完成一次调用。
type HostGenerateParams struct {
	SiteID string `json:"site_id,omitempty"`
	System string `json:"system,omitempty"`
	Prompt string `json:"prompt"`
}

// HostSearchParams 检索某个网站的公开内容。
type HostSearchParams struct {
	SiteID string `json:"site_id"`
	Query  string `json:"query"`
	Limit  int    `json:"limit,omitempty"`
}

// HostRenderParams 把 HTML 渲染成图片，高度随内容而定。
type HostRenderParams struct {
	HTML string `json:"html"`
	// Width 是页面宽度，默认为 1200，最大为 2000。
	Width int `json:"width,omitempty"`
}

// Hit 是一条检索结果。
type Hit struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	URL     string `json:"url"`
	Excerpt string `json:"excerpt"`
}
