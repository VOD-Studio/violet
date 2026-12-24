package assistant

import (
	"bytes"
	"encoding/json"
	"net/url"
	"slices"
	"strings"
	"unicode/utf8"
)

// address 把站内路径补成完整地址，聊天室和其他平台才能打开。
func (r *run) address(path string) string {
	if !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") {
		return path
	}
	base, err := url.Parse(r.req.Site.Hello.URL)
	if err != nil || base.Host == "" {
		return path
	}
	full := base.Scheme + "://" + base.Host + path
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.paths == nil {
		r.paths = map[string]string{}
	}
	r.paths[path] = full
	return full
}

// addresses 补全功能返回的内容里的站内地址，不是 JSON 时原样返回。
func (r *run) addresses(raw json.RawMessage) string {
	var v any
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	if d.Decode(&v) != nil || !r.complete(v) {
		return string(raw)
	}
	out, err := toJSON(v)
	if err != nil {
		return string(raw)
	}
	return out
}

func (r *run) complete(v any) (changed bool) {
	switch v := v.(type) {
	case []any:
		for _, item := range v {
			changed = r.complete(item) || changed
		}
	case map[string]any:
		for key, item := range v {
			path, ok := item.(string)
			if !ok {
				changed = r.complete(item) || changed
				continue
			}
			if key != "url" && key != "link" && key != "href" && !strings.HasSuffix(key, "_url") {
				continue
			}
			if full := r.address(path); full != path {
				v[key], changed = full, true
			}
		}
	}
	return changed
}

// linked 把回答里照抄的站内路径换成完整地址。
func (r *run) linked(text string) string {
	r.mu.Lock()
	defer r.mu.Unlock()
	paths := make([]string, 0, len(r.paths))
	for path := range r.paths {
		if len(path) > 1 {
			paths = append(paths, path)
		}
	}
	// 长的在前，免得只换掉一条路径的开头。
	slices.SortFunc(paths, func(a, b string) int { return len(b) - len(a) })
	for _, path := range paths {
		var b strings.Builder
		rest := text
		for {
			i := strings.Index(rest, path)
			if i < 0 {
				break
			}
			before, _ := utf8.DecodeLastRuneInString(text[:len(text)-len(rest)+i])
			after, _ := utf8.DecodeRuneInString(rest[i+len(path):])
			b.WriteString(rest[:i])
			if inAddress(before) || inAddress(after) {
				b.WriteString(path)
			} else {
				b.WriteString(r.paths[path])
			}
			rest = rest[i+len(path):]
		}
		text = b.String() + rest
	}
	return text
}

// inAddress 判断一个字符是否可能是网址的一部分。
func inAddress(c rune) bool {
	return c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || strings.ContainsRune("/-_%.~", c) && c != utf8.RuneError
}
