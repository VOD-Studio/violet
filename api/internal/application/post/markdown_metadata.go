package post

import (
	"fmt"
	"path"
	"slices"
	"strings"

	"go.yaml.in/yaml/v3"
)

// MaxFrontMatterBytes 限制元数据块，不限制 Markdown 正文。
const MaxFrontMatterBytes = 64 << 10

// MarkdownMetadata 描述一份文件，Error 非空时不提交该篇，其余文件仍可继续。
type MarkdownMetadata struct {
	Title        string   `json:"title,omitempty"`
	Slug         string   `json:"slug,omitempty"`
	Tags         []string `json:"tags,omitempty"`
	Series       string   `json:"series,omitempty"`
	Cover        string   `json:"cover,omitempty"`
	CanonicalURL string   `json:"canonical_url,omitempty"`
	Ignored      []string `json:"ignored,omitempty"`
	Error        string   `json:"error,omitempty"`
}

// ParseMarkdownMetadata 解析去掉分隔线的 YAML。未知字段只报告，不解释发文状态或执行文件内指令。
func ParseMarkdownMetadata(filename, frontMatter string) MarkdownMetadata {
	if len(frontMatter) > MaxFrontMatterBytes {
		return MarkdownMetadata{Error: "front matter 不能超过 64 KiB"}
	}
	filename = path.Base(strings.ReplaceAll(filename, `\`, "/"))
	ext := path.Ext(filename)
	if !strings.EqualFold(ext, ".md") && !strings.EqualFold(ext, ".markdown") {
		return MarkdownMetadata{Error: "请选择 .md 或 .markdown 文件"}
	}
	var fields map[string]yaml.Node
	if err := yaml.Unmarshal([]byte(frontMatter), &fields); err != nil {
		return MarkdownMetadata{Error: fmt.Sprintf("front matter 不是有效的 YAML 字段表：%v", err)}
	}
	meta := MarkdownMetadata{Title: strings.TrimSpace(strings.TrimSuffix(filename, ext))}
	for _, field := range []struct {
		key   string
		alias string
		value *string
	}{
		{"title", "", &meta.Title}, {"slug", "", &meta.Slug}, {"series", "", &meta.Series},
		{"cover", "cover_image", &meta.Cover}, {"canonical_url", "source_url", &meta.CanonicalURL},
	} {
		key := field.key
		if field.alias != "" {
			if _, ok := fields[field.alias]; ok {
				if _, duplicate := fields[key]; duplicate {
					return MarkdownMetadata{Error: fmt.Sprintf("请只填写 %s 或 %s 其中一个字段", key, field.alias)}
				}
				key = field.alias
			}
		}
		if node, ok := fields[key]; ok {
			value, ok := metadataString(&node)
			if !ok {
				return MarkdownMetadata{Error: key + " 必须是非空文本"}
			}
			*field.value = value
			delete(fields, key)
		}
	}
	if meta.Title == "" {
		return MarkdownMetadata{Error: "请填写 title 或使用带名称的 Markdown 文件"}
	}
	if tags, ok := fields["tags"]; ok {
		if tags.Kind == yaml.AliasNode {
			tags = *tags.Alias
		}
		nodes := tags.Content
		if tags.Kind != yaml.SequenceNode {
			nodes = []*yaml.Node{&tags}
		}
		for _, node := range nodes {
			value, ok := metadataString(node)
			if !ok {
				return MarkdownMetadata{Error: "tags 必须是标签名或由非空标签名组成的列表"}
			}
			meta.Tags = append(meta.Tags, value)
		}
		delete(fields, "tags")
	}
	for key := range fields {
		meta.Ignored = append(meta.Ignored, key)
	}
	slices.Sort(meta.Ignored)
	return meta
}

func metadataString(node *yaml.Node) (string, bool) {
	if node.Kind == yaml.AliasNode {
		node = node.Alias
	}
	value := strings.TrimSpace(node.Value)
	return value, node.Kind == yaml.ScalarNode && node.ShortTag() == "!!str" && value != ""
}
