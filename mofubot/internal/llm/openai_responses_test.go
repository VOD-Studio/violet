package llm

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

func responsesProvider(url string) *openAI {
	return &openAI{ProviderConfig{BaseURL: url, APIKey: "secret", Options: map[string]any{"api": "responses"}}}
}

func TestOnlyOpenAIUsesResponsesByDefault(t *testing.T) {
	for _, c := range []struct {
		url    string
		option any
		want   bool
	}{
		{"https://api.openai.com/v1", nil, true},
		{"https://api.openai.com/v1", "chat", false},
		{"https://api.deepseek.com/v1", nil, false},
		{"https://relay.example/v1", nil, false},
		{"https://relay.example/v1", "responses", true},
	} {
		p := &openAI{ProviderConfig{BaseURL: c.url, Options: map[string]any{"api": c.option}}}
		if p.usesResponses() != c.want {
			t.Errorf("%s（%v）应为 %v", c.url, c.option, c.want)
		}
	}
}

func TestResponsesProtocol(t *testing.T) {
	opaque := Opaque{Kind: openAIReasoningItem, Data: json.RawMessage(`{"encrypted_content":"旧","id":"rs_0","summary":[],"type":"reasoning"}`)}
	req := conversation(opaque)
	req.Thinking, req.MaxTokens = ThinkingMax, 5
	req.Messages[2].Parts = append(req.Messages[2].Parts, Part{Text: "次数已到上限"})
	// 没有引出回答的思考不能带回。
	req.Messages = append(req.Messages, Message{Role: RoleAssistant, Parts: []Part{{Opaque: &Opaque{Kind: openAIReasoningItem, Data: json.RawMessage(`{"id":"rs_alone"}`)}}}})
	url := serve(t, []string{
		`{"type":"response.created","response":{"error":null,"incomplete_details":null,"usage":null}}`,
		`{"type":"response.output_item.added","output_index":0,"item":{"type":"reasoning","id":"rs_1","summary":[]}}`,
		`{"type":"response.reasoning_summary_part.added","output_index":0,"summary_index":0}`,
		`{"type":"response.reasoning_summary_text.delta","output_index":0,"summary_index":0,"delta":"先看图"}`,
		`{"type":"response.reasoning_summary_part.added","output_index":0,"summary_index":1}`,
		`{"type":"response.reasoning_summary_text.delta","output_index":0,"summary_index":1,"delta":"再相加"}`,
		`{"type":"response.output_item.done","output_index":0,"item":{"type":"reasoning","id":"rs_1","summary":[{"type":"summary_text","text":"先看图"}],"encrypted_content":"密"}}`,
		`{"type":"response.output_text.delta","output_index":1,"delta":"你"}`, `{"type":"response.output_text.delta","output_index":1,"delta":"好"}`,
		`{"type":"response.output_item.done","output_index":1,"item":{"type":"message","id":"msg_1"}}`,
		`{"type":"response.function_call_arguments.delta","output_index":2,"delta":"{\"a\""}`,
		`{"type":"response.output_item.done","output_index":2,"item":{"type":"function_call","id":"fc_1","call_id":"c1","name":"add","arguments":"{\"a\":3}"}}`,
		`{"type":"response.completed","response":{"error":null,"incomplete_details":null,"usage":{"input_tokens":7,"output_tokens":5,"input_tokens_details":{"cached_tokens":3},"output_tokens_details":{"reasoning_tokens":2}}}}`,
	}, func(path string, header http.Header, body string) {
		if path != "/responses" || header.Get("Authorization") != "Bearer secret" {
			t.Errorf("请求地址或密钥不正确：%s %v", path, header)
		}
		for _, w := range []string{
			`"custom_option":1`, `"instructions":"你是 Mofu"`, `"store":false`, `"strict":false`, `"max_output_tokens":16`,
			`"reasoning":{"effort":"xhigh","summary":"auto"}`, `"include":["reasoning.encrypted_content"]`,
			`{"image_url":"data:image/png;base64,QUJD","type":"input_image"}`,
			string(opaque.Data) + `,{"arguments":"{\"a\":1}","call_id":"t1","name":"add","type":"function_call"},{"call_id":"t1","output":"2","type":"function_call_output"},{"content":[{"text":"次数已到上限"`,
		} {
			if !strings.Contains(body, w) {
				t.Errorf("请求缺少 %s：\n%s", w, body)
			}
		}
		if strings.Contains(body, "rs_alone") {
			t.Errorf("不应带回单独一段思考：\n%s", body)
		}
	})
	var thinking, text string
	resp, err := responsesProvider(url).Generate(t.Context(), req, func(d Delta) { thinking, text = thinking+d.Thinking, text+d.Text })
	if err != nil {
		t.Fatal(err)
	}
	if thinking != "先看图\n\n再相加" || text != "你好" || resp.Message.Text() != "你好" || !resp.Thought || resp.Truncated {
		t.Errorf("思考 %q，正文 %q，%+v", thinking, text, resp)
	}
	if resp.Usage != (Usage{Input: 7, Output: 5, Cached: 3}) {
		t.Errorf("用量不正确：%+v", resp.Usage)
	}
	parts := resp.Message.Parts
	if len(parts) != 3 || parts[0].Opaque == nil || !strings.Contains(string(parts[0].Opaque.Data), `"encrypted_content":"密"`) || parts[2].ToolCall == nil ||
		parts[2].ToolCall.ID != "c1" || string(parts[2].ToolCall.Arguments) != `{"a":3}` {
		t.Errorf("应按顺序得到思考、正文和调用：%+v", parts)
	}
}

func TestResponsesEndings(t *testing.T) {
	const text = `{"type":"response.output_text.delta","output_index":0,"delta":"半"}`
	for name, c := range map[string]struct {
		event  string
		status int
		check  func(*Response) bool
	}{
		"截断": {event: `{"type":"response.incomplete","response":{"incomplete_details":{"reason":"max_output_tokens"}}}`, check: func(r *Response) bool { return r.Truncated && !r.Refused }},
		"过滤": {event: `{"type":"response.incomplete","response":{"incomplete_details":{"reason":"content_filter"}}}`, check: func(r *Response) bool { return r.Refused && !r.Truncated }},
		"限流": {event: `{"type":"response.failed","response":{"error":{"code":"rate_limit_exceeded","message":"慢点"}}}`, status: 429},
		"失败": {event: `{"type":"error","code":"server_error","message":"坏了"}`, status: 502},
		"中断": {event: `{"type":"response.in_progress"}`},
	} {
		resp, err := responsesProvider(serve(t, []string{text, c.event}, func(string, http.Header, string) {})).Generate(t.Context(), Request{Model: "m", Messages: []Message{UserText("hi")}}, func(Delta) {})
		if c.check != nil {
			if err != nil || !c.check(resp) {
				t.Errorf("%s：%+v %v", name, resp, err)
			}
			continue
		}
		if err == nil {
			t.Errorf("%s应返回错误", name)
		}
		if api, _ := err.(*APIError); c.status > 0 && (api == nil || api.Status != c.status) {
			t.Errorf("%s应为 %d，得到 %v", name, c.status, err)
		}
	}
}

// 不接受摘要的模型和只能用旧接口的模型要照常回答，并且下一次不再先失败。
func TestResponsesFallsBack(t *testing.T) {
	const reject = `{"error":{"message":"%s"}}`
	for _, c := range []struct {
		name, model, thinking string
		refuse                func(path string, body map[string]any) int
		want                  []string
		failure               string
	}{
		{"不会思考", "plain", "", func(path string, body map[string]any) int {
			if body["reasoning"] != nil || body["include"] != nil {
				return 400
			}
			return 0
		}, []string{"/responses", "/responses", "/responses"}, ""},
		{"旧接口的附加参数", "legacy", ThinkingHigh, func(path string, _ map[string]any) int {
			if path == "/responses" {
				return 400
			}
			return 0
		}, []string{"/responses", "/responses", "/chat/completions", "/chat/completions"}, ""},
		{"密钥没有新接口的权限", "scoped", "", func(path string, _ map[string]any) int {
			if path == "/responses" {
				return 403
			}
			return 0
		}, []string{"/responses", "/chat/completions", "/chat/completions"}, ""},
		{"不想", "quiet", ThinkingOff, func(string, map[string]any) int { return 0 }, []string{"/responses", "/responses"}, ""},
		{"只支持新接口", "modern", ThinkingLow, func(path string, _ map[string]any) int {
			if path == "/responses" {
				return 400
			}
			return 404
		}, []string{"/responses", "/responses", "/chat/completions", "/responses", "/responses", "/chat/completions"}, "/responses"},
		{"服务出错不换写法", "down", "", func(string, map[string]any) int { return 500 }, []string{"/responses", "/responses"}, "/responses"},
	} {
		var sent []string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			sent = append(sent, r.URL.Path)
			if status := c.refuse(r.URL.Path, body); status > 0 {
				w.WriteHeader(status)
				_, _ = fmt.Fprintf(w, reject, r.URL.Path)
				return
			}
			if r.URL.Path == "/responses" {
				_, _ = io.WriteString(w, `data: {"type":"response.output_text.delta","delta":"好"}`+"\n\n"+`data: {"type":"response.completed","response":{}}`+"\n\n")
				return
			}
			_, _ = io.WriteString(w, `data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}`+"\n\ndata: [DONE]\n\n")
		}))
		for range 2 {
			resp, err := responsesProvider(server.URL).Generate(t.Context(), Request{Model: c.model, Thinking: c.thinking, Messages: []Message{UserText("在吗")}}, func(Delta) {})
			switch {
			case c.failure == "" && (err != nil || resp.Message.Text() != "好"):
				t.Errorf("%s：%+v %v", c.name, resp, err)
			case c.failure != "" && (err == nil || !strings.HasSuffix(err.Error(), c.failure)):
				t.Errorf("%s应返回新接口的说明，得到 %v", c.name, err)
			}
		}
		server.Close()
		if !slices.Equal(sent, c.want) {
			t.Errorf("%s：请求了 %v，应为 %v", c.name, sent, c.want)
		}
	}
}
