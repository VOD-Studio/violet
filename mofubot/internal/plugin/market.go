package plugin

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/internal/outbound"
)

const (
	sourcesKey = "plugin_sources"
	maxSources = 20
	maxIndex   = 4 << 20
	// Bundled 是随 MofuBot 一起发布的插件的来源。
	Bundled = "bundled"
	// Uploaded 是管理员在后台上传的插件的来源。
	Uploaded = "upload"
)

// Offer 是一个可以安装的插件。
type Offer struct {
	// Source 是目录地址，或 Bundled。
	Source      string `json:"source"`
	ID          string `json:"id"`
	Name        string `json:"name"`
	Version     string `json:"version"`
	Description string `json:"description"`
	Author      string `json:"author"`
	Homepage    string `json:"homepage"`
	// Download 是安装包地址，可以相对目录地址书写。
	Download string `json:"download,omitempty"`
	// SHA256 是安装包的校验和，由目录给出，不符时不安装。
	SHA256 string `json:"sha256,omitempty"`
	// Installed 是已经安装的版本，没有安装时为空。
	Installed string `json:"installed"`
	// InstalledFrom 是已安装的那份的来源，与 Source 不同时安装会停用插件并清空配置。
	InstalledFrom string `json:"installed_from"`
}

// SourceState 是一个插件目录的读取情况。
type SourceState struct {
	URL   string `json:"url"`
	Error string `json:"error"`
}

// Market 是全部可以安装的插件。
type Market struct {
	Sources []SourceState `json:"sources"`
	Plugins []Offer       `json:"plugins"`
}

var marketClient = &http.Client{Timeout: 5 * time.Minute, Transport: outbound.Transport(nil), CheckRedirect: func(r *http.Request, via []*http.Request) error {
	if len(via) >= 5 {
		return errors.New("跳转次数过多")
	}
	return checkSource(r.URL)
}}

// checkSource 要求加密连接。目录里的校验和只有在目录本身没有被篡改时才有意义。
func checkSource(u *url.URL) error {
	if ip := net.ParseIP(u.Hostname()); u.Scheme == "https" && u.Host != "" || u.Scheme == "http" && ip != nil && ip.IsLoopback() {
		return nil
	}
	return fmt.Errorf("%w: 插件目录和安装包需要使用 https:// 地址", ErrInvalid)
}

// SaveSources 更换插件目录的地址。
func (m *Manager) SaveSources(ctx context.Context, list []string) error {
	out := []string{}
	for _, raw := range list {
		raw = strings.TrimSpace(raw)
		if raw == "" || slices.Contains(out, raw) {
			continue
		}
		u, err := url.Parse(raw)
		if err != nil {
			return fmt.Errorf("%w: 地址 %s 不正确", ErrInvalid, raw)
		}
		if err := checkSource(u); err != nil {
			return err
		}
		out = append(out, raw)
	}
	if len(out) > maxSources {
		return fmt.Errorf("%w: 最多 %d 个插件目录", ErrInvalid, maxSources)
	}
	return m.db.SetSetting(ctx, sourcesKey, out)
}

// Market 列出自带的和各个目录里的插件。某个目录读不到时不影响其他目录。
func (m *Manager) Market(ctx context.Context) (*Market, error) {
	var sources []string
	if err := m.db.Setting(ctx, sourcesKey, &sources); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	out := &Market{Sources: make([]SourceState, len(sources)), Plugins: m.bundled()}
	found := make([][]Offer, len(sources))
	var wg sync.WaitGroup
	for i, source := range sources {
		wg.Go(func() {
			out.Sources[i].URL = source
			list, err := readIndex(ctx, source)
			if err != nil {
				slog.Warn("读取插件目录失败", "source", source, "error", err)
				out.Sources[i].Error = err.Error()
			}
			found[i] = list
		})
	}
	wg.Wait()
	out.Plugins = append(out.Plugins, slices.Concat(found...)...)
	for i := range out.Plugins {
		if v, err := m.Get(out.Plugins[i].ID); err == nil {
			out.Plugins[i].Installed, out.Plugins[i].InstalledFrom = v.Manifest.Version, v.Source
		}
	}
	return out, nil
}

// InstallOffer 安装或更新 Market 列出的一个插件。
func (m *Manager) InstallOffer(ctx context.Context, source, id string) (View, error) {
	list, err := m.Market(ctx)
	if err != nil {
		return View{}, err
	}
	i := slices.IndexFunc(list.Plugins, func(o Offer) bool { return o.Source == source && o.ID == id })
	if i < 0 {
		return View{}, fmt.Errorf("%w: 这个插件已经不在目录里了", ErrInvalid)
	}
	if source == Bundled {
		return m.installBundled(ctx, id)
	}
	archive, err := download(ctx, list.Plugins[i].Download, MaxArchive)
	if err != nil {
		return View{}, fmt.Errorf("%w: 下载失败：%w", ErrInvalid, err)
	}
	if sum := sha256.Sum256(archive); !strings.EqualFold(hex.EncodeToString(sum[:]), list.Plugins[i].SHA256) {
		return View{}, fmt.Errorf("%w: 安装包与目录里的校验和不符，没有安装", ErrInvalid)
	}
	return m.install(ctx, source, id, func(dir string) error { return unpack(archive, dir) })
}

func (m *Manager) installBundled(ctx context.Context, id string) (View, error) {
	return m.install(ctx, Bundled, id, func(dir string) error { return os.CopyFS(dir, os.DirFS(filepath.Join(m.Bundle, id))) })
}

// UpgradeBundled 把装过的自带插件升级到随这个版本发布的那份，设置和数据保留。
func (m *Manager) UpgradeBundled(ctx context.Context) {
	for _, o := range m.bundled() {
		i, err := m.get(o.ID)
		// 从别处装的同名插件不能换掉。
		if err != nil || !sameOrigin(i, i.source, Bundled, o.Author) || !newer(o.Version, i.manifest.Version) {
			continue
		}
		if _, err := m.installBundled(ctx, o.ID); err != nil {
			slog.Warn("升级自带的插件失败，继续使用原来的版本", "plugin", o.ID, "error", err)
			continue
		}
		slog.Info("已升级自带的插件", "plugin", o.ID, "from", i.manifest.Version, "to", o.Version)
	}
}

// newer 按数字逐段比较版本号，不是数字的版本不算更新。
func newer(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := range max(len(x), len(y)) {
		var m, n int
		var err error
		if i < len(x) {
			if m, err = strconv.Atoi(x[i]); err != nil {
				return false
			}
		}
		if i < len(y) {
			if n, err = strconv.Atoi(y[i]); err != nil {
				return false
			}
		}
		if m != n {
			return m > n
		}
	}
	return false
}

// bundled 列出自带的插件，每个是 Bundle 下以标识命名的文件夹。
func (m *Manager) bundled() []Offer {
	out := []Offer{}
	if m.Bundle == "" {
		return out
	}
	entries, err := os.ReadDir(m.Bundle)
	if err != nil {
		slog.Warn("读取自带的插件失败", "error", err)
		return out
	}
	for _, e := range entries {
		v, err := readManifest(filepath.Join(m.Bundle, e.Name()))
		if err != nil || v.ID != e.Name() {
			slog.Warn("自带的插件无法读取", "plugin", e.Name(), "error", err)
			continue
		}
		out = append(out, Offer{Source: Bundled, ID: v.ID, Name: v.Name, Version: v.Version, Description: v.Description, Author: v.Author, Homepage: v.Homepage})
	}
	return out
}

func readIndex(ctx context.Context, source string) ([]Offer, error) {
	raw, err := download(ctx, source, maxIndex)
	if err != nil {
		return nil, err
	}
	var in struct {
		Plugins []Offer `json:"plugins"`
	}
	if err := json.NewDecoder(bytes.NewReader(raw)).Decode(&in); err != nil {
		return nil, errors.New("内容不是插件目录")
	}
	base, err := url.Parse(source)
	if err != nil {
		return nil, err
	}
	out := []Offer{}
	seen := map[string]bool{}
	for _, o := range in.Plugins {
		target, err := base.Parse(o.Download)
		if err != nil || checkSource(target) != nil || len(o.SHA256) != sha256.Size*2 || !idPattern.MatchString(o.ID) || o.Name == "" || o.Version == "" || seen[o.ID] {
			slog.Warn("插件目录里有一项不完整", "source", source, "plugin", o.ID)
			continue
		}
		if home, err := url.Parse(o.Homepage); err != nil || home.Scheme != "https" {
			o.Homepage = ""
		}
		seen[o.ID], o.Source, o.Download, o.Installed, o.InstalledFrom = true, source, target.String(), "", ""
		out = append(out, o)
	}
	return out, nil
}

func download(ctx context.Context, address string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	resp, err := outbound.Do(marketClient, req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, errors.New("HTTP " + resp.Status)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err == nil && int64(len(raw)) > limit {
		err = errors.New("文件太大")
	}
	return raw, err
}
