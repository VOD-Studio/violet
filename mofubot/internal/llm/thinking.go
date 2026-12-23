package llm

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
	return map[string]any{"thinking": map[string]any{"type": "adaptive"}, "output_config": map[string]any{"effort": level}}
}

func geminiThinkingConfig(level string) map[string]any {
	switch level {
	case "":
		return nil
	case ThinkingOff:
		return map[string]any{"thinkingBudget": 0}
	case ThinkingMax:
		level = ThinkingHigh
	}
	return map[string]any{"thinkingLevel": level}
}
