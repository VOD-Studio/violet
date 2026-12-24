package updates

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/protocol"
)

// Parse 读出 CHANGELOG.md 里的各个版本，最新的在前。
//
// 版本写成“## 0.1.2（2026-12-24）”，分类写成“### 新增”，每条变化以“- ”开头。
func Parse(text string) []protocol.Release {
	var out []protocol.Release
	for line := range strings.Lines(text) {
		line = strings.TrimSpace(line)
		if head, ok := strings.CutPrefix(line, "## "); ok {
			version, date, _ := strings.Cut(strings.TrimSuffix(head, "）"), "（")
			at, _ := time.Parse(time.DateOnly, date)
			out = append(out, protocol.Release{Version: strings.TrimSpace(version), PublishedAt: at})
			continue
		}
		if len(out) == 0 {
			continue
		}
		r := &out[len(out)-1]
		if title, ok := strings.CutPrefix(line, "### "); ok {
			r.Sections = append(r.Sections, protocol.ReleaseSection{Title: title})
		} else if change, ok := strings.CutPrefix(line, "- "); ok && len(r.Sections) > 0 {
			s := &r.Sections[len(r.Sections)-1]
			s.Changes = append(s.Changes, change)
		}
	}
	return out
}

// after 判断版本 a 是否比 b 新，不是数字的部分当作 0。
func after(a, b string) bool {
	return slices.Compare(numbers(a), numbers(b)) > 0
}

func numbers(version string) []int {
	var out []int
	for part := range strings.SplitSeq(strings.TrimPrefix(version, "v"), ".") {
		n, _ := strconv.Atoi(part)
		out = append(out, n)
	}
	return out
}

// describe 把一个或几个连续的版本写成一段聊天文字。几个版本里的同一类合在一起。
// each 是每类最多列出的条数，total 是全部最多列出的条数。
func describe(name string, list []protocol.Release, each, total int, link string) string {
	var b strings.Builder
	b.WriteString(name + " " + list[0].Version)
	if n := len(list); n > 1 {
		fmt.Fprintf(&b, "（和前面 %d 个版本）", n-1)
	}
	var sections []protocol.ReleaseSection
	for _, r := range list {
		for _, s := range r.Sections {
			i := slices.IndexFunc(sections, func(v protocol.ReleaseSection) bool { return v.Title == s.Title })
			if i < 0 {
				sections = append(sections, protocol.ReleaseSection{Title: s.Title})
				i = len(sections) - 1
			}
			for _, c := range s.Changes {
				if !slices.Contains(sections[i].Changes, c) {
					sections[i].Changes = append(sections[i].Changes, c)
				}
			}
		}
	}
	for i, s := range sections {
		if total == 0 {
			rest := 0
			for _, s := range sections[i:] {
				rest += len(s.Changes)
			}
			fmt.Fprintf(&b, "\n其他变化还有 %d 项", rest)
			break
		}
		n := min(len(s.Changes), each, total)
		total -= n
		b.WriteString("\n" + s.Title)
		for _, c := range s.Changes[:n] {
			b.WriteString("\n· " + clip(c, 120))
		}
		if n := len(s.Changes) - n; n > 0 {
			fmt.Fprintf(&b, "\n· 还有 %d 项", n)
		}
	}
	if link != "" {
		b.WriteString("\n详细：" + link)
	}
	return b.String()
}

func clip(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n]) + "…"
}
