package llm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"strings"
)

func init() {
	Register(Kind{ID: "anthropic", Label: "Anthropic", DefaultBaseURL: "https://api.anthropic.com",
		Help: "使用 Messages 接口，也适用于兼容该接口的服务。", New: func(cfg ProviderConfig) (Provider, error) { return &anthropic{cfg}, nil }})
}

type anthropic struct{ cfg ProviderConfig }

func (p *anthropic) headers() map[string]string {
	return headersWith(p.cfg, map[string]string{"x-api-key": p.cfg.APIKey, "anthropic-version": "2023-06-01"})
}

const (
	anthropicThinking  = "anthropic.thinking"
	anthropicMaxTokens = 16000
)

func anthropicMessages(messages []Message) []map[string]any {
	var out []map[string]any
	for _, m := range messages {
		role := "user"
		if m.Role == RoleAssistant {
			role = "assistant"
		}
		var content []any
		for _, p := range m.Parts {
			switch {
			case p.Opaque != nil:
				if p.Opaque.Kind == anthropicThinking {
					content = append(content, p.Opaque.Data)
				}
			case p.ToolCall != nil:
				content = append(content, map[string]any{"type": "tool_use", "id": p.ToolCall.ID, "name": p.ToolCall.Name, "input": p.ToolCall.Arguments})
			case p.ToolResult != nil:
				content = append(content, map[string]any{"type": "tool_result", "tool_use_id": p.ToolResult.CallID, "content": p.ToolResult.Content, "is_error": p.ToolResult.IsError})
			case p.Image != "":
				if mime, data, ok := splitDataURL(p.Image); ok {
					content = append(content, map[string]any{"type": "image", "source": map[string]any{"type": "base64", "media_type": mime, "data": data}})
				}
			case p.Text != "":
				content = append(content, map[string]any{"type": "text", "text": p.Text})
			}
		}
		if len(content) == 0 {
			continue
		}
		// 相邻同角色消息合并，工具结果与随后的用户消息必须在同一条里。
		if n := len(out); n > 0 && out[n-1]["role"] == role {
			out[n-1]["content"] = append(out[n-1]["content"].([]any), content...)
			continue
		}
		out = append(out, map[string]any{"role": role, "content": content})
	}
	return out
}

func (p *anthropic) Generate(ctx context.Context, req Request, emit func(Delta)) (*Response, error) {
	cache := map[string]any{"type": "ephemeral"}
	body := map[string]any{"model": req.Model, "messages": anthropicMessages(req.Messages), "stream": true, "max_tokens": anthropicMaxTokens}
	if req.MaxTokens > 0 {
		body["max_tokens"] = req.MaxTokens
	}
	if req.System != "" {
		body["system"] = []any{map[string]any{"type": "text", "text": req.System, "cache_control": cache}}
	}
	if len(req.Tools) > 0 {
		tools := make([]map[string]any, 0, len(req.Tools))
		for _, t := range req.Tools {
			tools = append(tools, map[string]any{"name": t.Name, "description": t.Description, "input_schema": t.Parameters})
		}
		body["tools"] = tools
	}
	maps.Copy(body, anthropicThinkingParams(req.Thinking))
	// 没有设置时不改变模型的习惯。已知它会思考却不给内容时，才要求给出摘要。
	spot := p.cfg.BaseURL + " " + req.Model
	silent, _ := anthropicSilent.Load(spot)
	summarize := silent == true && req.Thinking == ""
	if summarize {
		body["thinking"] = map[string]any{"type": "adaptive", "display": "summarized"}
	}

	type block struct {
		kind, id, name, signature string
		text                      strings.Builder
		raw                       json.RawMessage
	}
	var (
		blocks  []*block
		resp    Response
		stopped bool
	)
	read := func(data []byte) error {
		var e struct {
			Type    string `json:"type"`
			Index   int    `json:"index"`
			Message struct {
				Usage anthropicUsage `json:"usage"`
			} `json:"message"`
			ContentBlock json.RawMessage `json:"content_block"`
			Delta        struct {
				Type        string `json:"type"`
				Text        string `json:"text"`
				PartialJSON string `json:"partial_json"`
				Thinking    string `json:"thinking"`
				Signature   string `json:"signature"`
				StopReason  string `json:"stop_reason"`
			} `json:"delta"`
			Usage anthropicUsage `json:"usage"`
			Error struct {
				Type    string `json:"type"`
				Message string `json:"message"`
			} `json:"error"`
		}
		if err := json.Unmarshal(data, &e); err != nil {
			return fmt.Errorf("模型输出无法解析: %w", err)
		}
		switch e.Type {
		case "message_start":
			u := e.Message.Usage
			resp.Usage = Usage{Input: u.Input + u.CacheRead + u.CacheWrite, Cached: u.CacheRead, Written: u.CacheWrite}
		case "content_block_start":
			var head struct{ Type, ID, Name, Text, Thinking string }
			if err := json.Unmarshal(e.ContentBlock, &head); err != nil {
				return err
			}
			b := &block{kind: head.Type, id: head.ID, name: head.Name, raw: e.ContentBlock}
			b.text.WriteString(head.Text + head.Thinking)
			blocks = append(blocks, b)
		case "content_block_delta":
			if e.Index < 0 || e.Index >= len(blocks) {
				return errors.New("模型输出的内容序号无效")
			}
			b := blocks[e.Index]
			b.text.WriteString(e.Delta.Text + e.Delta.PartialJSON + e.Delta.Thinking)
			b.signature += e.Delta.Signature
			if e.Delta.Text != "" || e.Delta.Thinking != "" {
				emit(Delta{Text: e.Delta.Text, Thinking: e.Delta.Thinking})
			}
		case "message_delta":
			resp.Usage.Output = e.Usage.Output
			resp.Truncated = e.Delta.StopReason == "max_tokens"
			resp.Refused = e.Delta.StopReason == "refusal"
			if e.Delta.StopReason == "schema_enforcement_failed" {
				return &APIError{Status: 502, Message: "模型输出不符合工具参数结构"}
			}
		case "message_stop":
			stopped = true
		case "error":
			return &APIError{Status: 529, Message: e.Error.Message}
		}
		return nil
	}
	send := func() error {
		return postSSE(ctx, p.cfg.BaseURL+"/v1/messages", p.headers(), withExtra(body, req.Extra), read)
	}
	err := send()
	if summarize && badRequest(err) {
		delete(body, "thinking")
		if retried := send(); !badRequest(retried) {
			anthropicSilent.Store(spot, false)
			err = retried
		}
	}
	if err != nil {
		return nil, err
	}
	if !stopped {
		return nil, errors.New("模型连接提前结束")
	}
	resp.Message.Role = RoleAssistant
	for _, b := range blocks {
		switch b.kind {
		case "text":
			if b.text.Len() > 0 {
				resp.Message.Parts = append(resp.Message.Parts, Part{Text: b.text.String()})
			}
		case "tool_use":
			resp.Message.Parts = append(resp.Message.Parts, Part{ToolCall: &ToolCall{ID: b.id, Name: b.name, Arguments: argumentsOf(b.text.String())}})
		case "thinking":
			resp.Thought = true
			if req.Thinking == "" && b.text.Len() == 0 {
				anthropicSilent.LoadOrStore(spot, true)
			}
			raw, _ := json.Marshal(map[string]string{"type": "thinking", "thinking": b.text.String(), "signature": b.signature})
			resp.Message.Parts = append(resp.Message.Parts, Part{Opaque: &Opaque{Kind: anthropicThinking, Data: raw}})
		case "redacted_thinking":
			resp.Thought = true
			resp.Message.Parts = append(resp.Message.Parts, Part{Opaque: &Opaque{Kind: anthropicThinking, Data: b.raw}})
		}
	}
	return &resp, nil
}

type anthropicUsage struct {
	Input      int `json:"input_tokens"`
	Output     int `json:"output_tokens"`
	CacheRead  int `json:"cache_read_input_tokens"`
	CacheWrite int `json:"cache_creation_input_tokens"`
}
