package note

import (
	"regexp"
	"strings"
)

// summaryExcerptRunes 清单摘要的长度上限（按字符计）。
const summaryExcerptRunes = 80

var (
	excerptImage      = regexp.MustCompile(`!\[[^\]]*\]\([^)]*\)`)
	excerptLink       = regexp.MustCompile(`\[([^\]]*)\]\([^)]*\)`)
	excerptLinePrefix = regexp.MustCompile(`^\s*(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)`)
	excerptInline     = strings.NewReplacer("**", "", "__", "", "`", "", "~~", "")
)

// summaryExcerpt 取正文开头的纯文本摘要：跳过代码块、图片与空行，去掉常见 Markdown 标记，
// 合并空白后按字符截断，超长时以省略号结尾。
func summaryExcerpt(md string, limit int) string {
	var parts []string
	inFence := false
	for _, line := range strings.Split(md, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "```") || strings.HasPrefix(trimmed, "~~~") {
			inFence = !inFence
			continue
		}
		if inFence || trimmed == "" {
			continue
		}
		text := excerptImage.ReplaceAllString(trimmed, "")
		text = excerptLink.ReplaceAllString(text, "$1")
		text = excerptLinePrefix.ReplaceAllString(text, "")
		text = strings.TrimSpace(excerptInline.Replace(text))
		if text != "" {
			parts = append(parts, text)
		}
		if len([]rune(strings.Join(parts, " "))) > limit {
			break
		}
	}
	runes := []rune(strings.Join(strings.Fields(strings.Join(parts, " ")), " "))
	if len(runes) <= limit {
		return string(runes)
	}
	return string(runes[:limit]) + "…"
}
