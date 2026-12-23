package files

import (
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

var admin = assistant.Scope{SiteID: "s", Identity: &protocol.Identity{Subject: "a", Admin: true}}

func open(t *testing.T) *Service {
	t.Helper()
	dir := t.TempDir()
	db, err := store.Open(t.Context(), filepath.Join(dir, "mofubot.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return &Service{DB: db, DataDir: dir}
}

func put(t *testing.T, path, content string) {
	t.Helper()
	if err := errors.Join(os.MkdirAll(filepath.Dir(path), 0o700), os.WriteFile(path, []byte(content), 0o600)); err != nil {
		t.Fatal(err)
	}
}

func use(t *testing.T, s *Service, name, args string) (string, error) {
	t.Helper()
	for _, tool := range s.Tools(t.Context(), admin) {
		if tool.Name == name {
			return tool.Run(t.Context(), json.RawMessage(args))
		}
	}
	t.Fatalf("没有工具 %s", name)
	return "", nil
}

func TestFilesStayInside(t *testing.T) {
	s := open(t)
	outside, notes := t.TempDir(), t.TempDir()
	put(t, filepath.Join(outside, "secret.txt"), "机密")
	put(t, filepath.Join(notes, "a.md"), "公开")
	put(t, filepath.Join(notes, ".env"), "KEY=机密")
	put(t, filepath.Join(notes, ".ssh", "id"), "机密")
	if err := os.Symlink(outside, filepath.Join(notes, "link")); err != nil {
		t.Fatal(err)
	}
	config, err := s.Settings(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	config.Folders = []Folder{{Name: "笔记", Path: notes}}
	if err := s.Save(t.Context(), config); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"笔记/../../secret.txt", "../secret.txt", "/etc/passwd", "笔记/.env", "笔记/.ssh/id", "笔记/link/secret.txt", "工作区/../secret-key", "", "."} {
		if f, err := s.Open(t.Context(), path); err == nil {
			_ = f.Close()
			t.Errorf("不应能打开 %q", path)
		}
	}
	list, err := s.List(t.Context(), "笔记")
	if err != nil || len(list) != 1 || list[0].Name != "a.md" {
		t.Errorf("不应列出隐藏的文件和指向外面的链接：%+v %v", list, err)
	}
	if got, err := use(t, s, "mofu_search_files", `{"query":"机密"}`); err != nil || strings.Contains(got, "KEY") || !strings.HasPrefix(got, "没有找到") {
		t.Errorf("查找也不应看到隐藏的内容：%q %v", got, err)
	}
	if err := s.Write(t.Context(), "笔记/b.md", strings.NewReader("x")); !errors.Is(err, ErrInvalid) {
		t.Errorf("只读的文件夹不能写入：%v", err)
	}

	// 数据目录里有密钥，它和它的上级都不能开放。
	for _, path := range []string{s.DataDir, filepath.Dir(s.DataDir), "/", "notes", filepath.Join(notes, "a.md"), "/不存在"} {
		config.Folders = []Folder{{Name: "x", Path: path}}
		if err := s.Save(t.Context(), config); !errors.Is(err, ErrInvalid) {
			t.Errorf("不应开放 %s：%v", path, err)
		}
	}
	if tools := s.Tools(t.Context(), assistant.Scope{SiteID: "s", Identity: &protocol.Identity{Subject: "b"}}); len(tools) != 0 {
		t.Error("默认只有管理员能用")
	}
}

func TestFileTools(t *testing.T) {
	s := open(t)
	for _, step := range []struct{ tool, args, want, fail string }{
		{"mofu_write_file", `{"path":"工作区/计划/一月.md","content":"浇水\n换盆"}`, "已保存", ""},
		{"mofu_write_file", `{"path":"工作区/计划/一月.md","content":"\n施肥","append":true}`, "已保存", ""},
		{"mofu_write_file", `{"path":"工作区/新.md","content":"第一行","append":true}`, "已保存", ""},
		{"mofu_write_file", `{"path":"工作区/计划/一月.md","content":"修剪","replace":"换盆"}`, "已保存", ""},
		{"mofu_write_file", `{"path":"工作区/计划/一月.md","content":"修剪","replace":"换盆"}`, "", "出现了 0 次"},
		{"mofu_read_file", `{"path":"工作区/计划/一月.md"}`, "浇水\n修剪\n施肥", ""},
		{"mofu_list_files", `{"path":"工作区"}`, "计划/\n新.md", ""},
		{"mofu_search_files", `{"query":"施肥"}`, "工作区/计划/一月.md 第 3 行：施肥", ""},
		{"mofu_move_file", `{"path":"工作区/新.md","to":"工作区/计划/一月.md"}`, "", "已经存在"},
		{"mofu_move_file", `{"path":"工作区/新.md","to":"工作区/旧/新.md"}`, "已移动", ""},
		{"mofu_delete_file", `{"path":"工作区/计划"}`, "", "不能访问"},
		{"mofu_delete_file", `{"path":"工作区/旧/新.md"}`, "已删除", ""},
		{"mofu_read_file", `{"path":"工作区/旧/新.md"}`, "", "没有找到"},
	} {
		got, err := use(t, s, step.tool, step.args)
		if step.fail != "" {
			if err == nil || !strings.Contains(err.Error(), step.fail) || strings.Contains(err.Error(), s.DataDir) {
				t.Errorf("%s %s：应失败并说明 %q，得到 %v", step.tool, step.args, step.fail, err)
			}
			continue
		}
		if err != nil || !strings.HasPrefix(got, step.want) {
			t.Errorf("%s %s：得到 %q %v", step.tool, step.args, got, err)
		}
	}

	// 中途断开的上传不能破坏原来的文件。
	if err := s.Write(t.Context(), "工作区/计划/一月.md", io.MultiReader(strings.NewReader("半"), broken{})); err == nil {
		t.Error("应返回读取错误")
	}
	if got, _ := use(t, s, "mofu_read_file", `{"path":"工作区/计划/一月.md"}`); !strings.HasPrefix(got, "浇水") {
		t.Errorf("原来的内容应保留：%q", got)
	}
	put(t, filepath.Join(s.DataDir, "files", "gbk.txt"), "\xc4\xe3\xba\xc3")
	if got, _ := use(t, s, "mofu_read_file", `{"path":"工作区/gbk.txt"}`); got != "你好" {
		t.Errorf("应认出较早的中文编码：%q", got)
	}
}

type broken struct{}

func (broken) Read([]byte) (int, error) { return 0, errors.New("断开") }
