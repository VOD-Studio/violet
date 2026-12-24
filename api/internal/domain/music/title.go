package music

import "strings"

// SplitTitle 把歌名末尾括号里的版本分出来，例如“晴天（Live）”分成“晴天”和“Live”。没有版本时 version 为空。
func SplitTitle(name string) (title, version string) {
	name = strings.TrimSpace(name)
	for _, pair := range [][2]string{{"（", "）"}, {"(", ")"}} {
		body, ok := strings.CutSuffix(name, pair[1])
		if !ok {
			continue
		}
		at := strings.LastIndex(body, pair[0])
		if at < 0 {
			continue
		}
		if head := strings.TrimSpace(body[:at]); head != "" {
			return head, strings.TrimSpace(body[at+len(pair[0]):])
		}
	}
	return name, ""
}
