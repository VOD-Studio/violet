package connect

import (
	"io"
	"net/url"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// parse 提取网页的标题、正文与链接。导航、脚本和表单不是正文，全部跳过。
func (p *page) parse(r io.Reader, base *url.URL) error {
	doc, err := html.Parse(r)
	if err != nil {
		return err
	}
	var b strings.Builder
	var walk func(n *html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.TextNode {
			if text := strings.Join(strings.Fields(n.Data), " "); text != "" {
				if s := b.String(); s != "" && !strings.HasSuffix(s, "\n") && strings.HasPrefix(n.Data, " ") {
					b.WriteByte(' ')
				}
				b.WriteString(text)
				if strings.HasSuffix(n.Data, " ") {
					b.WriteByte(' ')
				}
			}
			return
		}
		if n.Type == html.ElementNode {
			switch n.DataAtom {
			case atom.Title:
				if n.FirstChild != nil && p.title == "" {
					p.title = strings.TrimSpace(n.FirstChild.Data)
				}
				return
			case atom.Script, atom.Style, atom.Noscript, atom.Svg, atom.Nav, atom.Footer, atom.Form, atom.Iframe, atom.Template, atom.Button:
				return
			case atom.Br:
				b.WriteByte('\n')
			case atom.A:
				for _, a := range n.Attr {
					if a.Key != "href" {
						continue
					}
					if u, err := base.Parse(a.Val); err == nil && (u.Scheme == "http" || u.Scheme == "https") && len(p.links) < 500 {
						u.Fragment = ""
						p.links = append(p.links, u.String())
						b.WriteByte('[')
						for c := n.FirstChild; c != nil; c = c.NextSibling {
							walk(c)
						}
						b.WriteString("](" + u.String() + ")")
						return
					}
				}
			}
		}
		block := n.Type == html.ElementNode && blocks[n.DataAtom]
		if block {
			b.WriteByte('\n')
			if len(n.Data) == 2 && n.Data[0] == 'h' && n.Data[1] >= '1' && n.Data[1] <= '6' {
				b.WriteString("## ")
			}
			if n.DataAtom == atom.Li {
				b.WriteString("- ")
			}
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
		if block {
			b.WriteByte('\n')
		}
	}
	walk(doc)
	var lines []string
	for line := range strings.SplitSeq(b.String(), "\n") {
		if line = strings.TrimSpace(line); line != "" && line != "-" && line != "##" {
			lines = append(lines, line)
		}
	}
	p.text = strings.Join(lines, "\n")
	return nil
}

var blocks = map[atom.Atom]bool{
	atom.P: true, atom.Div: true, atom.Section: true, atom.Article: true, atom.Li: true, atom.Tr: true, atom.Pre: true, atom.Blockquote: true, atom.Header: true,
	atom.H1: true, atom.H2: true, atom.H3: true, atom.H4: true, atom.H5: true, atom.H6: true, atom.Ul: true, atom.Ol: true, atom.Table: true, atom.Figcaption: true, atom.Dt: true, atom.Dd: true,
}
