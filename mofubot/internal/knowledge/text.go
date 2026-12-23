package knowledge

import (
	"strings"
	"unicode"
)

// isCJK 判断没有空格分词的文字，这些文字按相邻两字切分。
func isCJK(r rune) bool {
	return unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul)
}

// segments 把文本切成连续的中日韩文字段与其他单词。
func segments(text string, cjk func([]rune), word func(string)) {
	var run []rune
	var wasCJK bool
	flush := func() {
		if len(run) == 0 {
			return
		}
		if wasCJK {
			cjk(run)
		} else {
			word(strings.ToLower(string(run)))
		}
		run = run[:0]
	}
	for _, r := range text {
		c := isCJK(r)
		if !c && !unicode.IsLetter(r) && !unicode.IsDigit(r) {
			flush()
			continue
		}
		if c != wasCJK {
			flush()
			wasCJK = c
		}
		run = append(run, r)
	}
	flush()
}

// indexTokens 生成索引用文本。中文同时写入单字和双字，单字只用于查询单个字。
func indexTokens(text string) string {
	var b strings.Builder
	add := func(s string) { b.WriteString(s); b.WriteByte(' ') }
	segments(text, func(run []rune) {
		for i, r := range run {
			add(string(r))
			if i+1 < len(run) {
				add(string(run[i : i+2]))
			}
		}
	}, add)
	return b.String()
}

// matchQuery 生成 FTS5 查询。词之间用 OR，由 bm25 按匹配程度排序。
func matchQuery(text string) string {
	terms := Terms(text)
	for i, t := range terms {
		terms[i] = `"` + t + `"`
	}
	return strings.Join(terms, " OR ")
}

// Terms 返回查询中的检索词：中文取相邻双字，其他文字取小写单词。
func Terms(text string) []string {
	var terms []string
	seen := map[string]bool{}
	add := func(s string) {
		if !seen[s] && len(terms) < 64 {
			seen[s] = true
			terms = append(terms, s)
		}
	}
	segments(text, func(run []rune) {
		if len(run) == 1 {
			add(string(run))
		}
		for i := range len(run) - 1 {
			add(string(run[i : i+2]))
		}
	}, add)
	return terms
}

const chunkSize = 700

// split 按段落切分正文，每块约 chunkSize 字。超长段落按句子边界切开。
func split(body string) []string {
	var (
		chunks  []string
		current []rune
	)
	flush := func() {
		if s := strings.TrimSpace(string(current)); s != "" {
			chunks = append(chunks, s)
		}
		current = current[:0]
	}
	for paragraph := range strings.SplitSeq(strings.ReplaceAll(body, "\r\n", "\n"), "\n\n") {
		p := []rune(strings.TrimSpace(paragraph))
		if len(current) > 0 && len(current)+len(p) > chunkSize {
			flush()
		}
		for len(p) > chunkSize {
			cut := chunkSize
			for i := chunkSize; i > chunkSize/2; i-- {
				if strings.ContainsRune("。！？!?；;\n", p[i-1]) {
					cut = i
					break
				}
			}
			current = append(current, p[:cut]...)
			flush()
			p = p[cut:]
		}
		current = append(append(current, p...), '\n', '\n')
	}
	flush()
	return chunks
}
