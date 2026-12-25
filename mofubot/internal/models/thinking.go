package models

import (
	"context"
	"slices"
	"strings"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

// efforts 是价目表对思考档位的说明。有的模型直接列出全部档位，有的只标出与常见的低、中、高不同的地方。
type efforts struct {
	Reasons  bool     `json:"supports_reasoning"`
	Listed   []string `json:"reasoning_effort_levels"`
	None     *bool    `json:"supports_none_reasoning_effort"`
	Minimal  *bool    `json:"supports_minimal_reasoning_effort"`
	Low      *bool    `json:"supports_low_reasoning_effort"`
	XHigh    *bool    `json:"supports_xhigh_reasoning_effort"`
	Max      *bool    `json:"supports_max_reasoning_effort"`
	Always   bool     `json:"thinking_always_on"`
	ByLevels *bool    `json:"gemini_uses_thinking_level"`
}

// levels 返回能选的档位，由浅到深，用空格隔开，价目表没有说明时为空。
func (e efforts) levels() string {
	is := func(v *bool, otherwise bool) bool {
		if v == nil {
			return otherwise
		}
		return *v
	}
	known := map[string]bool{}
	switch {
	case len(e.Listed) > 0:
		for _, level := range e.Listed {
			known[level] = true
		}
	case e.Reasons && (e.None != nil || e.Minimal != nil || e.Low != nil || e.XHigh != nil || e.Max != nil || e.ByLevels != nil):
		known = map[string]bool{
			llm.ThinkingMinimal: is(e.Minimal, false), llm.ThinkingLow: is(e.Low, true), llm.ThinkingMedium: true, llm.ThinkingHigh: true,
			llm.ThinkingXHigh: is(e.XHigh, false), llm.ThinkingMax: is(e.Max, false),
		}
	default:
		return ""
	}
	// 没有说明能不能关掉时先列出来，保存时会确认。只按档位思考的 Gemini 除外，它们关不掉。
	known[llm.ThinkingOff] = known["none"] || is(e.None, !e.Always && !is(e.ByLevels, false))
	var out []string
	for _, level := range llm.ThinkingLevels {
		if known[level] {
			out = append(out, level)
		}
	}
	return strings.Join(out, " ")
}

// levels 返回模型能选的思考档位，不清楚时为 nil。依次看价目表里这个来源的说明、服务商的通用档位、其他服务对同一个模型的说明。
func (s *Service) levels(p Provider, model string) []string {
	table := s.prices.Load()
	if group := llm.PriceGroup(p.Kind, p.BaseURL); table != nil && group != "" {
		if own := table.Models[priceKey(group, model)].Thinking; own != "" {
			return strings.Fields(own)
		}
	}
	if common := llm.VendorThinking(p.Kind, p.BaseURL); common != nil || table == nil {
		return common
	}
	if found := table.Models[referenceKey(model)].Thinking; found != "" {
		return strings.Fields(found)
	}
	return nil
}

// within 把超出模型上限的档位降到它的最高一档。以前保存的“最高”因此仍然有效，其他设置不变。
func within(level string, levels []string) string {
	if level != llm.ThinkingXHigh && level != llm.ThinkingMax || len(levels) == 0 || slices.Contains(levels, level) {
		return level
	}
	top := levels[len(levels)-1]
	if slices.Index(llm.ThinkingLevels, top) > slices.Index(llm.ThinkingLevels, level) || top == llm.ThinkingOff {
		return level
	}
	return top
}

// fit 返回实际发给服务商的思考设置。
func (s *Service) fit(ctx context.Context, m Model) string {
	if m.Thinking != llm.ThinkingXHigh && m.Thinking != llm.ThinkingMax {
		return m.Thinking
	}
	p, err := s.provider(ctx, m.ProviderID)
	if err != nil {
		return m.Thinking
	}
	return within(m.Thinking, s.levels(*p, m.Model))
}
