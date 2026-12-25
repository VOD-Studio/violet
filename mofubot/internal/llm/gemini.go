package llm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/url"
	"strings"
)

func init() {
	Register(Kind{ID: "gemini", Label: "Google Gemini", DefaultBaseURL: "https://generativelanguage.googleapis.com/v1beta",
		Help: "使用 generateContent 接口。", Songs: true, New: func(cfg ProviderConfig) (Provider, error) { return &gemini{cfg}, nil }})
}

type gemini struct{ cfg ProviderConfig }

func (p *gemini) headers() map[string]string {
	return headersWith(p.cfg, map[string]string{"x-goog-api-key": p.cfg.APIKey})
}

func (p *gemini) endpoint(model, method string) string {
	return p.cfg.BaseURL + "/models/" + url.PathEscape(strings.TrimPrefix(model, "models/")) + ":" + method
}

func geminiContents(messages []Message) []map[string]any {
	var out []map[string]any
	for _, m := range messages {
		role := "user"
		if m.Role == RoleAssistant {
			role = "model"
		}
		var parts []any
		for _, p := range m.Parts {
			switch {
			case p.ToolCall != nil:
				part := map[string]any{"functionCall": map[string]any{"name": p.ToolCall.Name, "args": p.ToolCall.Arguments}}
				if p.ToolCall.Signature != "" {
					part["thoughtSignature"] = p.ToolCall.Signature
				}
				parts = append(parts, part)
			case p.ToolResult != nil:
				key := "result"
				if p.ToolResult.IsError {
					key = "error"
				}
				parts = append(parts, map[string]any{"functionResponse": map[string]any{"name": p.ToolResult.Name, "response": map[string]any{key: p.ToolResult.Content}}})
			case p.Image != "":
				if mime, data, ok := splitDataURL(p.Image); ok {
					parts = append(parts, map[string]any{"inlineData": map[string]any{"mimeType": mime, "data": data}})
				}
			case p.Text != "":
				parts = append(parts, map[string]any{"text": p.Text})
			}
		}
		if len(parts) == 0 {
			continue
		}
		if n := len(out); n > 0 && out[n-1]["role"] == role {
			out[n-1]["parts"] = append(out[n-1]["parts"].([]any), parts...)
			continue
		}
		out = append(out, map[string]any{"role": role, "parts": parts})
	}
	return out
}

func (p *gemini) Generate(ctx context.Context, req Request, emit func(Delta)) (*Response, error) {
	body := map[string]any{"contents": geminiContents(req.Messages)}
	if req.System != "" {
		body["systemInstruction"] = map[string]any{"parts": []any{map[string]any{"text": req.System}}}
	}
	if len(req.Tools) > 0 {
		declarations := make([]map[string]any, 0, len(req.Tools))
		for _, t := range req.Tools {
			declarations = append(declarations, map[string]any{"name": t.Name, "description": t.Description, "parametersJsonSchema": t.Parameters})
		}
		body["tools"] = []any{map[string]any{"functionDeclarations": declarations}}
	}
	generation := map[string]any{}
	if req.MaxTokens > 0 {
		generation["maxOutputTokens"] = req.MaxTokens
	}

	resp := Response{Message: Message{Role: RoleAssistant}}
	var (
		text     strings.Builder
		finished bool
	)
	flush := func() {
		if text.Len() > 0 {
			resp.Message.Parts = append(resp.Message.Parts, Part{Text: text.String()})
			text.Reset()
		}
	}
	read := func(data []byte) error {
		var chunk struct {
			Error          *struct{ Message string } `json:"error"`
			PromptFeedback struct {
				BlockReason string `json:"blockReason"`
			} `json:"promptFeedback"`
			Candidates []struct {
				Content struct {
					Parts []json.RawMessage `json:"parts"`
				} `json:"content"`
				FinishReason string `json:"finishReason"`
			} `json:"candidates"`
			UsageMetadata struct {
				Prompt   int `json:"promptTokenCount"`
				Output   int `json:"candidatesTokenCount"`
				Thoughts int `json:"thoughtsTokenCount"`
				Cached   int `json:"cachedContentTokenCount"`
			} `json:"usageMetadata"`
		}
		if err := json.Unmarshal(data, &chunk); err != nil {
			return fmt.Errorf("模型输出无法解析: %w", err)
		}
		if chunk.Error != nil {
			return &APIError{Status: 502, Message: chunk.Error.Message}
		}
		if chunk.PromptFeedback.BlockReason != "" {
			resp.Refused, finished = true, true
		}
		if u := chunk.UsageMetadata; u.Prompt > 0 {
			resp.Usage = Usage{Input: u.Prompt, Output: u.Output + u.Thoughts, Cached: u.Cached}
			resp.Thought = resp.Thought || u.Thoughts > 0
		}
		for _, c := range chunk.Candidates {
			for _, raw := range c.Content.Parts {
				var part struct {
					Text             string `json:"text"`
					Thought          bool   `json:"thought"`
					ThoughtSignature string `json:"thoughtSignature"`
					FunctionCall     *struct {
						ID   string          `json:"id"`
						Name string          `json:"name"`
						Args json.RawMessage `json:"args"`
					} `json:"functionCall"`
				}
				if err := json.Unmarshal(raw, &part); err != nil {
					return err
				}
				switch {
				case part.FunctionCall != nil:
					flush()
					id := part.FunctionCall.ID
					if id == "" {
						id = fmt.Sprintf("call_%d", len(resp.Message.Parts))
					}
					resp.Message.Parts = append(resp.Message.Parts, Part{ToolCall: &ToolCall{ID: id, Name: part.FunctionCall.Name,
						Arguments: argumentsOf(string(part.FunctionCall.Args)), Signature: part.ThoughtSignature}})
				case part.Thought:
					emit(Delta{Thinking: part.Text})
				case part.Text != "":
					text.WriteString(part.Text)
					emit(Delta{Text: part.Text})
				}
			}
			switch c.FinishReason {
			case "":
			case "MAX_TOKENS":
				finished, resp.Truncated = true, true
			case "SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII":
				finished, resp.Refused = true, true
			default:
				finished = true
			}
		}
		return nil
	}
	endpoint := p.endpoint(req.Model, "streamGenerateContent")
	send := func(thinking map[string]any) error {
		config := maps.Clone(generation)
		if thinking != nil {
			config["thinkingConfig"] = thinking
		}
		if delete(body, "generationConfig"); len(config) > 0 {
			body["generationConfig"] = config
		}
		return postSSE(ctx, endpoint+"?alt=sse", p.headers(), withExtra(body, req.Extra), read)
	}
	_, budgeted := geminiBudgeted.Load(endpoint)
	thinking, simpler, known := geminiThinkingConfig(req.Thinking, budgeted), geminiThinkingConfig(req.Thinking, true), &geminiBudgeted
	retry := req.Thinking != ThinkingOff && !budgeted
	if req.Thinking == "" {
		simpler, known, retry = nil, &geminiThoughtless, true
		if _, thoughtless := geminiThoughtless.Load(endpoint); thoughtless {
			thinking, retry = nil, false
		}
	}
	err := send(thinking)
	if retry && rejectsThinking(err) {
		// 两种写法都被拒绝时，返回第一次的说明。
		if retried := send(simpler); !rejectsThinking(retried) {
			err = retried
		}
		if err == nil {
			known.Store(endpoint, true)
		}
	}
	if err != nil {
		return nil, err
	}
	flush()
	if !finished {
		return nil, errors.New("模型连接提前结束")
	}
	return &resp, nil
}

func (p *gemini) Embed(ctx context.Context, model string, inputs []string) ([][]float32, error) {
	name := "models/" + strings.TrimPrefix(model, "models/")
	requests := make([]map[string]any, len(inputs))
	for i, text := range inputs {
		requests[i] = map[string]any{"model": name, "content": map[string]any{"parts": []any{map[string]any{"text": text}}}}
	}
	var out struct {
		Embeddings []struct {
			Values []float32 `json:"values"`
		} `json:"embeddings"`
	}
	if err := postJSON(ctx, p.endpoint(model, "batchEmbedContents"), p.headers(), map[string]any{"requests": requests}, &out); err != nil {
		return nil, err
	}
	vectors := make([][]float32, len(inputs))
	for i, e := range out.Embeddings {
		if i < len(vectors) {
			vectors[i] = e.Values
		}
	}
	return vectors, checkVectors(vectors)
}
