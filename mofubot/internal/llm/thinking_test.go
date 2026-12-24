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
		{"openai", ThinkingMax, `{"reasoning_effort":"xhigh"}`},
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
