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
	ThinkingOff     = "off"
	ThinkingMinimal = "minimal"
	ThinkingLow     = "low"
	ThinkingMedium  = "medium"
	ThinkingHigh    = "high"
	ThinkingXHigh   = "xhigh"
	ThinkingMax     = "max"
)

// ThinkingLevels 是全部思考设置，由浅到深。具体的模型一般只支持其中几档。
var ThinkingLevels = []string{"", ThinkingOff, ThinkingMinimal, ThinkingLow, ThinkingMedium, ThinkingHigh, ThinkingXHigh, ThinkingMax}

// VendorThinking 返回服务商对旗下模型通用的档位，由浅到深，不清楚时为 nil。
// 换算后与别的档位相同的不列出，免得以为选了会有区别。
func VendorThinking(kind, baseURL string) []string {
	id := ""
	if vendor, _ := vendorOf(kind, baseURL); vendor != nil {
		id = vendor.ID
	}
	switch {
	case kind == "gemini" || id == "gemini":
		return []string{ThinkingOff, ThinkingLow, ThinkingMedium, ThinkingHigh}
	case id == "deepseek" || id == "moonshot":
		return []string{ThinkingOff, ThinkingLow, ThinkingHigh, ThinkingMax}
	case id == "volcengine":
		return []string{ThinkingOff, ThinkingLow, ThinkingMedium, ThinkingHigh}
	case id == "openai":
		return []string{ThinkingLow, ThinkingMedium, ThinkingHigh}
	}
	return nil
}

// thinkingBudgets 用于按 Token 数限制思考的服务。没有列出的更高档位不限制。
var thinkingBudgets = map[string]int{ThinkingMinimal: 1024, ThinkingLow: 4096, ThinkingMedium: 16384, ThinkingHigh: 32768}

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
			effort = pick(map[string]string{ThinkingXHigh: "high", ThinkingMax: "high"})
		}
		return map[string]any{"thinking": map[string]any{"type": "enabled"}, "reasoning_effort": effort}
	case "moonshot":
		if off {
			return map[string]any{"thinking": map[string]any{"type": "disabled"}}
		}
		// 始终思考的模型只接受强度，带上 thinking 会被拒绝。
		return map[string]any{"reasoning_effort": pick(map[string]string{ThinkingMinimal: "low", ThinkingMedium: "high", ThinkingXHigh: "max"})}
	case "dashscope", "siliconflow":
		out := map[string]any{"enable_thinking": !off}
		if budget := thinkingBudgets[level]; budget > 0 {
			out["thinking_budget"] = budget
		}
		return out
	case "openrouter":
		return map[string]any{"reasoning": map[string]any{"effort": pick(map[string]string{ThinkingOff: "none", ThinkingMax: "xhigh"})}}
	}
	return map[string]any{"reasoning_effort": pick(map[string]string{ThinkingOff: "none"})}
}

func anthropicThinkingParams(level string) map[string]any {
	switch level {
	case "":
		return nil
	case ThinkingOff:
		return map[string]any{"thinking": map[string]any{"type": "disabled"}}
	case ThinkingMinimal:
		level = ThinkingLow
	}
	return map[string]any{"thinking": map[string]any{"type": "adaptive", "display": "summarized"}, "output_config": map[string]any{"effort": level}}
}

// anthropicSilent 记住没有设置也会思考、但默认不给内容的模型，键为接口地址加模型，值为 false 表示它不接受要求给出摘要。
var anthropicSilent sync.Map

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
	case level == ThinkingXHigh || level == ThinkingMax:
		level = ThinkingHigh
	}
	return map[string]any{"thinkingLevel": strings.ToUpper(level), "includeThoughts": true}
}

// geminiPlain 记住不接受 extra_body 的 OpenAI 兼容服务，键为接口地址加模型。
var geminiPlain sync.Map

// geminiCompatParams 用 OpenAI 兼容接口调用 Gemini 时的思考设置，不适用时返回 nil。
// 只有写在 extra_body 里才会给出想了什么，并且不能与 reasoning_effort 同时使用。
func geminiCompatParams(vendor, model, level string) map[string]any {
	model = strings.ToLower(model[strings.LastIndex(model, "/")+1:])
	if vendor != "" && vendor != "gemini" || !strings.HasPrefix(model, "gemini-") || level == ThinkingOff {
		return nil
	}
	config := map[string]any{"include_thoughts": true}
	switch {
	case level == "":
	case strings.HasPrefix(model, "gemini-2"):
		config["thinking_budget"] = min(cmp.Or(thinkingBudgets[level], 24576), 24576)
	case level == ThinkingXHigh || level == ThinkingMax:
		config["thinking_level"] = ThinkingHigh
	default:
		config["thinking_level"] = level
	}
	return map[string]any{"extra_body": map[string]any{"google": map[string]any{"thinking_config": config}}}
}

// thoughtSplitter 从正文里分出写在开头标签中的思考。Gemini 的兼容接口用 <thought>，一些自建服务用 <think>。
type thoughtSplitter struct {
	// held 是还不能确定属于哪一边的内容，end 是正在等待的结束标签，spoken 表示正文已经开始。
	held, end string
	spoken    bool
}

// push 处理新到的一段，last 表示不会再有内容。
func (s *thoughtSplitter) push(text string, last bool) (thinking, spoken string) {
	s.held += text
	for {
		switch {
		case s.spoken:
			spoken, s.held = spoken+s.held, ""
			return thinking, spoken
		case s.end != "":
			if before, after, ok := strings.Cut(s.held, s.end); ok {
				thinking, s.held, s.end = thinking+before, strings.TrimLeft(after, "\r\n"), ""
				continue
			}
			keep := 0
			for n := min(len(s.held), len(s.end)-1); n > 0 && !last; n-- {
				if strings.HasSuffix(s.held, s.end[:n]) {
					keep = n
					break
				}
			}
			thinking, s.held = thinking+s.held[:len(s.held)-keep], s.held[len(s.held)-keep:]
			return thinking, spoken
		}
		start, waiting := strings.TrimLeft(s.held, " \r\n"), false
		for _, name := range []string{"thought", "think"} {
			if after, ok := strings.CutPrefix(start, "<"+name+">"); ok {
				s.held, s.end = after, "</"+name+">"
				break
			}
			waiting = waiting || strings.HasPrefix("<"+name+">", start)
		}
		if s.end != "" {
			continue
		}
		if waiting && !last {
			return thinking, spoken
		}
		s.spoken = true
	}
}

// rejectsThinking 判断服务是否因为不接受思考设置而拒绝了请求。
func rejectsThinking(err error) bool {
	var api *APIError
	return errors.As(err, &api) && api.Status == http.StatusBadRequest && strings.Contains(strings.ToLower(api.Message), "thinking")
}
