package plugin

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"

	"github.com/VOD-Studio/mofubot/sdk/plugin"
)

const (
	manifestFile = "plugin.json"
	maxFiles     = 5000
	maxUnpacked  = 512 << 20
)

// 插件与工具名称会拼成模型工具名，合计不能超过各家服务共同的 64 字符上限。
var (
	idPattern      = regexp.MustCompile(`^[a-z][a-z0-9-]{1,30}$`)
	toolPattern    = regexp.MustCompile(`^[a-zA-Z0-9_]{1,31}$`)
	commandPattern = regexp.MustCompile(`^[\p{L}\p{N}_-]{1,32}$`)
	configTypes    = []string{"text", "secret", "number", "boolean", "select"}
)

func readManifest(dir string) (*plugin.Manifest, error) {
	raw, err := os.ReadFile(filepath.Join(dir, manifestFile)) // #nosec G304 -- 目录由本包管理
	if err != nil {
		return nil, fmt.Errorf("%w: 缺少 %s", ErrInvalid, manifestFile)
	}
	var m plugin.Manifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil, fmt.Errorf("%w: %s 格式不正确：%w", ErrInvalid, manifestFile, err)
	}
	return &m, validateManifest(&m)
}

func validateManifest(m *plugin.Manifest) error {
	switch {
	case !idPattern.MatchString(m.ID):
		return fmt.Errorf("%w: id 必须以小写字母开头，由 2-31 个小写字母、数字或连字符组成", ErrInvalid)
	case strings.TrimSpace(m.Name) == "" || strings.TrimSpace(m.Version) == "":
		return fmt.Errorf("%w: name 和 version 不能为空", ErrInvalid)
	case m.Protocol != plugin.ProtocolVersion:
		return fmt.Errorf("%w: 插件使用协议版本 %d，当前支持 %d", ErrInvalid, m.Protocol, plugin.ProtocolVersion)
	case len(command(m)) == 0:
		return fmt.Errorf("%w: 插件不支持当前平台 %s", ErrInvalid, platform)
	}
	seen := map[string]bool{}
	for _, f := range m.Config {
		if f.Key == "" || seen[f.Key] {
			return fmt.Errorf("%w: 配置项的 key 为空或重复：%q", ErrInvalid, f.Key)
		}
		seen[f.Key] = true
		if !slices.Contains(configTypes, f.Type) {
			return fmt.Errorf("%w: 配置项 %s 的类型 %q 不支持", ErrInvalid, f.Key, f.Type)
		}
	}
	return nil
}

const platform = runtime.GOOS + "/" + runtime.GOARCH

func command(m *plugin.Manifest) []string {
	if c := m.Platforms[platform]; len(c) > 0 {
		return c
	}
	return m.Command
}

// unpack 把安装包解压到 dir。安装包可以把内容放在根目录或唯一的顶层目录中。
func unpack(archive []byte, dir string) error {
	z, err := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if err != nil {
		return fmt.Errorf("%w: 不是有效的 zip 文件", ErrInvalid)
	}
	if len(z.File) > maxFiles {
		return fmt.Errorf("%w: 文件数量超过 %d", ErrInvalid, maxFiles)
	}
	root := ""
	found := false
	for _, f := range z.File {
		if d, name := path.Split(f.Name); name == manifestFile && strings.Count(d, "/") <= 1 && (!found || d == "") {
			root, found = d, true
		}
	}
	if !found {
		return fmt.Errorf("%w: 缺少 %s", ErrInvalid, manifestFile)
	}
	// os.Root 保证写入不会越出目标目录，即使包内路径含有 .. 或借助链接。
	target, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	defer func() { _ = target.Close() }()
	left := int64(maxUnpacked)
	for _, f := range z.File {
		name, ok := strings.CutPrefix(f.Name, root)
		if !ok || name == "" || strings.HasPrefix(name, "__MACOSX/") {
			continue
		}
		if !filepath.IsLocal(name) {
			return fmt.Errorf("%w: 文件路径 %q 不安全", ErrInvalid, f.Name)
		}
		if strings.HasSuffix(name, "/") {
			if err := target.MkdirAll(strings.TrimSuffix(name, "/"), 0o755); err != nil {
				return err
			}
			continue
		}
		if !f.Mode().IsRegular() {
			return fmt.Errorf("%w: 不能包含链接或特殊文件：%s", ErrInvalid, f.Name)
		}
		if err := target.MkdirAll(path.Dir(name), 0o755); err != nil {
			return err
		}
		n, err := extract(target, f, name, left)
		if err != nil {
			return err
		}
		if left -= n; left <= 0 {
			return fmt.Errorf("%w: 解压后超过 %d MB", ErrInvalid, maxUnpacked>>20)
		}
	}
	return nil
}

func extract(target *os.Root, f *zip.File, name string, limit int64) (n int64, err error) {
	src, err := f.Open()
	if err != nil {
		return 0, fmt.Errorf("%w: 读取 %s 失败", ErrInvalid, f.Name)
	}
	defer func() { _ = src.Close() }()
	mode := os.FileMode(0o644)
	if f.Mode()&0o111 != 0 {
		mode = 0o755
	}
	dst, err := target.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
	if err != nil {
		return 0, err
	}
	defer func() { err = errors.Join(err, dst.Close()) }()
	n, err = io.Copy(dst, io.LimitReader(src, limit))
	if err != nil {
		return n, fmt.Errorf("%w: 解压 %s 失败：%w", ErrInvalid, f.Name, err)
	}
	return n, nil
}

// prepare 检查程序存在并补上执行权限，Windows 上打的压缩包不带权限信息。
func prepare(dir string, m *plugin.Manifest) error {
	program := command(m)[0]
	if !strings.HasPrefix(program, "./") {
		return nil
	}
	if !filepath.IsLocal(program) {
		return fmt.Errorf("%w: 启动命令 %q 不在插件目录中", ErrInvalid, program)
	}
	file := filepath.Join(dir, program)
	if info, err := os.Stat(file); err != nil || !info.Mode().IsRegular() {
		return fmt.Errorf("%w: 找不到启动程序 %s", ErrInvalid, program)
	}
	return os.Chmod(file, 0o755) // #nosec G302 -- 插件程序需要执行权限
}

func validateCapabilities(c *plugin.Capabilities) error {
	seen := map[string]bool{}
	unique := func(kind, name string, pattern *regexp.Regexp) error {
		if !pattern.MatchString(name) || seen[kind+name] {
			return fmt.Errorf("%s名称 %q 不合法或重复", kind, name)
		}
		seen[kind+name] = true
		return nil
	}
	for i, t := range c.Tools {
		if err := unique("工具", t.Name, toolPattern); err != nil {
			return err
		}
		if len(t.Parameters) == 0 {
			c.Tools[i].Parameters = json.RawMessage(`{"type":"object","properties":{}}`)
			continue
		}
		var schema map[string]any
		if json.Unmarshal(t.Parameters, &schema) != nil || schema["type"] != "object" {
			return fmt.Errorf("工具 %s 的参数必须是 type 为 object 的 JSON Schema", t.Name)
		}
	}
	for _, v := range c.Commands {
		if err := unique("命令", v.Name, commandPattern); err != nil {
			return err
		}
	}
	for _, m := range c.Models {
		if err := unique("模型来源", m.ID, toolPattern); err != nil {
			return err
		}
	}
	return nil
}
