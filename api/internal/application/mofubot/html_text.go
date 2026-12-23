package mofubot

import (
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// htmlToText 把正文 HTML 转成保留段落、标题、列表与代码的纯文本。
func htmlToText(source string) string {
	doc, err := html.Parse(strings.NewReader(source))
	if err != nil {
		return ""
	}
	var b strings.Builder
	var walk func(*html.Node, bool)
	walk = func(n *html.Node, pre bool) {
		if n.Type == html.TextNode {
			if pre {
				b.WriteString(n.Data)
			} else if text := strings.Join(strings.Fields(n.Data), " "); text != "" {
				if strings.TrimLeft(n.Data, " \n\t") != n.Data && !strings.HasSuffix(b.String(), "\n") {
					b.WriteByte(' ')
				}
				b.WriteString(text)
				if strings.TrimRight(n.Data, " \n\t") != n.Data {
					b.WriteByte(' ')
				}
			}
			return
		}
		block := false
		switch n.DataAtom {
		case atom.Script, atom.Style, atom.Template:
			return
		case atom.Br:
			b.WriteByte('\n')
		case atom.H1, atom.H2, atom.H3, atom.H4, atom.H5, atom.H6:
			block = true
			b.WriteString("\n\n" + strings.Repeat("#", int(n.Data[1]-'0')) + " ")
		case atom.Li:
			if !strings.HasSuffix(b.String(), "\n") {
				b.WriteByte('\n')
			}
			b.WriteString("- ")
		case atom.Pre:
			block, pre = true, true
			b.WriteString("\n\n```\n")
			defer b.WriteString("\n```\n")
		case atom.Ul, atom.Ol:
			block = true
			b.WriteString("\n\n")
		case atom.P, atom.Div, atom.Blockquote, atom.Table, atom.Tr, atom.Figure, atom.Figcaption:
			block = true
			// 列表项内的首个段落与项目符号保持同一行。
			if !strings.HasSuffix(b.String(), "- ") {
				b.WriteByte('\n')
			}
		case atom.Td, atom.Th:
			b.WriteString(" | ")
		case atom.Img:
			for _, a := range n.Attr {
				if a.Key == "alt" && a.Val != "" {
					b.WriteString("[图片：" + a.Val + "]")
				}
			}
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c, pre)
		}
		if block && !pre {
			b.WriteByte('\n')
		}
	}
	walk(doc, false)
	text := b.String()
	for strings.Contains(text, "\n\n\n") {
		text = strings.ReplaceAll(text, "\n\n\n", "\n\n")
	}
	return strings.TrimSpace(text)
}
