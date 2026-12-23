package llm

import (
	"encoding/json"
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
	if got := text(anthropicThinkingParams(ThinkingLow)); got != `{"output_config":{"effort":"low"},"thinking":{"type":"adaptive"}}` {
		t.Error(got)
	}
	if got := text(geminiThinkingConfig(ThinkingMax)); got != `{"thinkingLevel":"high"}` {
		t.Error(got)
	}
}
