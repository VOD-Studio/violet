package llm

import (
	"cmp"
	"errors"
	"net/http"
	"strings"
	"sync"
)

// 思考设置。空字符串表示不传任何参数，由模型自己决定。
const (
	ThinkingOff    = "off"
	ThinkingLow    = "low"
	ThinkingMedium = "medium"
	ThinkingHigh   = "high"
	ThinkingMax    = "max"
)

// ThinkingLevels 是可以选择的思考设置，由浅到深。
var ThinkingLevels = []string{"", ThinkingOff, ThinkingLow, ThinkingMedium, ThinkingHigh, ThinkingMax}

// thinkingBudgets 用于按 Token 数限制思考的服务。最高一档不限制。
var thinkingBudgets = map[string]int{ThinkingLow: 4096, ThinkingMedium: 16384, ThinkingHigh: 32768}

// thinkingParams 把思考设置换算成 OpenAI 兼容接口的请求参数。各家的写法不同，不认识的服务使用 reasoning_effort。
// 是否接受还取决于具体模型，保存设置时会真的请求一次来确认。
func thinkingParams(vendor, level string) map[string]any {
	if level == "" {
		return nil
	}
	off := level == ThinkingOff
	pick := func(names map[string]string) string {
		if name, ok := names[level]; ok {
			return name
		}
		return level
	}
	switch vendor {
	case "deepseek", "zhipu", "volcengine":
		if off {
			return map[string]any{"thinking": map[string]any{"type": "disabled"}}
		}
		effort := level
		if vendor == "volcengine" {
			effort = pick(map[string]string{ThinkingMax: "high"})
		}
		return map[string]any{"thinking": map[string]any{"type": "enabled"}, "reasoning_effort": effort}
	case "moonshot":
		if off {
			return map[string]any{"thinking": map[string]any{"type": "disabled"}}
		}
		// 始终思考的模型只接受强度，带上 thinking 会被拒绝。
		return map[string]any{"reasoning_effort": pick(map[string]string{ThinkingMedium: "high"})}
	case "dashscope", "siliconflow":
		out := map[string]any{"enable_thinking": !off}
		if budget := thinkingBudgets[level]; budget > 0 {
			out["thinking_budget"] = budget
		}
		return out
	case "openrouter":
		return map[string]any{"reasoning": map[string]any{"effort": pick(map[string]string{ThinkingOff: "none", ThinkingMax: "xhigh"})}}
	case "openai":
		return map[string]any{"reasoning_effort": pick(map[string]string{ThinkingOff: "none", ThinkingMax: "xhigh"})}
	}
	return map[string]any{"reasoning_effort": pick(map[string]string{ThinkingOff: "none"})}
}

func anthropicThinkingParams(level string) map[string]any {
	switch level {
	case "":
		return nil
	case ThinkingOff:
		return map[string]any{"thinking": map[string]any{"type": "disabled"}}
	}
	return map[string]any{"thinking": map[string]any{"type": "adaptive", "display": "summarized"}, "output_config": map[string]any{"effort": level}}
}

// geminiBudgeted 记住只接受 thinkingBudget 的模型，键为接口地址加模型，避免每次先失败一次。
var geminiBudgeted sync.Map

// geminiThoughtless 记住不会思考的模型，它们连 includeThoughts 也不接受，键同上。
var geminiThoughtless sync.Map

// geminiThinkingConfig 换算思考设置。Gemini 3 之前的模型只接受 Token 数，budget 为 true 时使用这种写法；
// 上限取各模型都接受的 24576。没有设置时不改变模型的习惯，只要求给出想了什么。
func geminiThinkingConfig(level string, budget bool) map[string]any {
	switch {
	case level == "":
		return map[string]any{"includeThoughts": true}
	case level == ThinkingOff:
		return map[string]any{"thinkingBudget": 0}
	case budget:
		return map[string]any{"thinkingBudget": min(cmp.Or(thinkingBudgets[level], 24576), 24576), "includeThoughts": true}
	case level == ThinkingMax:
		level = ThinkingHigh
	}
	return map[string]any{"thinkingLevel": strings.ToUpper(level), "includeThoughts": true}
}

// rejectsThinking 判断服务是否因为不接受思考设置而拒绝了请求。
func rejectsThinking(err error) bool {
	var api *APIError
	return errors.As(err, &api) && api.Status == http.StatusBadRequest && strings.Contains(strings.ToLower(api.Message), "thinking")
}
