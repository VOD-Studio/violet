// Package files 让 MofuBot 读写服务器上的文件，只限于自带的工作区和管理员指定的文件夹。
package files

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/store"
)

// ErrInvalid 表示设置或路径不能使用。
var ErrInvalid = errors.New("文件设置或路径无效")

// errMissing 表示文件不存在，它也是 ErrInvalid。
var errMissing = fmt.Errorf("%w", ErrInvalid)

const (
	settingKey = "files"
	// Workspace 是自带文件夹的名称。
	Workspace = "工作区"
	// workspaceDir 是工作区在数据目录里的位置。
	workspaceDir = "files"
	maxFolders   = 20
	maxEntries   = 500
)

// Folder 是管理员开放的一个文件夹。
type Folder struct {
	// Name 是路径的第一段，例如“笔记/2026/一月.md”里的“笔记”。
	Name string `json:"name"`
	// Path 是服务器上的绝对路径。
	Path string `json:"path"`
	// Write 允许修改，否则只能读。
	Write bool `json:"write"`
}

// Settings 是文件能力的设置。
type Settings struct {
	Enabled bool `json:"enabled"`
	assistant.Audience
	Folders []Folder `json:"folders"`
}

// Entry 是文件夹里的一项。
type Entry struct {
	Name     string    `json:"name"`
	Dir      bool      `json:"dir"`
	Size     int64     `json:"size"`
	Modified time.Time `json:"modified"`
}

// Service 读写开放的文件夹，并作为扩展提供工具。
type Service struct {
	DB *store.DB
	// DataDir 是服务的数据目录，里面有密钥与数据库，除工作区外不能开放。
	DataDir string

	// writing 让先读后写的修改不会互相覆盖。
	writing sync.Mutex
}

var _ assistant.Extension = (*Service)(nil)

// Settings 返回当前设置。默认只给管理员使用。
func (s *Service) Settings(ctx context.Context) (Settings, error) {
	v := Settings{Enabled: true, Audience: assistant.Audience{Access: assistant.AccessAdmins}}
	err := s.DB.Setting(ctx, settingKey, &v)
	v.Normalize()
	if v.Folders == nil {
		v.Folders = []Folder{}
	}
	return v, err
}

// Save 校验并保存设置。
func (s *Service) Save(ctx context.Context, v Settings) error {
	v.Normalize()
	if !v.Valid() {
		return fmt.Errorf("%w：使用范围不正确", ErrInvalid)
	}
	if len(v.Folders) > maxFolders {
		return fmt.Errorf("%w：最多 %d 个文件夹", ErrInvalid, maxFolders)
	}
	data, err := resolve(s.DataDir)
	if err != nil {
		return err
	}
	seen := map[string]bool{Workspace: true}
	for i := range v.Folders {
		f := &v.Folders[i]
		f.Name, f.Path = strings.TrimSpace(f.Name), strings.TrimSpace(f.Path)
		if f.Name == "" || utf8.RuneCountInString(f.Name) > 40 || strings.HasPrefix(f.Name, ".") || strings.ContainsAny(f.Name, `/\`) || seen[f.Name] {
			return fmt.Errorf("%w：文件夹名称需为 1-40 字，不能重复，也不能以点开头或含有斜杠", ErrInvalid)
		}
		seen[f.Name] = true
		if !filepath.IsAbs(f.Path) {
			return fmt.Errorf("%w：%s 需要填写绝对路径", ErrInvalid, f.Name)
		}
		at, err := resolve(f.Path)
		if err != nil {
			return fmt.Errorf("%w：找不到 %s", ErrInvalid, f.Path)
		}
		if info, err := os.Stat(at); err != nil || !info.IsDir() {
			return fmt.Errorf("%w：%s 不是文件夹", ErrInvalid, f.Path)
		}
		// 数据目录里有密钥和数据库，它的上级也不行。
		if within(data, at) || within(at, data) {
			return fmt.Errorf("%w：%s 含有 MofuBot 自己的数据，不能开放", ErrInvalid, f.Path)
		}
	}
	return s.DB.SetSetting(ctx, settingKey, v)
}

func resolve(p string) (string, error) {
	p, err := filepath.Abs(p)
	if err != nil {
		return "", err
	}
	return filepath.EvalSymlinks(p)
}

// within 判断 p 是否等于 dir 或在它里面。
func within(p, dir string) bool {
	rel, err := filepath.Rel(dir, p)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// WorkspaceDir 返回工作区的绝对路径。
func (s *Service) WorkspaceDir() string {
	dir := filepath.Join(s.DataDir, workspaceDir)
	if v, err := filepath.Abs(dir); err == nil {
		return v
	}
	return dir
}

// place 是一个已经打开的位置，用完要关闭 root。os.Root 保证链接也不能指到文件夹外面。
type place struct {
	root *os.Root
	// name 是相对于 root 的路径，文件夹本身是“.”。
	name string
}

// open 找到路径所在的文件夹。路径以文件夹名称开头，以点开头的文件一律不能访问，它们常常存放密钥。
func (s *Service) open(ctx context.Context, name string, write bool) (*place, error) {
	name = strings.Trim(path.Clean(strings.TrimSpace(name)), "/")
	for part := range strings.SplitSeq(name, "/") {
		if strings.HasPrefix(part, ".") || part == "" {
			return nil, fmt.Errorf("%w：不能使用这个路径", ErrInvalid)
		}
	}
	first, rest, _ := strings.Cut(name, "/")
	folder := Folder{Name: Workspace, Path: s.WorkspaceDir(), Write: true}
	if first == Workspace {
		if err := os.MkdirAll(folder.Path, 0o700); err != nil {
			return nil, err
		}
	} else {
		v, err := s.Settings(ctx)
		if err != nil {
			return nil, err
		}
		i := slices.IndexFunc(v.Folders, func(f Folder) bool { return f.Name == first })
		if i < 0 {
			return nil, fmt.Errorf("%w：没有名为 %s 的文件夹，路径要以文件夹名称开头", ErrInvalid, first)
		}
		folder = v.Folders[i]
	}
	if write && !folder.Write {
		return nil, fmt.Errorf("%w：%s 只能读，不能修改", ErrInvalid, first)
	}
	root, err := os.OpenRoot(folder.Path)
	if err != nil {
		return nil, fmt.Errorf("%w：打不开文件夹 %s", ErrInvalid, first)
	}
	return &place{root, cmp.Or(rest, ".")}, nil
}

// List 列出文件夹里的内容，路径为空时列出全部文件夹。
func (s *Service) List(ctx context.Context, name string) ([]Entry, error) {
	if strings.Trim(name, "/ ") == "" {
		v, err := s.Settings(ctx)
		if err != nil {
			return nil, err
		}
		out := []Entry{{Name: Workspace, Dir: true}}
		for _, f := range v.Folders {
			out = append(out, Entry{Name: f.Name, Dir: true})
		}
		return out, nil
	}
	p, err := s.open(ctx, name, false)
	if err != nil {
		return nil, err
	}
	defer func() { _ = p.root.Close() }()
	list, err := fs.ReadDir(p.root.FS(), p.name)
	if err != nil {
		return nil, missing(err, name)
	}
	out := []Entry{}
	for _, v := range list {
		if strings.HasPrefix(v.Name(), ".") {
			continue
		}
		info, err := p.root.Stat(path.Join(p.name, v.Name()))
		if err != nil {
			continue // 指向外面的链接，或刚刚被删除
		}
		out = append(out, Entry{v.Name(), info.IsDir(), info.Size(), info.ModTime()})
	}
	slices.SortStableFunc(out, func(a, b Entry) int {
		if a.Dir != b.Dir {
			return map[bool]int{true: -1, false: 1}[a.Dir]
		}
		return strings.Compare(a.Name, b.Name)
	})
	return out[:min(len(out), maxEntries)], nil
}

// Open 打开一个文件供下载。
func (s *Service) Open(ctx context.Context, name string) (*os.File, error) {
	p, err := s.open(ctx, name, false)
	if err != nil {
		return nil, err
	}
	defer func() { _ = p.root.Close() }()
	info, err := p.root.Stat(p.name)
	if err != nil {
		return nil, missing(err, name)
	}
	// 打开管道这类特殊文件会一直等待。
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("%w：%s 不是文件", ErrInvalid, name)
	}
	f, err := p.root.Open(p.name)
	return f, missing(err, name)
}

// Write 保存一个文件，已有的会被替换，中途出错时保持原样。
func (s *Service) Write(ctx context.Context, name string, body io.Reader) error {
	s.writing.Lock()
	defer s.writing.Unlock()
	return s.write(ctx, name, body)
}

func (s *Service) write(ctx context.Context, name string, body io.Reader) error {
	p, err := s.open(ctx, name, true)
	if err != nil {
		return err
	}
	defer func() { _ = p.root.Close() }()
	mode := fs.FileMode(0o600)
	info, err := p.root.Stat(p.name)
	switch {
	case err == nil && !info.Mode().IsRegular():
		return fmt.Errorf("%w：%s 不是文件", ErrInvalid, name)
	case err == nil:
		mode = info.Mode().Perm()
	case !errors.Is(err, fs.ErrNotExist):
		return denied(err, name)
	}
	if err := p.root.MkdirAll(path.Dir(p.name), 0o700); err != nil {
		return denied(err, name)
	}
	temp := path.Join(path.Dir(p.name), "."+store.NewID("mofubot"))
	f, err := p.root.OpenFile(temp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
	if err != nil {
		return denied(err, name)
	}
	_, err = io.Copy(f, body)
	if err = errors.Join(err, f.Close()); err == nil {
		err = p.root.Rename(temp, p.name)
	}
	if err != nil {
		_ = p.root.Remove(temp)
	}
	return err
}

// Move 在同一个文件夹里改名或移动，不会覆盖已有的文件。
func (s *Service) Move(ctx context.Context, from, to string) error {
	s.writing.Lock()
	defer s.writing.Unlock()
	a, err := s.open(ctx, from, true)
	if err != nil {
		return err
	}
	defer func() { _ = a.root.Close() }()
	b, err := s.open(ctx, to, true)
	if err != nil {
		return err
	}
	defer func() { _ = b.root.Close() }()
	if a.root.Name() != b.root.Name() || a.name == "." || b.name == "." {
		return fmt.Errorf("%w：只能在同一个文件夹里移动", ErrInvalid)
	}
	if _, err := a.root.Stat(a.name); err != nil {
		return missing(err, from)
	}
	if _, err := b.root.Lstat(b.name); !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("%w：%s 已经存在", ErrInvalid, to)
	}
	if err := a.root.MkdirAll(path.Dir(b.name), 0o700); err != nil {
		return denied(err, to)
	}
	return denied(a.root.Rename(a.name, b.name), to)
}

// Remove 删除文件或文件夹。all 为 false 时不删除还有内容的文件夹。
func (s *Service) Remove(ctx context.Context, name string, all bool) error {
	p, err := s.open(ctx, name, true)
	if err != nil {
		return err
	}
	defer func() { _ = p.root.Close() }()
	if p.name == "." {
		return fmt.Errorf("%w：不能删除整个文件夹", ErrInvalid)
	}
	if _, err := p.root.Lstat(p.name); err != nil {
		return missing(err, name)
	}
	if all {
		return denied(p.root.RemoveAll(p.name), name)
	}
	return denied(p.root.Remove(p.name), name)
}

func missing(err error, name string) error {
	if errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("%w：没有找到 %s", errMissing, name)
	}
	return denied(err, name)
}

// denied 说明哪个文件不能访问，不带服务器上的真实路径。
func denied(err error, name string) error {
	if v, ok := errors.AsType[*fs.PathError](err); ok {
		return fmt.Errorf("%w：%s 不能访问（%w）", ErrInvalid, name, v.Err)
	}
	if v, ok := errors.AsType[*os.LinkError](err); ok {
		return fmt.Errorf("%w：%s 不能访问（%w）", ErrInvalid, name, v.Err)
	}
	return err
}
