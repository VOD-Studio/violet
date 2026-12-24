package files

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"path"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/net/html/charset"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/protocol"
)

const (
	maxText    = 1 << 20
	maxHits    = 40
	maxVisited = 20_000
	searchTime = 15 * time.Second
)

// Context 实现 assistant.Extension。
func (s *Service) Context(context.Context, assistant.Scope) string { return "" }

// After 实现 assistant.Extension。
func (s *Service) After(context.Context, assistant.Scope, string) {}

// Tools 实现 assistant.Extension。修改文件的工具每次都要用户同意。
func (s *Service) Tools(ctx context.Context, scope assistant.Scope) []assistant.Tool {
	v, err := s.Settings(ctx)
	if err != nil || !v.Enabled || !v.Allows(scope) {
		return nil
	}
	folders := []string{Workspace}
	for _, f := range v.Folders {
		name := f.Name
		if !f.Write {
			name += "（只读）"
		}
		folders = append(folders, name)
	}
	return []assistant.Tool{
		{
			Name: "mofu_list_files", Title: "查看文件夹", Icon: protocol.IconFile, ReadOnly: true,
			Description: "列出服务器上可以使用的文件。path 以文件夹名称开头，例如“工作区/笔记”。可用的文件夹：" + strings.Join(folders, "、"),
			Parameters:  json.RawMessage(`{"type":"object","properties":{"path":{"type":"string","title":"位置"}},"required":["path"]}`),
			Run: run(func(ctx context.Context, in args) (string, error) {
				list, err := s.List(ctx, in.Path)
				if err != nil {
					return "", err
				}
				var b strings.Builder
				for _, e := range list {
					if e.Dir {
						fmt.Fprintf(&b, "%s/\n", e.Name)
					} else {
						fmt.Fprintf(&b, "%s（%d 字节，%s）\n", e.Name, e.Size, e.Modified.Format(time.DateTime))
					}
				}
				if len(list) == 0 {
					return "是空的", nil
				}
				return b.String(), nil
			}),
		},
		{
			Name: "mofu_read_file", Title: "读取文件", Icon: protocol.IconFile, ReadOnly: true, External: true,
			Description: "读取一个文本文件的全部内容。path 的写法与查看文件夹相同。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"path":{"type":"string","title":"文件"}},"required":["path"]}`),
			Run:         run(func(ctx context.Context, in args) (string, error) { return s.text(ctx, in.Path) }),
		},
		{
			Name: "mofu_search_files", Title: "查找文件", Icon: protocol.IconFile, ReadOnly: true, External: true, Subject: "query",
			Description: "在文件夹里按文件名和内容查找，返回位置和所在的行。path 可以缩小范围，省略时查找全部文件夹。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"query":{"type":"string","title":"查找"},"path":{"type":"string","title":"范围"}},"required":["query"]}`),
			Run:         run(s.search),
		},
		{
			Name: "mofu_write_file", Title: "写入文件", Icon: protocol.IconFile, Write: true, Confirm: true,
			Description: "保存一个文本文件，文件夹不存在时会创建。默认写入全部内容；append 为 true 时接在原来的内容后面；给出 replace 时只把文件里的这段文字换成 content，它必须与原文完全一致并且只出现一次。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"path":{"type":"string","title":"文件"},"content":{"type":"string","title":"内容"},"append":{"type":"boolean","title":"接在后面"},"replace":{"type":"string","title":"替换原文"}},"required":["path","content"]}`),
			Run:         run(s.edit),
		},
		{
			Name: "mofu_move_file", Title: "移动文件", Icon: protocol.IconFile, Write: true, Confirm: true,
			Description: "给文件或文件夹改名，或在同一个文件夹里移动。已经有同名文件时不会覆盖。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"path":{"type":"string","title":"原来的位置"},"to":{"type":"string","title":"新的位置"}},"required":["path","to"]}`),
			Run: run(func(ctx context.Context, in args) (string, error) {
				return "已移动到 " + in.To, s.Move(ctx, in.Path, in.To)
			}),
		},
		{
			Name: "mofu_delete_file", Title: "删除文件", Icon: protocol.IconFile, Write: true, Confirm: true,
			Description: "删除一个文件或空文件夹，不能恢复。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"path":{"type":"string","title":"文件"}},"required":["path"]}`),
			Run: run(func(ctx context.Context, in args) (string, error) {
				return "已删除 " + in.Path, s.Remove(ctx, in.Path, false)
			}),
		},
	}
}

type args struct {
	Path, To, Query, Content, Replace string
	Append                            bool
}

// run 解析参数，并把可以告诉模型的失败原因与服务故障区分开。
func run(do func(context.Context, args) (string, error)) func(context.Context, json.RawMessage) (string, error) {
	return func(ctx context.Context, raw json.RawMessage) (string, error) {
		var in args
		if err := json.Unmarshal(raw, &in); err != nil {
			return "", &assistant.ToolError{Status: "error", Message: "参数不正确"}
		}
		out, err := do(ctx, in)
		if errors.Is(err, ErrInvalid) {
			return "", &assistant.ToolError{Status: "error", Message: strings.TrimPrefix(err.Error(), ErrInvalid.Error()+"：")}
		}
		if err != nil {
			return "", err
		}
		return out, nil
	}
}

// text 读取文本文件。
func (s *Service) text(ctx context.Context, name string) (string, error) {
	f, err := s.Open(ctx, name)
	if err != nil {
		return "", err
	}
	defer func() { _ = f.Close() }()
	raw, err := io.ReadAll(io.LimitReader(f, maxText+1))
	if err != nil {
		return "", missing(err, name)
	}
	if len(raw) > maxText {
		return "", fmt.Errorf("%w：%s 超过 1 MB，可以用查找文件定位其中的内容", ErrInvalid, name)
	}
	text, ok := decode(raw)
	if !ok {
		return "", fmt.Errorf("%w：%s 不是文本文件", ErrInvalid, name)
	}
	return text, nil
}

// decode 把内容转成文字，兼容较早的中文编码。
func decode(raw []byte) (string, bool) {
	raw = bytes.TrimPrefix(raw, []byte("\uFEFF"))
	if bytes.IndexByte(raw, 0) >= 0 {
		return "", false
	}
	if utf8.Valid(raw) {
		return string(raw), true
	}
	r, err := charset.NewReaderLabel("gb18030", bytes.NewReader(raw))
	if err != nil {
		return "", false
	}
	out, err := io.ReadAll(r)
	return string(out), err == nil && !bytes.ContainsRune(out, utf8.RuneError)
}

func (s *Service) edit(ctx context.Context, in args) (string, error) {
	if len(in.Content) > maxText {
		return "", fmt.Errorf("%w：内容超过 1 MB", ErrInvalid)
	}
	s.writing.Lock()
	defer s.writing.Unlock()
	content := in.Content
	if in.Replace != "" {
		old, err := s.text(ctx, in.Path)
		if err != nil {
			return "", err
		}
		if n := strings.Count(old, in.Replace); n != 1 {
			return "", fmt.Errorf("%w：要替换的原文出现了 %d 次，需要正好一次", ErrInvalid, n)
		}
		content = strings.Replace(old, in.Replace, in.Content, 1)
	} else if in.Append {
		old, err := s.text(ctx, in.Path)
		if err != nil && !errors.Is(err, errMissing) {
			return "", err
		}
		content = old + in.Content
	}
	if err := s.write(ctx, in.Path, strings.NewReader(content)); err != nil {
		return "", err
	}
	return "已保存 " + in.Path, nil
}

// search 在文件夹里查找，条目太多或时间太长时返回已经找到的。
func (s *Service) search(ctx context.Context, in args) (string, error) {
	query := strings.ToLower(strings.TrimSpace(in.Query))
	if query == "" {
		return "", fmt.Errorf("%w：没有要查找的内容", ErrInvalid)
	}
	starts := []string{in.Path}
	if strings.Trim(in.Path, "/ ") == "" {
		list, err := s.List(ctx, "")
		if err != nil {
			return "", err
		}
		starts = starts[:0]
		for _, e := range list {
			starts = append(starts, e.Name)
		}
	}
	ctx, cancel := context.WithTimeout(ctx, searchTime)
	defer cancel()
	var hits []string
	visited := 0
	for _, start := range starts {
		p, err := s.open(ctx, start, false)
		if err != nil {
			if len(starts) > 1 {
				continue // 其中一个文件夹暂时打不开
			}
			return "", err
		}
		err = fs.WalkDir(p.root.FS(), p.name, func(name string, d fs.DirEntry, err error) error {
			if visited++; ctx.Err() != nil || visited > maxVisited || len(hits) >= maxHits {
				return fs.SkipAll
			}
			if err != nil {
				if name == p.name {
					return missing(err, start)
				}
				return nil // 没有权限的文件夹
			}
			if name != p.name && strings.HasPrefix(d.Name(), ".") {
				if d.IsDir() {
					return fs.SkipDir
				}
				return nil
			}
			shown := path.Join(strings.Trim(start, "/"), strings.TrimPrefix(strings.TrimPrefix(name, p.name), "/"))
			if name != p.name && strings.Contains(strings.ToLower(d.Name()), query) {
				hits = append(hits, shown)
			}
			if !d.Type().IsRegular() {
				return nil
			}
			if info, err := d.Info(); err != nil || info.Size() > maxText {
				return nil
			}
			raw, err := p.root.ReadFile(name)
			if err != nil {
				return nil
			}
			text, ok := decode(raw)
			if !ok {
				return nil
			}
			n := 0
			for line := range strings.SplitSeq(text, "\n") {
				if n++; strings.Contains(strings.ToLower(line), query) && len(hits) < maxHits {
					hits = append(hits, fmt.Sprintf("%s 第 %d 行：%s", shown, n, clip(strings.TrimSpace(line), 200)))
				}
			}
			return nil
		})
		_ = p.root.Close()
		if err != nil {
			return "", err
		}
	}
	note := ""
	if ctx.Err() != nil || visited > maxVisited || len(hits) >= maxHits {
		note = "\n没有找完全部文件，可以缩小范围再查。"
	}
	if len(hits) == 0 {
		return "没有找到" + note, nil
	}
	return strings.Join(hits, "\n") + note, nil
}

func clip(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n]) + "…"
}
