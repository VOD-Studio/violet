package post

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestMarkdownMetadata(t *testing.T) {
	got := ParseMarkdownMetadata("笔记.md", "title: '坐标: 周一'\ntags:\n  - Go\n  - '小记 #2'\nseries: devlog\ncover: './图 一.png'\nsource_url: 'https://example.org/a?q=1#b'\nstatus: published\n")
	require.Equal(t, MarkdownMetadata{Title: "坐标: 周一", Tags: []string{"Go", "小记 #2"}, Series: "devlog", Cover: "./图 一.png", CanonicalURL: "https://example.org/a?q=1#b", Ignored: []string{"status"}}, got)
	require.Equal(t, "笔记", ParseMarkdownMetadata("目录/笔记.MD", "").Title)
	for _, input := range []string{"slug: first\nslug: second", "tags: [Go, 42]", "tags: {}", "cover: a\ncover_image: b", "title: false", "tags: [", strings.Repeat("x", MaxFrontMatterBytes+1)} {
		require.NotEmpty(t, ParseMarkdownMetadata("file.md", input).Error, input[:min(len(input), 30)])
	}
}
