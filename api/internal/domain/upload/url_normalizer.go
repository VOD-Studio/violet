package upload

import (
	"encoding/json"
	"net/url"
	"path"
	"regexp"
	"strings"
)

// NormalizedURLs 保存文本或字段提取后的本地素材路径归一结果。
type NormalizedURLs struct {
	// ManagedPaths 已归一化到本站受 files 表管理的路径（形如 /uploads/post/2026/...，不含 query/fragment）
	ManagedPaths []string
	// UnresolvedURLs 无法严格归一的疑似本地路径（例如带外部域名的 /uploads/... URL，用于核对标记「无法判定」）
	UnresolvedURLs []UnresolvedURLCandidate
}

// UnresolvedURLCandidate 从文本中发现的疑似指向本站素材但无法精确归一的 URL。
type UnresolvedURLCandidate struct {
	// RawURL 原始 URL 文本
	RawURL string
	// SuffixPath 提取出的 /uploads/... 尾部路径或文件名，供核对时匹配疑似素材
	SuffixPath string
	// Reason 无法归一的具体原因
	Reason string
}

// bypassUploadDirs 位于 /uploads/ 下但不由 files 表管理的旁路直写目录。
var bypassUploadDirs = []string{
	"emojis/",
	"external-tweets/",
	"link-previews/",
	"tmp/",
	".replace-tmp/",
}

// 正则覆盖 Markdown 图片/链接、HTML src/href 以及裸 /uploads/... 路径。
var (
	reAttrURL      = regexp.MustCompile(`(?i)\b(?:src|href|poster)\s*=\s*["']([^"'\s<>]+)["']`)
	reMarkdownURL  = regexp.MustCompile(`\]\(\s*<?([^\s<>()]+)>?(?:\s+["'][^"']*["'])?\s*\)`)
	reAbsoluteURL  = regexp.MustCompile(`https?://[^\s"'<>()]+`)
	reLocalUploads = regexp.MustCompile(`(?:^|[\s"'(\[=:,])(/uploads/[^\s"'<>)\]]+)`)
)

// ExtractAndNormalizeURLs 从单值 URL 列表与富文本列表中提取并归一所有本站受管素材路径。
func ExtractAndNormalizeURLs(uploadPrefix string, directURLs []string, texts []string) NormalizedURLs {
	prefix := CanonicalUploadPrefix(uploadPrefix)
	localPrefixRe := reLocalUploads
	if prefix != "/uploads/" {
		localPrefixRe = regexp.MustCompile(`(?:^|[\s"'(\[=:,])(` + regexp.QuoteMeta(prefix) + `[^\s"'<>)\]]+)`)
	}
	managedSet := make(map[string]struct{})
	unresolvedSet := make(map[string]struct{})
	out := NormalizedURLs{}

	addManaged := func(p string) {
		if _, exists := managedSet[p]; exists {
			return
		}
		managedSet[p] = struct{}{}
		out.ManagedPaths = append(out.ManagedPaths, p)
	}
	addUnresolved := func(c UnresolvedURLCandidate) {
		if _, exists := unresolvedSet[c.RawURL]; exists {
			return
		}
		unresolvedSet[c.RawURL] = struct{}{}
		out.UnresolvedURLs = append(out.UnresolvedURLs, c)
	}

	classify := func(raw string) {
		raw = cleanExtractedToken(raw)
		if raw == "" {
			return
		}
		managed, unresolved := classifySingleURL(prefix, raw)
		if managed != "" {
			addManaged(managed)
			return
		}
		if unresolved != nil {
			addUnresolved(*unresolved)
		}
	}

	for _, u := range directURLs {
		classify(u)
	}
	for _, txt := range texts {
		if strings.TrimSpace(txt) == "" {
			continue
		}
		for _, m := range reAttrURL.FindAllStringSubmatch(txt, -1) {
			if len(m) > 1 {
				classify(m[1])
			}
		}
		for _, m := range reMarkdownURL.FindAllStringSubmatch(txt, -1) {
			if len(m) > 1 {
				classify(m[1])
			}
		}
		for _, m := range reAbsoluteURL.FindAllString(txt, -1) {
			classify(m)
		}
		for _, m := range localPrefixRe.FindAllStringSubmatch(txt, -1) {
			if len(m) > 1 {
				classify(m[1])
			}
		}
	}

	return out
}

// ExtractStringsFromJSON 递归抽取 JSON 负载中的全部字符串值，供配置与结构化文档扫描复用。
func ExtractStringsFromJSON(raw []byte) []string {
	if len(raw) == 0 {
		return nil
	}
	var decoded any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		return []string{string(raw)}
	}
	var result []string
	var walk func(v any)
	walk = func(v any) {
		switch x := v.(type) {
		case string:
			if strings.TrimSpace(x) != "" {
				result = append(result, x)
			}
		case []any:
			for _, elem := range x {
				walk(elem)
			}
		case map[string]any:
			for _, val := range x {
				walk(val)
			}
		}
	}
	walk(decoded)
	return result
}

// CanonicalUploadPrefix 将配置的上传前缀归一化为带前后斜杠的标准形式（缺省 /uploads/）。
func CanonicalUploadPrefix(prefix string) string {
	p := strings.TrimSpace(prefix)
	if p == "" {
		return "/uploads/"
	}
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	if !strings.HasSuffix(p, "/") {
		p += "/"
	}
	return p
}

func cleanExtractedToken(raw string) string {
	s := strings.TrimSpace(raw)
	s = strings.Trim(s, `"'<>`)
	s = strings.TrimRight(s, ".,;)")
	return s
}

func classifySingleURL(prefix, raw string) (managedPath string, unresolved *UnresolvedURLCandidate) {
	// 忽略 data: / mailto: / javascript: 等非路径协议
	lower := strings.ToLower(raw)
	if strings.HasPrefix(lower, "data:") || strings.HasPrefix(lower, "mailto:") || strings.HasPrefix(lower, "javascript:") || strings.HasPrefix(lower, "blob:") {
		return "", nil
	}

	// 情况 1：绝对 HTTP(S) URL
	if strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") {
		parsed, err := url.Parse(raw)
		if err != nil {
			return "", nil
		}
		unescapedPath, err := url.PathUnescape(parsed.Path)
		if err != nil {
			unescapedPath = parsed.Path
		}
		idx := strings.Index(unescapedPath, prefix)
		if idx < 0 {
			// 纯外链，不涉及本站素材目录
			return "", nil
		}
		sub := unescapedPath[idx:]
		rel := strings.TrimPrefix(sub, prefix)
		if isBypassUploadRel(rel) {
			return "", nil
		}
		cleaned := cleanLocalUploadPath(prefix, sub)
		if cleaned == "" {
			return "", &UnresolvedURLCandidate{
				RawURL:     raw,
				SuffixPath: sub,
				Reason:     "外链形式路径非法，无法归一到素材",
			}
		}
		return "", &UnresolvedURLCandidate{
			RawURL:     raw,
			SuffixPath: cleaned,
			Reason:     "正文或字段中出现外链形式的 URL，无法直接归一到本站素材",
		}
	}

	// 情况 2：相对或根路径，要求包含上传前缀
	parsed, err := url.Parse(raw)
	if err != nil {
		return "", nil
	}
	p := parsed.Path
	if p == "" {
		return "", nil
	}
	if unescaped, uerr := url.PathUnescape(p); uerr == nil {
		p = unescaped
	}
	if !strings.HasPrefix(p, prefix) {
		return "", nil
	}
	rel := strings.TrimPrefix(p, prefix)
	if isBypassUploadRel(rel) {
		return "", nil
	}
	cleaned := cleanLocalUploadPath(prefix, p)
	if cleaned == "" {
		return "", &UnresolvedURLCandidate{
			RawURL:     raw,
			SuffixPath: p,
			Reason:     "本地上传路径包含非法片段，无法归一到素材",
		}
	}
	return cleaned, nil
}

func isBypassUploadRel(rel string) bool {
	for _, dir := range bypassUploadDirs {
		if strings.HasPrefix(rel, dir) {
			return true
		}
	}
	return false
}

func cleanLocalUploadPath(prefix, rawPath string) string {
	if strings.Contains(rawPath, "..") || strings.Contains(rawPath, "\\") {
		return ""
	}
	cleaned := path.Clean(rawPath)
	if !strings.HasPrefix(cleaned, prefix) || cleaned == strings.TrimSuffix(prefix, "/") {
		return ""
	}
	return cleaned
}
