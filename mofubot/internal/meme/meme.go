// Package meme 是内置的梗库。在本地比对消息，只把认出来的几条交给模型，不联网。
package meme

import (
	_ "embed"
	"slices"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"
)

//go:embed library.txt
var library string

// Meme 是一个梗。
type Meme struct {
	Name    string
	Aliases []string
	Meaning string
	// Reply 说明怎么接。
	Reply string
}

type entry struct {
	Meme
	names []name
}

type name struct {
	text string
	// whole 表示整句话就是它时才算，latin 表示要按单词比对。
	whole, latin bool
}

// maxFound 是一次最多认出的个数。
const maxFound = 4

var entries = sync.OnceValue(func() (out []entry) {
	for line := range strings.Lines(library) {
		parts := strings.Split(strings.TrimSpace(line), " :: ")
		if strings.HasPrefix(line, "#") || len(parts) != 3 {
			continue
		}
		e := entry{Meme: Meme{Meaning: parts[1], Reply: parts[2]}}
		for v := range strings.SplitSeq(parts[0], "|") {
			v, whole := strings.CutPrefix(v, "=")
			latin := !strings.ContainsFunc(v, func(r rune) bool { return r >= utf8.RuneSelf })
			n := name{squash(v), whole, latin}
			if latin {
				n.text = strings.ToLower(v)
			}
			e.names = append(e.names, n)
			if e.Name == "" {
				e.Name = v
			} else {
				e.Aliases = append(e.Aliases, v)
			}
		}
		out = append(out, e)
	}
	return out
})

// squash 去掉空白和标点，“你说得对，但是”和“你说得对但是”算同一句。
func squash(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || unicode.IsPunct(r) {
			return -1
		}
		return unicode.ToLower(r)
	}, s)
}

// Find 找出一段话里用到的梗，说法越长越靠前。
func Find(text string) []Meme {
	words := strings.Fields(text)
	words = slices.DeleteFunc(words, func(s string) bool { return strings.HasPrefix(s, "@") || strings.HasPrefix(s, "<@") })
	text = strings.ToLower(strings.Join(words, " "))
	plain := squash(text)
	type hit struct {
		Meme
		size int
	}
	var hits []hit
	for _, e := range entries() {
		size := 0
		for _, n := range e.names {
			if n.in(text, plain) {
				size = max(size, utf8.RuneCountInString(n.text))
			}
		}
		if size > 0 {
			hits = append(hits, hit{e.Meme, size})
		}
	}
	slices.SortStableFunc(hits, func(a, b hit) int { return b.size - a.size })
	out := make([]Meme, min(len(hits), maxFound))
	for i := range out {
		out[i] = hits[i].Meme
	}
	return out
}

func (n name) in(text, plain string) bool {
	switch {
	case n.whole:
		return plain == squash(n.text)
	case !n.latin:
		return strings.Contains(plain, n.text)
	}
	for from := 0; ; {
		i := strings.Index(text[from:], n.text)
		if i < 0 {
			return false
		}
		start := from + i
		from = start + len(n.text)
		if (start == 0 || !wordy(text[start-1])) && (from == len(text) || !wordy(text[from])) {
			return true
		}
	}
}

func wordy(c byte) bool {
	return c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c == '_'
}

// Named 返回叫这个名字的梗。
func Named(word string) (Meme, bool) {
	word = squash(word)
	if word == "" {
		return Meme{}, false
	}
	list := entries()
	i := slices.IndexFunc(list, func(e entry) bool {
		return slices.ContainsFunc(e.names, func(n name) bool { return squash(n.text) == word })
	})
	if i < 0 {
		return Meme{}, false
	}
	return list[i].Meme, true
}

// Note 向模型说明这段话里的梗，没有时为空。
func Note(text string) string {
	found := Find(text)
	if len(found) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString("<用到的梗>\n对方在玩梗时按梗接话，用你自己的说法，不要解释；问是什么意思时再讲。只是正常说话就不用管。")
	for _, m := range found {
		b.WriteString("\n- " + m.Name + "：" + m.Meaning + "。可以这样接：" + m.Reply)
	}
	b.WriteString("\n</用到的梗>")
	return b.String()
}
