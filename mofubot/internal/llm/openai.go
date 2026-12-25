package llm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strings"
)

func init() {
	Register(Kind{ID: "openai", Label: "OpenAI 兼容接口", DefaultBaseURL: "https://api.openai.com/v1",
		Help: "适用于所有提供 /chat/completions 的服务，包括本地模型。", New: func(cfg ProviderConfig) (Provider, error) { return &openAI{cfg}, nil }})
}

type openAI struct{ cfg ProviderConfig }

func (p *openAI) headers() map[string]string {
	auth := ""
	if p.cfg.APIKey != "" {
		auth = "Bearer " + p.cfg.APIKey
	}
	return headersWith(p.cfg, map[string]string{"Authorization": auth})
}

const openAIReasoning = "openai.reasoning_content"

func (p *openAI) messages(req Request) []map[string]any {
	out := make([]map[string]any, 0, len(req.Messages)+1)
	if req.System != "" {
		out = append(out, map[string]any{"role": "system", "content": req.System})
	}
	for _, m := range req.Messages {
		switch m.Role {
		case RoleTool:
			for _, part := range m.Parts {
				if r := part.ToolResult; r != nil {
					out = append(out, map[string]any{"role": "tool", "tool_call_id": r.CallID, "content": r.Content})
				}
			}
			// 附在工具结果后面的提醒不属于任何一次调用，要另外写一条。
			if note := m.Text(); note != "" {
				out = append(out, map[string]any{"role": "user", "content": note})
			}
		case RoleAssistant:
			msg := map[string]any{"role": "assistant", "content": m.Text()}
			var calls []map[string]any
			for _, part := range m.Parts {
				if c := part.ToolCall; c != nil {
					calls = append(calls, map[string]any{"id": c.ID, "type": "function", "function": map[string]any{"name": c.Name, "arguments": string(c.Arguments)}})
				}
				// 部分思考模型要求带回思考内容，没有调用工具的那一轮也一样，否则拒绝请求。
				if part.Opaque != nil && part.Opaque.Kind == openAIReasoning {
					msg["reasoning_content"] = part.Opaque.Data
				}
			}
			if len(calls) > 0 {
				msg["tool_calls"] = calls
			}
			out = append(out, msg)
		default:
			if !slices.ContainsFunc(m.Parts, func(p Part) bool { return p.Image != "" }) {
				out = append(out, map[string]any{"role": "user", "content": m.Text()})
				continue
			}
			var content []map[string]any
			for _, part := range m.Parts {
				if part.Text != "" {
					content = append(content, map[string]any{"type": "text", "text": part.Text})
				}
				if part.Image != "" {
					content = append(content, map[string]any{"type": "image_url", "image_url": map[string]any{"url": part.Image}})
				}
			}
			out = append(out, map[string]any{"role": "user", "content": content})
		}
	}
	return out
}

func (p *openAI) Generate(ctx context.Context, req Request, emit func(Delta)) (*Response, error) {
	if p.usesResponses() {
		return p.respond(ctx, req, emit)
	}
	return p.complete(ctx, req, emit)
}

// complete 使用各家都兼容的 /chat/completions。
func (p *openAI) complete(ctx context.Context, req Request, emit func(Delta)) (*Response, error) {
	body := map[string]any{"model": req.Model, "messages": p.messages(req), "stream": true, "stream_options": map[string]any{"include_usage": true}}
	if len(req.Tools) > 0 {
		tools := make([]map[string]any, 0, len(req.Tools))
		for _, t := range req.Tools {
			tools = append(tools, map[string]any{"type": "function", "function": map[string]any{"name": t.Name, "description": t.Description, "parameters": t.Parameters}})
		}
		body["tools"] = tools
	}
	if req.MaxTokens > 0 {
		// 各家对上限字段的命名不同，允许在来源选项中指定。
		field, _ := p.cfg.Options["max_tokens_field"].(string)
		if field == "" {
			field = "max_tokens"
		}
		body[field] = req.MaxTokens
	}
	vendor := ""
	if v, _ := vendorOf("openai", p.cfg.BaseURL); v != nil {
		vendor = v.ID
	}
	endpoint := p.cfg.BaseURL + "/chat/completions"
	plain, compat := thinkingParams(vendor, req.Thinking), geminiCompatParams(vendor, req.Model, req.Thinking)
	if _, known := geminiPlain.Load(endpoint + " " + req.Model); known {
		compat = nil
	}

	type call struct{ id, name, args string }
	var (
		text, reasoning strings.Builder
		calls           []call
		resp            Response
		finished        bool
		splitter        thoughtSplitter
	)
	say := func(content string, last bool) {
		thinking, spoken := splitter.push(content, last)
		if thinking != "" {
			resp.Thought = true
			emit(Delta{Thinking: thinking})
		}
		if spoken != "" {
			text.WriteString(spoken)
			emit(Delta{Text: spoken})
		}
	}
	read := func(data []byte) error {
		var chunk struct {
			Error   *struct{ Message string } `json:"error"`
			Choices []struct {
				Delta struct {
					Content          string `json:"content"`
					ReasoningContent string `json:"reasoning_content"`
					Reasoning        string `json:"reasoning"`
					Refusal          string `json:"refusal"`
					ToolCalls        []struct {
						Index    *int   `json:"index"`
						ID       string `json:"id"`
						Function struct {
							Name      string `json:"name"`
							Arguments string `json:"arguments"`
						} `json:"function"`
					} `json:"tool_calls"`
				} `json:"delta"`
				FinishReason string `json:"finish_reason"`
			} `json:"choices"`
			Usage *struct {
				PromptTokens        int `json:"prompt_tokens"`
				CompletionTokens    int `json:"completion_tokens"`
				PromptTokensDetails struct {
					CachedTokens int `json:"cached_tokens"`
				} `json:"prompt_tokens_details"`
				CompletionTokensDetails struct {
					ReasoningTokens int `json:"reasoning_tokens"`
				} `json:"completion_tokens_details"`
			} `json:"usage"`
		}
		if err := json.Unmarshal(data, &chunk); err != nil {
			return fmt.Errorf("模型输出无法解析: %w", err)
		}
		if chunk.Error != nil {
			return &APIError{Status: 502, Message: chunk.Error.Message}
		}
		if u := chunk.Usage; u != nil {
			resp.Usage = Usage{Input: u.PromptTokens, Output: u.CompletionTokens, Cached: u.PromptTokensDetails.CachedTokens}
			resp.Thought = resp.Thought || u.CompletionTokensDetails.ReasoningTokens > 0
		}
		for _, choice := range chunk.Choices {
			d := choice.Delta
			if d.Content != "" {
				say(d.Content, false)
			}
			if d.Refusal != "" {
				resp.Refused = true
				text.WriteString(d.Refusal)
				emit(Delta{Text: d.Refusal})
			}
			if d.ReasoningContent != "" {
				reasoning.WriteString(d.ReasoningContent)
				emit(Delta{Thinking: d.ReasoningContent})
			} else if d.Reasoning != "" {
				emit(Delta{Thinking: d.Reasoning})
			}
			for _, c := range d.ToolCalls {
				// 个别兼容服务不返回 index，此时以新的 id 作为新调用的开始。
				i := len(calls) - 1
				if c.Index != nil {
					i = *c.Index
				} else if c.ID != "" {
					i = len(calls)
				}
				if i < 0 || i > 128 {
					return errors.New("模型返回了无效的工具调用序号")
				}
				for len(calls) <= i {
					calls = append(calls, call{})
				}
				if c.ID != "" {
					calls[i].id = c.ID
				}
				calls[i].name += c.Function.Name
				calls[i].args += c.Function.Arguments
			}
			if choice.FinishReason != "" {
				finished = true
				resp.Truncated = choice.FinishReason == "length"
				resp.Refused = resp.Refused || choice.FinishReason == "content_filter"
			}
		}
		return nil
	}
	send := func(thinking map[string]any) error {
		request := maps.Clone(body)
		maps.Copy(request, thinking)
		return postSSE(ctx, endpoint, p.headers(), withExtra(request, req.Extra), read)
	}
	var err error
	if compat == nil {
		err = send(plain)
	} else if err = send(compat); badRequest(err) {
		// 中转服务可能不认识 extra_body，这时按普通写法再试；仍然失败就与它无关，返回第一次的说明。
		if retried := send(plain); !badRequest(retried) {
			if err = retried; err == nil {
				geminiPlain.Store(endpoint+" "+req.Model, true)
			}
		}
	}
	if err != nil {
		return nil, err
	}
	say("", true)
	if !finished && text.Len() == 0 && len(calls) == 0 {
		return nil, errors.New("模型连接提前结束，没有返回内容")
	}
	resp.Message.Role = RoleAssistant
	if reasoning.Len() > 0 {
		raw, _ := json.Marshal(reasoning.String())
		resp.Message.Parts = append(resp.Message.Parts, Part{Opaque: &Opaque{Kind: openAIReasoning, Data: raw}})
	}
	if text.Len() > 0 {
		resp.Message.Parts = append(resp.Message.Parts, Part{Text: text.String()})
	}
	for i, c := range calls {
		if c.id == "" {
			c.id = fmt.Sprintf("call_%d", i)
		}
		resp.Message.Parts = append(resp.Message.Parts, Part{ToolCall: &ToolCall{ID: c.id, Name: c.name, Arguments: argumentsOf(c.args)}})
	}
	return &resp, nil
}

func (p *openAI) Embed(ctx context.Context, model string, inputs []string) ([][]float32, error) {
	var out struct {
		Data []struct {
			Index     int       `json:"index"`
			Embedding []float32 `json:"embedding"`
		} `json:"data"`
	}
	if err := postJSON(ctx, p.cfg.BaseURL+"/embeddings", p.headers(), map[string]any{"model": model, "input": inputs}, &out); err != nil {
		return nil, err
	}
	vectors := make([][]float32, len(inputs))
	for _, d := range out.Data {
		if d.Index >= 0 && d.Index < len(vectors) {
			vectors[d.Index] = d.Embedding
		}
	}
	return vectors, checkVectors(vectors)
}

func checkVectors(vectors [][]float32) error {
	for _, v := range vectors {
		if len(v) == 0 || len(v) != len(vectors[0]) {
			return errors.New("向量服务返回的数量或维度不完整")
		}
	}
	return nil
}

func badRequest(err error) bool {
	api, ok := errors.AsType[*APIError](err)
	return ok && (api.Status == http.StatusBadRequest || api.Status == http.StatusUnprocessableEntity)
}
