package llm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// serve 返回固定的 SSE 内容，并把收到的请求交给 check。
func serve(t *testing.T, events []string, check func(path string, header http.Header, body string)) string {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		check(r.URL.Path, r.Header, string(raw))
		for _, e := range events {
			_, _ = fmt.Fprintf(w, "event: x\ndata: %s\n\n", e)
		}
	}))
	t.Cleanup(server.Close)
	return server.URL
}

// conversation 覆盖三种协议都要转换的内容：图片、带内部状态的工具调用与结果。
func conversation(opaque Opaque) Request {
	return Request{
		Model: "m", System: "你是 Mofu", Extra: map[string]any{"custom_option": 1},
		Tools: []ToolSpec{{Name: "add", Description: "相加", Parameters: json.RawMessage(`{"type":"object"}`)}},
		Messages: []Message{
			{Role: RoleUser, Parts: []Part{{Text: "看图"}, {Image: "data:image/png;base64,QUJD"}}},
			{Role: RoleAssistant, Parts: []Part{{Opaque: &opaque}, {ToolCall: &ToolCall{ID: "t1", Name: "add", Arguments: json.RawMessage(`{"a":1}`), Signature: "sig"}}}},
			{Role: RoleTool, Parts: []Part{{ToolResult: &ToolResult{CallID: "t1", Name: "add", Content: "2"}}}},
			UserText("继续"),
		},
	}
}

func TestProtocols(t *testing.T) {
	cases := []struct {
		kind, path, auth string
		opaque           Opaque
		events           []string
		want             []string
	}{
		{
			kind: "openai", path: "/chat/completions", auth: "Authorization", opaque: Opaque{Kind: openAIReasoning, Data: json.RawMessage(`"想过了"`)},
			events: []string{
				`{"choices":[{"delta":{"reasoning_content":"想"}}]}`,
				`{"choices":[{"delta":{"content":"你"}}]}`, `{"choices":[{"delta":{"content":"好"}}]}`,
				`{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"add","arguments":"{\"a\""}}]}}]}`,
				`{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":":3}"}}]}}]}`,
				`{"choices":[{"delta":{},"finish_reason":"tool_calls"}]}`,
				`{"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":5}}`, `[DONE]`,
			},
			want: []string{`"reasoning_content":"想过了"`, `"tool_call_id":"t1"`, `"image_url":{"url":"data:image/png;base64,QUJD"}`},
		},
		{
			kind: "anthropic", path: "/v1/messages", auth: "X-Api-Key", opaque: Opaque{Kind: anthropicThinking, Data: json.RawMessage(`{"signature":"s","thinking":"","type":"thinking"}`)},
			events: []string{
				`{"type":"message_start","message":{"usage":{"input_tokens":2,"cache_read_input_tokens":3,"cache_creation_input_tokens":2}}}`,
				`{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}`,
				`{"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"abc"}}`,
				`{"type":"content_block_stop","index":0}`,
				`{"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}`,
				`{"type":"ping"}`,
				`{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"你好"}}`,
				`{"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"c1","name":"add","input":{}}}`,
				`{"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\"a\":3}"}}`,
				`{"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":5}}`, `{"type":"message_stop"}`,
			},
			want: []string{`{"signature":"s","thinking":"","type":"thinking"}`, `"tool_use_id":"t1"`, `"media_type":"image/png"`, `"cache_control":{"type":"ephemeral"}`},
		},
		{
			kind: "gemini", path: "/models/m:streamGenerateContent", auth: "X-Goog-Api-Key",
			events: []string{
				`{"candidates":[{"content":{"parts":[{"text":"想","thought":true},{"text":"你"}]}}]}`,
				`{"candidates":[{"content":{"parts":[{"text":"好"},{"functionCall":{"name":"add","args":{"a":3}},"thoughtSignature":"sig2"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":7,"candidatesTokenCount":4,"thoughtsTokenCount":1}}`,
			},
			want: []string{`"thoughtSignature":"sig"`, `"functionResponse":{"name":"add"`, `"inlineData":{"data":"QUJD"`},
		},
	}
	for _, c := range cases {
		t.Run(c.kind, func(t *testing.T) {
			url := serve(t, c.events, func(path string, header http.Header, body string) {
				if path != c.path || !strings.Contains(header.Get(c.auth), "secret") {
					t.Errorf("请求地址或密钥不正确：%s %v", path, header)
				}
				for _, w := range append(c.want, `"custom_option":1`, "你是 Mofu") {
					if !strings.Contains(body, w) {
						t.Errorf("请求缺少 %s：\n%s", w, body)
					}
				}
			})
			p, err := NewProvider(c.kind, ProviderConfig{BaseURL: url + "/", APIKey: "secret"})
			if err != nil {
				t.Fatal(err)
			}
			streamed := ""
			resp, err := p.Generate(t.Context(), conversation(c.opaque), func(d Delta) { streamed += d.Text })
			if err != nil {
				t.Fatal(err)
			}
			calls := resp.Message.ToolCalls()
			if c.kind == "anthropic" && resp.Usage != (Usage{Input: 7, Output: 5, Cached: 3, Written: 2}) {
				t.Fatalf("用量不正确：%+v", resp.Usage)
			}
			if streamed != "你好" || resp.Message.Text() != "你好" || len(calls) != 1 || string(calls[0].Arguments) != `{"a":3}` {
				t.Fatalf("解析结果不正确：%q %+v", streamed, resp.Message)
			}
			if resp.Usage.Input != 7 || resp.Usage.Output != 5 {
				t.Fatalf("用量不正确：%+v", resp.Usage)
			}
		})
	}
}

func TestInterruptedStreamIsNotTreatedAsComplete(t *testing.T) {
	for kind, event := range map[string]string{
		"anthropic": `{"type":"content_block_start","index":0,"content_block":{"type":"text","text":"半"}}`,
		"gemini":    `{"candidates":[{"content":{"parts":[{"text":"半"}]}}]}`,
	} {
		p, _ := NewProvider(kind, ProviderConfig{BaseURL: serve(t, []string{event}, func(string, http.Header, string) {})})
		if _, err := p.Generate(t.Context(), Request{Model: "m", Messages: []Message{UserText("hi")}}, func(Delta) {}); err == nil {
			t.Errorf("%s 连接中断时应返回错误", kind)
		}
	}
}

func TestCustomKindNeedsNoCoreChange(t *testing.T) {
	Register(Kind{ID: "echo", Label: "回声", New: func(ProviderConfig) (Provider, error) { return echo{}, nil }})
	t.Cleanup(func() { Unregister("echo") })
	p, err := NewProvider("echo", ProviderConfig{})
	if err != nil {
		t.Fatal(err)
	}
	resp, err := p.Generate(t.Context(), Request{Messages: []Message{UserText("在")}}, nil)
	if err != nil || resp.Message.Text() != "在" {
		t.Fatalf("自定义来源没有生效：%v %v", resp, err)
	}
}

type echo struct{}

func (echo) Generate(_ context.Context, req Request, _ func(Delta)) (*Response, error) {
	return &Response{Message: Message{Role: RoleAssistant, Parts: req.Messages[len(req.Messages)-1].Parts}}, nil
}

func TestKeyTrouble(t *testing.T) {
	for _, c := range []struct {
		err  error
		want string
	}{
		{&APIError{429, "slow down"}, KeyLimited},
		{&APIError{429, "insufficient_quota"}, KeyBroke},
		{&APIError{402, ""}, KeyBroke},
		{&APIError{403, "account balance is insufficient"}, KeyBroke},
		{&APIError{401, ""}, KeyRefused},
		{&APIError{400, "API key not valid. Please pass a valid API key."}, KeyRefused},
		{&APIError{400, "Your credit balance is too low"}, KeyBroke},
		{&APIError{400, "bad request"}, ""},
		{&APIError{500, "balance"}, ""},
		{errors.New("API key"), ""},
	} {
		if got := KeyTrouble(fmt.Errorf("外层：%w", c.err)); got != c.want {
			t.Errorf("%v 应判断为 %q，得到 %q", c.err, c.want, got)
		}
	}
}
