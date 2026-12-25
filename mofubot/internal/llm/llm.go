// Package llm 提供与具体厂商无关的模型调用接口。
//
// 新增一种模型来源只需实现 Provider 并用 Register 注册，插件也通过同一入口接入。
// 代码中不写死任何厂商地址以外的内容：可用模型与任务分配全部由后台配置。
package llm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"
	"sync"
)

// Role 是消息角色。
type Role string

const (
	RoleUser      Role = "user"
	RoleAssistant Role = "assistant"
	// RoleTool 携带工具结果，由各协议转换为自己的表示。
	RoleTool Role = "tool"
)

// Message 是一条对话消息。
type Message struct {
	Role  Role   `json:"role"`
	Parts []Part `json:"parts"`
}

// Part 是消息的一个片段，只有一个字段有值。
type Part struct {
	Text string `json:"text,omitempty"`
	// Image 是 data URL。
	Image      string      `json:"image,omitempty"`
	ToolCall   *ToolCall   `json:"tool_call,omitempty"`
	ToolResult *ToolResult `json:"tool_result,omitempty"`
	// Opaque 保存厂商要求原样带回的内部状态，例如带签名的思考内容。
	Opaque *Opaque `json:"opaque,omitempty"`
}

// ToolCall 是模型发起的工具调用。
type ToolCall struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Arguments json.RawMessage `json:"arguments"`
	// Signature 是部分厂商要求随调用带回的签名。
	Signature string `json:"signature,omitempty"`
}

// ToolResult 是返回给模型的工具结果。
type ToolResult struct {
	CallID  string `json:"call_id"`
	Name    string `json:"name"`
	Content string `json:"content"`
	IsError bool   `json:"is_error,omitempty"`
}

// Opaque 只会发回给产生它的同一种协议，并且只在同一轮工具循环内有效：
// 部分厂商会校验它之前的全部内容未被修改，因此不要写入长期历史。
type Opaque struct {
	Kind string          `json:"kind"`
	Data json.RawMessage `json:"data"`
}

// Text 拼接消息中的全部文本。
func (m Message) Text() string {
	var b strings.Builder
	for _, p := range m.Parts {
		b.WriteString(p.Text)
	}
	return b.String()
}

// ToolCalls 返回消息中的工具调用。
func (m Message) ToolCalls() []ToolCall {
	var calls []ToolCall
	for _, p := range m.Parts {
		if p.ToolCall != nil {
			calls = append(calls, *p.ToolCall)
		}
	}
	return calls
}

// UserText 创建一条纯文本用户消息。
func UserText(text string) Message { return Message{Role: RoleUser, Parts: []Part{{Text: text}}} }

// ToolSpec 描述一个可供模型调用的工具。
type ToolSpec struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Parameters  json.RawMessage `json:"parameters"`
}

// Request 是一次模型调用。
type Request struct {
	Model     string     `json:"model"`
	System    string     `json:"system,omitempty"`
	Messages  []Message  `json:"messages"`
	Tools     []ToolSpec `json:"tools,omitempty"`
	MaxTokens int        `json:"max_tokens,omitempty"`
	// Thinking 是 ThinkingLevels 之一。
	Thinking string `json:"thinking,omitempty"`
	// Extra 会合并进请求体，用于厂商特有参数，例如温度，同名时优先于其他设置。
	Extra map[string]any `json:"extra,omitempty"`
}

// Usage 是一次调用的用量。
type Usage struct {
	Input  int `json:"input"`
	Output int `json:"output"`
	Cached int `json:"cached,omitempty"`
	// Written 是写入缓存的输入量，已计入 Input。
	Written int `json:"written,omitempty"`
	// Chars 是不按 token 收费时的计费数量：语音合成是字符数，歌曲和翻唱是首数。
	Chars int `json:"chars,omitempty"`
}

// Response 是一次调用的完整结果。
type Response struct {
	Message Message `json:"message"`
	Usage   Usage   `json:"usage"`
	// Truncated 表示因达到长度上限而中断，此时工具参数可能不完整，不能执行。
	Truncated bool `json:"truncated,omitempty"`
	// Refused 表示模型拒绝回答。
	Refused bool `json:"refused,omitempty"`
	// Thought 表示模型想过。有的服务只计入用量，不给出想了什么。
	Thought bool `json:"thought,omitempty"`
}

// Delta 是流式输出的一小段。
type Delta struct {
	Text     string `json:"text,omitempty"`
	Thinking string `json:"thinking,omitempty"`
}

// Provider 是一种模型来源。
type Provider interface {
	// Generate 调用模型，过程中用 emit 输出增量。emit 不会为空。
	Generate(ctx context.Context, req Request, emit func(Delta)) (*Response, error)
}

// Embedder 由支持文本向量的来源实现。
type Embedder interface {
	Embed(ctx context.Context, model string, inputs []string) ([][]float32, error)
}

// Picture 是生成的图片。
type Picture struct {
	MIME string
	Data []byte
}

// Painter 由支持生成图片的来源实现。
type Painter interface {
	Paint(ctx context.Context, model, prompt string) (*Picture, Usage, error)
}

// 模型的用途。
const (
	UseChat      = "chat"
	UseEmbedding = "embedding"
	UseImage     = "image"
	// UseSpeech 把文字读出来，UseHearing 把语音写成文字。
	UseSpeech  = "speech"
	UseHearing = "hearing"
	// UseVoice 与语音有关，但看不出是合成还是识别。
	UseVoice = "voice"
	// UseSong 写曲并唱出来。
	UseSong = "song"
	// UseCover 把一首现成的歌换成另一个声音唱。
	UseCover = "cover"
	// UseOther 是重排、视频等暂时用不上的模型。
	UseOther = "other"
)

// ModelInfo 是来源提供的一个模型。
type ModelInfo struct {
	ID   string `json:"id"`
	Name string `json:"name,omitempty"`
	Use  string `json:"use"`
	// Vision 表示来源声明它能看图。多数来源不声明，为假不代表不能。
	Vision bool `json:"vision"`
}

// Lister 由能列出模型的来源实现。
type Lister interface {
	List(ctx context.Context) ([]ModelInfo, error)
}

// ProviderConfig 是创建来源所需的配置。
type ProviderConfig struct {
	BaseURL string
	APIKey  string
	Headers map[string]string
	// Options 是来源自定义的选项。
	Options map[string]any
}

// Kind 描述一种可在后台选择的来源。
type Kind struct {
	ID             string `json:"id"`
	Label          string `json:"label"`
	DefaultBaseURL string `json:"default_base_url,omitempty"`
	Help           string `json:"help,omitempty"`
	SpeechOnly     bool   `json:"speech_only,omitempty"`  // 只提供语音合成
	Songs          bool   `json:"-"`                      // 实现了 Singer
	Covers         bool   `json:"-"`                      // 只提供翻唱，实现了 Coverer
	Makes          bool   `json:"makes_voices,omitempty"` // 实现了 VoiceMaker
	// CharPrice 是按字数收费的来源每百万计费字符的价格，单位为美元。
	CharPrice float64                                `json:"-"`
	New       func(ProviderConfig) (Provider, error) `json:"-"`
}

var (
	kindsMu sync.RWMutex
	kinds   = map[string]Kind{}
)

// Register 登记一种来源，相同 ID 会被替换。
func Register(k Kind) {
	kindsMu.Lock()
	defer kindsMu.Unlock()
	kinds[k.ID] = k
}

// Unregister 移除一种来源，用于插件停用。
func Unregister(id string) {
	kindsMu.Lock()
	defer kindsMu.Unlock()
	delete(kinds, id)
}

// KindOf 返回指定的来源种类，不存在时为零值。
func KindOf(id string) Kind {
	kindsMu.RLock()
	defer kindsMu.RUnlock()
	return kinds[id]
}

// Kinds 按 ID 列出全部来源。
func Kinds() []Kind {
	kindsMu.RLock()
	defer kindsMu.RUnlock()
	return slices.SortedFunc(maps.Values(kinds), func(a, b Kind) int { return strings.Compare(a.ID, b.ID) })
}

// NewProvider 创建指定种类的来源。
func NewProvider(kind string, cfg ProviderConfig) (Provider, error) {
	kindsMu.RLock()
	k, ok := kinds[kind]
	kindsMu.RUnlock()
	if !ok {
		return nil, fmt.Errorf("模型来源 %q 不可用，相应插件可能没有启用", kind)
	}
	if cfg.BaseURL == "" {
		cfg.BaseURL = k.DefaultBaseURL
	}
	cfg.BaseURL = strings.TrimRight(cfg.BaseURL, "/")
	return k.New(cfg)
}

// APIError 是模型服务返回的错误。
type APIError struct {
	Status  int
	Message string
}

func (e *APIError) Error() string {
	return fmt.Sprintf("模型服务返回 %d：%s", e.Status, e.Message)
}

// Retryable 判断换一个模型或稍后重试是否可能成功。
func Retryable(err error) bool {
	if errors.Is(err, context.Canceled) {
		return false
	}
	if e, ok := errors.AsType[*APIError](err); ok {
		return e.Status == 408 || e.Status == 409 || e.Status == 429 || e.Status >= 500
	}
	return true
}

// 密钥出问题的原因。
const (
	KeyLimited = "limited" // 请求太频繁，或这段时间的额度用完了
	KeyBroke   = "broke"   // 没有余额
	KeyRefused = "refused" // 无效或没有权限
)

// KeyTrouble 判断失败是不是密钥的问题，换一个密钥可能成功。与密钥无关时为空。
func KeyTrouble(err error) string {
	e, ok := errors.AsType[*APIError](err)
	if !ok {
		return ""
	}
	message := strings.ToLower(e.Message)
	says := func(words ...string) bool {
		return slices.ContainsFunc(words, func(w string) bool { return strings.Contains(message, w) })
	}
	switch e.Status {
	case 400:
		// 有的服务对无效的密钥和用完的余额返回 400。
		if says("api key") {
			return KeyRefused
		}
		if says("credit balance") {
			return KeyBroke
		}
	case 402:
		return KeyBroke
	case 401, 403:
		if says("balance", "余额") {
			return KeyBroke
		}
		return KeyRefused
	case 429:
		if says("balance", "余额", "insufficient_quota") {
			return KeyBroke
		}
		return KeyLimited
	}
	return ""
}

func splitDataURL(s string) (mime, data string, ok bool) {
	rest, ok := strings.CutPrefix(s, "data:")
	if !ok {
		return "", "", false
	}
	mime, data, ok = strings.Cut(rest, ";base64,")
	return mime, data, ok
}
