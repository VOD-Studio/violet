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

func TestThinkingIsSentTheWayEachServiceExpects(t *testing.T) {
	text := func(v any) string { raw, _ := json.Marshal(v); return string(raw) }
	for _, c := range []struct{ vendor, level, want string }{
		{"deepseek", "", `null`},
		{"deepseek", ThinkingOff, `{"thinking":{"type":"disabled"}}`},
		{"deepseek", ThinkingMax, `{"reasoning_effort":"max","thinking":{"type":"enabled"}}`},
		{"volcengine", ThinkingMax, `{"reasoning_effort":"high","thinking":{"type":"enabled"}}`},
		{"moonshot", ThinkingMedium, `{"reasoning_effort":"high"}`},
		{"dashscope", ThinkingOff, `{"enable_thinking":false}`},
		{"dashscope", ThinkingLow, `{"enable_thinking":true,"thinking_budget":4096}`},
		{"siliconflow", ThinkingMax, `{"enable_thinking":true}`},
		{"openrouter", ThinkingOff, `{"reasoning":{"effort":"none"}}`},
		{"openai", ThinkingXHigh, `{"reasoning_effort":"xhigh"}`},
		{"openai", ThinkingMax, `{"reasoning_effort":"max"}`},
		{"openrouter", ThinkingMinimal, `{"reasoning":{"effort":"minimal"}}`},
		{"", ThinkingOff, `{"reasoning_effort":"none"}`},
	} {
		if got := text(thinkingParams(c.vendor, c.level)); got != c.want {
			t.Errorf("%s %s：得到 %s，应为 %s", c.vendor, c.level, got, c.want)
		}
	}
	if got := text(anthropicThinkingParams(ThinkingLow)); got != `{"output_config":{"effort":"low"},"thinking":{"display":"summarized","type":"adaptive"}}` {
		t.Error(got)
	}
	for _, c := range []struct {
		level  string
		budget bool
		want   string
	}{
		{ThinkingOff, false, `{"thinkingBudget":0}`},
		{ThinkingLow, false, `{"includeThoughts":true,"thinkingLevel":"LOW"}`},
		{ThinkingMax, false, `{"includeThoughts":true,"thinkingLevel":"HIGH"}`},
		{ThinkingMinimal, false, `{"includeThoughts":true,"thinkingLevel":"MINIMAL"}`},
		{ThinkingMinimal, true, `{"includeThoughts":true,"thinkingBudget":1024}`},
		{ThinkingLow, true, `{"includeThoughts":true,"thinkingBudget":4096}`},
		{ThinkingMax, true, `{"includeThoughts":true,"thinkingBudget":24576}`},
	} {
		if got := text(geminiThinkingConfig(c.level, c.budget)); got != c.want {
			t.Errorf("Gemini %s：得到 %s，应为 %s", c.level, got, c.want)
		}
	}
}

// 不接受 thinkingLevel 的模型改用 Token 数，之后不再先失败一次；两种都不接受时说明第一次的原因。
func TestGeminiFallsBackToThinkingBudget(t *testing.T) {
	var sent []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			GenerationConfig struct {
				ThinkingConfig map[string]any `json:"thinkingConfig"`
			} `json:"generationConfig"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		config := body.GenerationConfig.ThinkingConfig
		raw, _ := json.Marshal(config)
		sent = append(sent, string(raw))
		if config["thinkingLevel"] != nil || strings.Contains(r.URL.Path, "never") || strings.Contains(r.URL.Path, "thoughtless") && config != nil {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = fmt.Fprintf(w, `{"error":{"message":"Thinking is not supported: %d"}}`, len(sent))
			return
		}
		_, _ = io.WriteString(w, `data: {"candidates":[{"content":{"parts":[{"text":"好"}]},"finishReason":"STOP"}]}`+"\n\n")
	}))
	defer server.Close()
	provider := &gemini{ProviderConfig{BaseURL: server.URL}}
	ask := func(model string) error {
		resp, err := provider.Generate(t.Context(), Request{Model: model, Thinking: ThinkingLow, MaxTokens: 8, Messages: []Message{{Role: RoleUser, Parts: []Part{{Text: "在吗"}}}}}, func(Delta) {})
		if err == nil && resp.Message.Parts[0].Text != "好" {
			t.Errorf("回复不对：%+v", resp)
		}
		return err
	}
	for range 2 {
		if err := ask("older"); err != nil {
			t.Fatal(err)
		}
	}
	if want := []string{`{"includeThoughts":true,"thinkingLevel":"LOW"}`, `{"includeThoughts":true,"thinkingBudget":4096}`, `{"includeThoughts":true,"thinkingBudget":4096}`}; !slices.Equal(sent, want) {
		t.Errorf("得到 %v，应为 %v", sent, want)
	}
	sent = nil
	for range 2 {
		if _, err := provider.Generate(t.Context(), Request{Model: "thoughtless", Messages: []Message{UserText("在吗")}}, func(Delta) {}); err != nil {
			t.Fatal(err)
		}
	}
	if want := []string{`{"includeThoughts":true}`, `null`, `null`}; !slices.Equal(sent, want) {
		t.Errorf("没有设置时也要取回思考，不会思考的模型只试一次：得到 %v，应为 %v", sent, want)
	}
	sent = make([]string, 3)
	if err := ask("never"); err == nil || !strings.HasSuffix(err.Error(), ": 4") {
		t.Errorf("应返回第一次的说明，得到 %v", err)
	}
}

// OpenAI 兼容接口上的 Gemini 要写在 extra_body 里才给出思考，内容包在 <thought> 里，标签可能被拆到两段。
func TestGeminiThoughtsOverOpenAI(t *testing.T) {
	var sent []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		raw, _ := json.Marshal(map[string]any{"extra_body": body["extra_body"], "effort": body["reasoning_effort"]})
		sent = append(sent, string(raw))
		if body["extra_body"] != nil && body["model"] == "gemini-3.5-flash-relay" {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, `{"error":{"message":"Unknown name extra_body"}}`)
			return
		}
		for _, v := range []string{"<tho", "ught>先想", "一想</tho", "ught>\n\n好", "的，a<b"} {
			raw, _ := json.Marshal(v)
			_, _ = fmt.Fprintf(w, `data: {"choices":[{"delta":{"content":%s}}]}`+"\n\n", raw)
		}
		_, _ = io.WriteString(w, `data: {"choices":[{"delta":{},"finish_reason":"stop"}]}`+"\n\ndata: [DONE]\n\n")
	}))
	defer server.Close()
	provider := &openAI{ProviderConfig{BaseURL: server.URL}}
	for _, model := range []string{"google/gemini-3.5-flash", "gemini-3.5-flash-relay", "gemini-3.5-flash-relay"} {
		var thinking, text strings.Builder
		resp, err := provider.Generate(t.Context(), Request{Model: model, Thinking: ThinkingMax, Messages: []Message{UserText("在吗")}}, func(d Delta) {
			thinking.WriteString(d.Thinking)
			text.WriteString(d.Text)
		})
		if err != nil {
			t.Fatal(err)
		}
		if thinking.String() != "先想一想" || text.String() != "好的，a<b" || resp.Message.Text() != "好的，a<b" || !resp.Thought {
			t.Errorf("%s：思考 %q，正文 %q，%+v", model, thinking.String(), text.String(), resp)
		}
	}
	compat, plain := `{"effort":null,"extra_body":{"google":{"thinking_config":{"include_thoughts":true,"thinking_level":"high"}}}}`, `{"effort":"max","extra_body":null}`
	if want := []string{compat, compat, plain, plain}; !slices.Equal(sent, want) {
		t.Errorf("得到 %v，应为 %v", sent, want)
	}
}

func TestThoughtSplitterKeepsPlainText(t *testing.T) {
	for in, want := range map[string][2]string{
		"好的":                   {"", "好的"},
		"<th":                  {"", "<th"},
		"<b>粗</b>":             {"", "<b>粗</b>"},
		"说说 <think> 标签":        {"", "说说 <think> 标签"},
		"<think>想</think>答":    {"想", "答"},
		"<thought>没写完</thou":   {"没写完</thou", ""},
		"\n<think>a<b</think>": {"a<b", ""},
	} {
		var s thoughtSplitter
		var got [2]string
		for _, c := range strings.Split(in, "") {
			thinking, spoken := s.push(c, false)
			got[0], got[1] = got[0]+thinking, got[1]+spoken
		}
		thinking, spoken := s.push("", true)
		if got[0], got[1] = got[0]+thinking, got[1]+spoken; got != want {
			t.Errorf("%q 得到 %q，应为 %q", in, got, want)
		}
	}
}

// 工具结果后面附带的提醒也要送到，例如次数用完时要求直接回答。
func TestNoteAfterToolResultsIsSent(t *testing.T) {
	messages := (&openAI{}).messages(Request{Messages: []Message{{Role: RoleTool, Parts: []Part{{ToolResult: &ToolResult{CallID: "t1", Content: "2"}}, {Text: "直接回答"}}}}})
	if len(messages) != 2 || messages[0]["role"] != "tool" || messages[1]["role"] != "user" || messages[1]["content"] != "直接回答" {
		t.Errorf("得到 %v", messages)
	}
}

// DeepSeek 要求带回每一轮的思考，没有调用工具的那一轮也不例外。
func TestReasoningIsReturnedWithoutToolCalls(t *testing.T) {
	var sent []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		sent = append(sent, string(raw))
		_, _ = io.WriteString(w, `data: {"choices":[{"delta":{"reasoning_content":"先想想"}}]}`+"\n\n"+`data: {"choices":[{"delta":{"content":"画好了"},"finish_reason":"stop"}]}`+"\n\ndata: [DONE]\n\n")
	}))
	defer server.Close()
	provider := &openAI{ProviderConfig{BaseURL: server.URL}}
	ask := func(messages ...Message) Message {
		resp, err := provider.Generate(t.Context(), Request{Model: "deepseek-flash", Messages: messages}, func(Delta) {})
		if err != nil {
			t.Fatal(err)
		}
		return resp.Message
	}
	ask(UserText("画只猫"), ask(UserText("画只猫")), UserText("再来一次"))
	if !strings.Contains(sent[1], `"reasoning_content":"先想想"`) {
		t.Errorf("应带回思考：%s", sent[1])
	}
}

// 没有设置思考时，会思考却不给内容的模型从第二次起要求给出摘要；不接受这种写法的服务恢复原样，不再反复尝试。
func TestAnthropicAsksForSummariesOnlyWhenTheyAreMissing(t *testing.T) {
	var sent []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Model    string          `json:"model"`
			Thinking json.RawMessage `json:"thinking"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		sent = append(sent, string(body.Thinking))
		if body.Thinking != nil && body.Model == "strict" {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, `{"error":{"message":"unknown display"}}`)
			return
		}
		delta := ""
		if body.Thinking != nil {
			delta = `data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"想好了"}}` + "\n\n"
		}
		_, _ = io.WriteString(w, `data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}`+"\n\n"+delta+
			`data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}`+"\n\n"+
			`data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"好"}}`+"\n\n"+`data: {"type":"message_stop"}`+"\n\n")
	}))
	defer server.Close()
	provider := &anthropic{ProviderConfig{BaseURL: server.URL}}
	const summary = `{"display":"summarized","type":"adaptive"}`
	for _, c := range []struct {
		model, thought string
		want           []string
	}{
		{"quiet", "想好了想好了", []string{"", summary, summary}},
		{"strict", "", []string{"", summary, "", ""}},
	} {
		sent = nil
		thought := ""
		for range 3 {
			resp, err := provider.Generate(t.Context(), Request{Model: c.model, Messages: []Message{UserText("在吗")}}, func(d Delta) { thought += d.Thinking })
			if err != nil || resp.Message.Text() != "好" || !resp.Thought {
				t.Fatalf("%s：%+v %v", c.model, resp, err)
			}
		}
		if !slices.Equal(sent, c.want) || thought != c.thought {
			t.Errorf("%s：发出 %q，思考 %q", c.model, sent, thought)
		}
	}
}
