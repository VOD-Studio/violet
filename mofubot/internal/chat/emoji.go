package chat

import (
	"regexp"
	"slices"
	"strings"
)

// shownEmojis 是告诉模型的表情数量，网站登记得更多时只取前面的。
const shownEmojis = 150

// emojiRules 告诉模型可以在文字里用哪些网站表情。
func emojiRules(emojis []string) string {
	if len(emojis) == 0 {
		return ""
	}
	return "\n\n这个网站的文字里可以直接写下面这些表情，会显示成图片。像群里人一样偶尔用在合适的地方，一条最多一两个，大多数时候不用。必须照原样写，不要自己编：\n" +
		strings.Join(emojis[:min(len(emojis), shownEmojis)], " ")
}

// bracketed 不匹配 Markdown 链接的文字部分。
var bracketed = regexp.MustCompile(`\[[^\[\]\s]{1,20}\](\(?)`)

// fullWidth 是写成全角括号的名字。其他站点来的消息里方括号会换成全角，模型容易跟着写。
var fullWidth = regexp.MustCompile(`[\[［【]([^\[\]［］【】\s]{1,20})[\]］】]`)

// dropUnknownEmojis 把括号写成全角的表情改回网站的写法，再去掉模型编出来的，否则会原样显示成一串文字。
// 只在网站使用 [名字] 这种写法时处理，其他写法难以与正文区分。
func dropUnknownEmojis(text string, emojis []string) string {
	if !slices.ContainsFunc(emojis, func(v string) bool { return strings.HasPrefix(v, "[") && strings.HasSuffix(v, "]") }) || strings.Contains(text, "`") {
		return text
	}
	text = fullWidth.ReplaceAllStringFunc(text, func(v string) string {
		if token := "[" + fullWidth.FindStringSubmatch(v)[1] + "]"; slices.Contains(emojis, token) {
			return token
		}
		return v
	})
	return bracketed.ReplaceAllStringFunc(text, func(v string) string {
		if strings.HasSuffix(v, "(") || v == silence || v == voiceOnly || quote.MatchString(v) || slices.Contains(emojis, v) {
			return v
		}
		return ""
	})
}
