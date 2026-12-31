package tweet

import (
	"regexp"
	"strings"

	"violet-api/internal/domain/linkpreview"
)

// Twitter/X 权重计字规则常量（对齐 twitter-text v3 与 X 长推文规则）。
const (
	// StandardWeightedLength 标准短推文权重上限（280 英文 / 140 汉字）；时间线超出此值折叠。
	StandardWeightedLength = 280
	// MaxWeightedLength 长推文最大权重上限（对齐 X 25,000 字符上限）。
	MaxWeightedLength = 25000
	// MaxRawRunes 原始正文字符硬上限，防止通过大量零宽字符或长链接占位绕过存储约束。
	MaxRawRunes = 50000
	// URLWeightedLength 每条识别到的链接固定权重（对齐 Twitter t.co 23 字符）。
	URLWeightedLength = 23
	// EmojiWeightedLength 每个标准 Emoji 或本站自定义表情占位符的权重。
	EmojiWeightedLength = 2
)

// customEmojiToken 匹配本站自定义表情占位符 [name:uuid]，避免 UUID 虚占 40+ 字。
var customEmojiToken = regexp.MustCompile(`\[[^\[\]\r\n:]{1,64}:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\]`)

// WeightedLength 按 Twitter/X 权重规则计算推文正文长度（先 trim 首尾空白）。
//
// 规则：
//   - 识别出的 URL（与链接卡片同一套 tokenizer）每条固定计 23
//   - 本站自定义表情 [name:uuid] 固定计 2
//   - 拉丁/基础 ASCII 区间计 1，中日韩/全角/Emoji 等其余字符计 2
//   - 变体选择符、肤色修饰符、ZWJ 复合 Emoji 与国旗双码点按单个 Emoji 计 2
func WeightedLength(content string) int {
	trimmed := strings.TrimSpace(content)
	if trimmed == "" {
		return 0
	}

	links := linkpreview.TokenizeLinks(trimmed)
	total := 0
	cursor := 0
	for _, link := range links {
		if link.Start > cursor {
			total += weightedChunk(trimmed[cursor:link.Start])
		}
		total += URLWeightedLength
		cursor = link.End
	}
	if cursor < len(trimmed) {
		total += weightedChunk(trimmed[cursor:])
	}
	return total
}

func weightedChunk(chunk string) int {
	if chunk == "" {
		return 0
	}
	total := 0
	cursor := 0
	for _, loc := range customEmojiToken.FindAllStringIndex(chunk, -1) {
		if loc[0] > cursor {
			total += weightedPlainText(chunk[cursor:loc[0]])
		}
		total += EmojiWeightedLength
		cursor = loc[1]
	}
	if cursor < len(chunk) {
		total += weightedPlainText(chunk[cursor:])
	}
	return total
}

func weightedPlainText(text string) int {
	runes := []rune(text)
	total := 0
	prevEmoji := false
	for i := 0; i < len(runes); i++ {
		r := runes[i]
		// 变体选择符、肤色修饰、键帽组合、标签序列与前一个 Emoji 合并，不重复计重。
		if isEmojiModifier(r) {
			continue
		}
		// 仅当 ZWJ 连接两个 Emoji 组成复合序列时合并，防止普通文本插入 U+200D 绕过权重上限。
		if r == 0x200D && prevEmoji && i+1 < len(runes) && isEmojiComponent(runes[i+1]) {
			i++
			continue
		}
		// 国旗由两个区域指示符组成，合并为单个 Emoji（计 2）。
		if isRegionalIndicator(r) && i+1 < len(runes) && isRegionalIndicator(runes[i+1]) {
			total += EmojiWeightedLength
			prevEmoji = true
			i++
			continue
		}
		total += runeWeight(r)
		prevEmoji = isEmojiComponent(r)
	}
	return total
}

// runeWeight 遵循 twitter-text v3 权重范围。
func runeWeight(r rune) int {
	switch {
	case r >= 0x0000 && r <= 0x10FF:
		return 1
	case r >= 0x2000 && r <= 0x200D:
		return 1
	case r >= 0x2010 && r <= 0x201F:
		return 1
	case r >= 0x2032 && r <= 0x2037:
		return 1
	default:
		return 2
	}
}

func isEmojiModifier(r rune) bool {
	return r == 0xFE0E || r == 0xFE0F || r == 0x20E3 ||
		(r >= 0x1F3FB && r <= 0x1F3FF) ||
		(r >= 0xE0020 && r <= 0xE007F)
}

func isRegionalIndicator(r rune) bool {
	return r >= 0x1F1E6 && r <= 0x1F1FF
}

// isEmojiComponent 判断码点是否属于 Emoji / 象形符号区间（排除拉丁字母、数字与汉字）。
func isEmojiComponent(r rune) bool {
	switch {
	case r >= 0x1F000 && r <= 0x1FAFF:
		return true
	case r >= 0x2600 && r <= 0x27BF:
		return true
	case r >= 0x2300 && r <= 0x23FF:
		return true
	case r >= 0x2B00 && r <= 0x2BFF:
		return true
	case r >= 0x2194 && r <= 0x21AA:
		return true
	case r >= 0x25AA && r <= 0x25FE:
		return true
	case r == 0x203C || r == 0x2049 || r == 0x2122 || r == 0x2139 ||
		r == 0x2934 || r == 0x2935 || r == 0x3030 || r == 0x303D ||
		r == 0x3297 || r == 0x3299:
		return true
	default:
		return false
	}
}
