package llm

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
)

// OpenAI 只在 Responses 接口里给出思考摘要，/chat/completions 只计用量。
const (
	openAIReasoningItem = "openai.reasoning_item"
	// openAIMinTokens 是这个接口接受的最小输出上限。
	openAIMinTokens = 16
)

// 调用 OpenAI 的写法，从能看到思考的开始，被拒绝时依次换后面的。
const (
	withSummary = iota
	// withoutSummary 用于不会思考的模型，以及没有通过验证、不能要摘要的组织。
	withoutSummary
	// viaChat 用于只支持旧接口的模型、只开了旧接口权限的密钥，以及按旧接口写的附加参数。
	viaChat
)

type openAIStyleKey struct{ url, apiKey, model, extra string }

type openAIStyle struct {
	style int
	until time.Time
}

// openAIStyles 记住要换写法的模型，避免每次先失败一次。组织验证或权限随时可能改变，因此隔一段时间重新试。
var openAIStyles sync.Map

const openAIStyleAge = time.Hour

// usesResponses 判断是否使用 Responses 接口。其他服务大多没有实现它，要在来源选项里写明 "api": "responses"。
func (p *openAI) usesResponses() bool {
	switch p.cfg.Options["api"] {
	case "responses":
		return true
	case "chat":
		return false
	}
	vendor, _ := vendorOf("openai", p.cfg.BaseURL)
	return vendor != nil && vendor.ID == "openai"
}

// respond 用 Responses 接口生成，不被接受时改用旧接口，原来能用的模型和参数都不受影响。
func (p *openAI) respond(ctx context.Context, req Request, emit func(Delta)) (*Response, error) {
	extra, _ := json.Marshal(req.Extra)
	key := openAIStyleKey{p.cfg.BaseURL, p.cfg.APIKey, req.Model, string(extra)}
	known := withSummary
	if v, ok := openAIStyles.Load(key); ok && time.Now().Before(v.(openAIStyle).until) {
		known = v.(openAIStyle).style
	}
	style := known
	if style == withSummary && req.Thinking == ThinkingOff {
		style = withoutSummary
	}
	var refused error
	for {
		if style == viaChat {
			resp, err := p.complete(ctx, req, emit)
			if err == nil {
				p.remember(key, known, style, req)
			} else if refused != nil && forbidden(err) {
				// 只支持新接口的模型在这里总会失败，原因要看新接口的说明。
				return nil, refused
			}
			return resp, err
		}
		resp, err := p.responses(ctx, req, emit, style == withSummary)
		switch {
		case err == nil:
			if req.Thinking != ThinkingOff {
				p.remember(key, known, style, req)
			}
			return resp, nil
		case badRequest(err):
			style++
		case forbidden(err):
			style = viaChat
		default:
			return nil, err
		}
		refused = err
	}
}

// forbidden 判断接口、模型或权限本身不可用，换参数没有意义。
func forbidden(err error) bool {
	api, ok := errors.AsType[*APIError](err)
	return ok && slices.Contains([]int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusMethodNotAllowed}, api.Status)
}

// remember 记下成功的写法。带着思考内容的请求可能因为换了密钥而被拒绝，与写法无关，不记。
func (p *openAI) remember(key openAIStyleKey, known, style int, req Request) {
	carries := slices.ContainsFunc(req.Messages, func(m Message) bool {
		return slices.ContainsFunc(m.Parts, func(p Part) bool { return p.Opaque != nil && p.Opaque.Kind == openAIReasoningItem })
	})
	if style != known && !carries {
		openAIStyles.Store(key, openAIStyle{style, time.Now().Add(openAIStyleAge)})
	}
}

// responsesInput 转换对话。思考内容后面必须跟着它引出的回答或调用，否则会被拒绝，因此单独一段思考不带回。
func responsesInput(messages []Message) []any {
	out := make([]any, 0, len(messages))
	for _, m := range messages {
		if m.Role == RoleAssistant {
			spoke := m.Text() != "" || len(m.ToolCalls()) > 0
			for _, part := range m.Parts {
				switch {
				case part.Opaque != nil && part.Opaque.Kind == openAIReasoningItem && spoke:
					out = append(out, part.Opaque.Data)
				case part.ToolCall != nil:
					c := part.ToolCall
					out = append(out, map[string]any{"type": "function_call", "call_id": c.ID, "name": c.Name, "arguments": string(c.Arguments)})
				case part.Text != "":
					out = append(out, map[string]any{"role": "assistant", "content": part.Text})
				}
			}
			continue
		}
		var content []map[string]any
		for _, part := range m.Parts {
			switch {
			case part.ToolResult != nil:
				out = append(out, map[string]any{"type": "function_call_output", "call_id": part.ToolResult.CallID, "output": part.ToolResult.Content})
			case part.Image != "":
				content = append(content, map[string]any{"type": "input_image", "image_url": part.Image})
			case part.Text != "":
				content = append(content, map[string]any{"type": "input_text", "text": part.Text})
			}
		}
		if len(content) > 0 {
			out = append(out, map[string]any{"role": "user", "content": content})
		}
	}
	return out
}

func (p *openAI) responses(ctx context.Context, req Request, emit func(Delta), summary bool) (*Response, error) {
	// 不让服务商保存对话，思考内容改为加密后由我们带回。
	body := map[string]any{"model": req.Model, "input": responsesInput(req.Messages), "stream": true, "store": false}
	if req.System != "" {
		body["instructions"] = req.System
	}
	if len(req.Tools) > 0 {
		tools := make([]map[string]any, 0, len(req.Tools))
		for _, t := range req.Tools {
			// 不写 strict 时按严格模式处理，会拒绝含可选参数的工具。
			tools = append(tools, map[string]any{"type": "function", "name": t.Name, "description": t.Description, "parameters": t.Parameters, "strict": false})
		}
		body["tools"] = tools
	}
	if req.MaxTokens > 0 {
		body["max_output_tokens"] = max(req.MaxTokens, openAIMinTokens)
	}
	reasoning := map[string]any{}
	if effort := thinkingParams("openai", req.Thinking)["reasoning_effort"]; effort != nil {
		reasoning["effort"] = effort
	}
	if summary {
		reasoning["summary"] = "auto"
		body["include"] = []string{"reasoning.encrypted_content"}
	}
	if len(reasoning) > 0 {
		body["reasoning"] = reasoning
	}

	type item struct {
		index int
		text  strings.Builder
		part  Part
	}
	var (
		items             []*item
		resp              Response
		finished, thought bool
		spoken            *item
	)
	at := func(index int) *item {
		i, ok := slices.BinarySearchFunc(items, index, func(it *item, n int) int { return cmp.Compare(it.index, n) })
		if !ok {
			items = slices.Insert(items, i, &item{index: index})
		}
		return items[i]
	}
	err := postSSE(ctx, p.cfg.BaseURL+"/responses", p.headers(), withExtra(body, req.Extra), func(data []byte) error {
		var e struct {
			Type        string `json:"type"`
			Delta       any    `json:"delta"`
			OutputIndex int    `json:"output_index"`
			Code        string `json:"code"`
			Item        struct {
				Type      string          `json:"type"`
				ID        string          `json:"id"`
				CallID    string          `json:"call_id"`
				Name      string          `json:"name"`
				Arguments string          `json:"arguments"`
				Summary   json.RawMessage `json:"summary"`
				Encrypted string          `json:"encrypted_content"`
			} `json:"item"`
			Response struct {
				Error *struct {
					Code    string `json:"code"`
					Message string `json:"message"`
				} `json:"error"`
				Incomplete struct {
					Reason string `json:"reason"`
				} `json:"incomplete_details"`
				Usage struct {
					Input        int `json:"input_tokens"`
					Output       int `json:"output_tokens"`
					InputDetails struct {
						Cached  int `json:"cached_tokens"`
						Written int `json:"cache_write_tokens"`
					} `json:"input_tokens_details"`
					OutputDetails struct {
						Reasoning int `json:"reasoning_tokens"`
					} `json:"output_tokens_details"`
				} `json:"usage"`
			} `json:"response"`
		}
		if err := json.Unmarshal(data, &e); err != nil {
			return fmt.Errorf("模型输出无法解析: %w", err)
		}
		delta, _ := e.Delta.(string)
		switch e.Type {
		case "response.reasoning_summary_part.added":
			// 摘要分成几段，段与段之间不带换行。
			if thought {
				emit(Delta{Thinking: "\n\n"})
			}
		case "response.reasoning_summary_text.delta", "response.reasoning_text.delta":
			if delta != "" {
				thought = true
				emit(Delta{Thinking: delta})
			}
		case "response.output_text.delta", "response.refusal.delta":
			if delta == "" {
				return nil
			}
			resp.Refused = resp.Refused || e.Type == "response.refusal.delta"
			it := at(e.OutputIndex)
			if spoken != nil && spoken != it {
				delta = "\n\n" + delta // 一次可能说几段话，每段是单独的一条
			}
			spoken = it
			it.text.WriteString(delta)
			emit(Delta{Text: delta})
		case "response.output_item.done":
			switch it := e.Item; it.Type {
			case "function_call":
				at(e.OutputIndex).part.ToolCall = &ToolCall{ID: it.CallID, Name: it.Name, Arguments: argumentsOf(it.Arguments)}
			case "reasoning":
				resp.Thought = true
				// 没有加密内容时服务商找不回这段思考，带回会被拒绝。
				if it.Encrypted != "" {
					if len(it.Summary) == 0 || string(it.Summary) == "null" {
						it.Summary = json.RawMessage("[]")
					}
					raw, _ := json.Marshal(map[string]any{"type": "reasoning", "id": it.ID, "summary": it.Summary, "encrypted_content": it.Encrypted})
					at(e.OutputIndex).part.Opaque = &Opaque{Kind: openAIReasoningItem, Data: raw}
				}
			}
		case "response.completed", "response.incomplete":
			finished = true
			u := e.Response.Usage
			resp.Usage = Usage{Input: u.Input, Output: u.Output, Cached: u.InputDetails.Cached, Written: u.InputDetails.Written}
			resp.Thought = resp.Thought || u.OutputDetails.Reasoning > 0
			resp.Truncated = e.Type == "response.incomplete" && e.Response.Incomplete.Reason != "content_filter"
			resp.Refused = resp.Refused || e.Response.Incomplete.Reason == "content_filter"
		case "response.failed", "error":
			code, message := e.Code, errorMessage(data)
			if failed := e.Response.Error; failed != nil {
				code, message = failed.Code, failed.Message
			}
			if code == "rate_limit_exceeded" {
				return &APIError{Status: http.StatusTooManyRequests, Message: message}
			}
			return &APIError{Status: http.StatusBadGateway, Message: message}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if !finished {
		return nil, errors.New("模型连接提前结束")
	}
	resp.Message.Role = RoleAssistant
	for _, it := range items {
		if it.text.Len() > 0 {
			it.part = Part{Text: it.text.String()}
		}
		if it.part != (Part{}) {
			resp.Message.Parts = append(resp.Message.Parts, it.part)
		}
	}
	return &resp, nil
}
