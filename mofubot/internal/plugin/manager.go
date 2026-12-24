// Package plugin 安装并运行插件，把它们的能力接入对话。
//
// 插件是独立进程，崩溃不会影响 MofuBot。但它与 MofuBot 使用同一个系统用户运行，
// 不是安全沙箱：安装插件等于信任它的作者，因此只有后台管理员可以安装。
package plugin

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/knowledge"
	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/logs"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/rpc"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/sdk/plugin"
)

// MaxArchive 是安装包的大小上限。
const MaxArchive = 128 << 20

// ErrInvalid 表示插件包或设置不合法。
var ErrInvalid = errors.New("插件无效")

// 插件状态。
const (
	StateStopped  = "stopped"
	StateStarting = "starting"
	StateRunning  = "running"
	StateFailed   = "failed"
)

// maxFailures 是连续启动失败的次数上限，之后需要在后台手动重启。
const maxFailures = 5

// Settings 是插件在后台的设置。
type Settings struct {
	Enabled bool `json:"enabled"`
	assistant.Audience
	// Config 是配置项的值。secret 读取时不返回；写入空字符串表示不修改，"-" 表示清除。
	Config map[string]any `json:"config"`
}

// View 是后台看到的插件。
type View struct {
	Manifest plugin.Manifest `json:"manifest"`
	// Source 是安装来源：Bundled、Uploaded 或目录地址，空表示不知道。
	Source       string              `json:"source"`
	Settings     Settings            `json:"settings"`
	State        string              `json:"state"`
	Error        string              `json:"error,omitempty"`
	Secrets      []string            `json:"secrets"`
	Capabilities plugin.Capabilities `json:"capabilities"`
}

type instance struct {
	manifest *plugin.Manifest
	source   string
	settings Settings
	logs     *logs.Buffer

	state   string
	err     string
	process *process
	// cancel 停止守护循环，stopped 在循环完全退出后关闭。
	cancel  context.CancelFunc
	stopped chan struct{}
}

// Manager 管理全部插件。
type Manager struct {
	Models    *models.Service
	Knowledge *knowledge.Index
	Version   string
	// Bundle 是自带插件所在的文件夹，可以为空。
	Bundle string
	// Render 把 HTML 渲染成 JPEG。
	Render func(ctx context.Context, html string, width int) ([]byte, error)

	db   *store.DB
	box  *secret.Box
	dir  string
	data string

	// change 让安装、设置与停止依次执行；mu 只保护内存状态。
	change  sync.Mutex
	mu      sync.Mutex
	items   map[string]*instance
	streams map[string]func(llm.Delta)
	next    int
}

// NewManager 创建插件管理器，插件程序与数据都放在 dataDir 下。
func NewManager(db *store.DB, box *secret.Box, dataDir string, m *models.Service, k *knowledge.Index) (*Manager, error) {
	base, err := filepath.Abs(dataDir)
	if err != nil {
		return nil, err
	}
	return &Manager{Models: m, Knowledge: k, db: db, box: box, dir: filepath.Join(base, "plugins"), data: filepath.Join(base, "plugin-data"),
		items: map[string]*instance{}, streams: map[string]func(llm.Delta){}}, nil
}

// Open 读取已安装的插件并在后台启动已启用的。单个插件损坏不影响其他插件。
func (m *Manager) Open(ctx context.Context) error {
	m.change.Lock()
	defer m.change.Unlock()
	entries, err := os.ReadDir(m.dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, e := range entries {
		if !e.IsDir() || !idPattern.MatchString(e.Name()) {
			continue
		}
		manifest, err := readManifest(filepath.Join(m.dir, e.Name()))
		if err != nil || manifest.ID != e.Name() {
			slog.Error("插件无法读取", "plugin", e.Name(), "error", err)
			continue
		}
		s, source, err := m.load(ctx, manifest.ID)
		if err != nil {
			return err
		}
		m.add(manifest, source, s)
	}
	return nil
}

// Close 停止全部插件。
func (m *Manager) Close() {
	m.change.Lock()
	defer m.change.Unlock()
	m.mu.Lock()
	items := slices.Collect(maps.Values(m.items))
	m.mu.Unlock()
	var wg sync.WaitGroup
	for _, i := range items {
		wg.Go(func() { m.stop(i) })
	}
	wg.Wait()
}

func (m *Manager) load(ctx context.Context, id string) (s Settings, source string, err error) {
	s = Settings{Audience: assistant.Audience{Access: assistant.AccessAll, Sites: []string{}, People: []string{}}, Config: map[string]any{}}
	var sites, people, rooms, config string
	err = m.db.Read.QueryRowContext(ctx, `SELECT enabled, access, sites, people, rooms, config, source FROM plugins WHERE id = ?`, id).Scan(&s.Enabled, &s.Access, &sites, &people, &rooms, &config, &source)
	if errors.Is(err, sql.ErrNoRows) {
		return s, "", nil
	}
	if err != nil {
		return s, source, err
	}
	if config, err = m.box.Open(config); err != nil {
		return s, source, fmt.Errorf("读取插件 %s 的配置: %w", id, err)
	}
	if err := errors.Join(json.Unmarshal([]byte(sites), &s.Sites), json.Unmarshal([]byte(people), &s.People), json.Unmarshal([]byte(rooms), &s.Rooms)); err != nil {
		return s, source, err
	}
	if config != "" {
		err = json.Unmarshal([]byte(config), &s.Config)
	}
	return s, source, err
}

func (m *Manager) store(ctx context.Context, id, source string, s Settings) error {
	sites, err1 := json.Marshal(s.Sites)
	people, err2 := json.Marshal(s.People)
	rooms, err3 := json.Marshal(s.Rooms)
	config, err := json.Marshal(s.Config)
	if err = errors.Join(err, err1, err2, err3); err != nil {
		return err
	}
	_, err = m.db.Write.ExecContext(ctx, `INSERT INTO plugins (id, enabled, access, sites, people, rooms, config, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET enabled = excluded.enabled, access = excluded.access, sites = excluded.sites, people = excluded.people, rooms = excluded.rooms, config = excluded.config, source = excluded.source`,
		id, s.Enabled, s.Access, string(sites), string(people), string(rooms), m.box.Seal(string(config)), source, time.Now().Unix())
	return err
}

func (m *Manager) add(manifest *plugin.Manifest, source string, s Settings) *instance {
	i := &instance{manifest: manifest, source: source, settings: s, logs: &logs.Buffer{Limit: logLines, Stamp: true}, state: StateStopped}
	m.mu.Lock()
	m.items[manifest.ID] = i
	m.mu.Unlock()
	if s.Enabled {
		m.start(i)
	}
	return i
}

func (m *Manager) get(id string) (*instance, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if i := m.items[id]; i != nil {
		return i, nil
	}
	return nil, store.ErrNotFound
}

func (m *Manager) set(i *instance, state, message string, p *process) {
	m.mu.Lock()
	i.state, i.err, i.process = state, message, p
	m.mu.Unlock()
}

// start 启动守护循环。调用方持有 change。
func (m *Manager) start(i *instance) {
	ctx, cancel := context.WithCancel(context.Background())
	i.cancel, i.stopped = cancel, make(chan struct{})
	m.set(i, StateStarting, "", nil)
	go func() {
		defer close(i.stopped)
		m.supervise(ctx, i)
	}()
}

func (m *Manager) stop(i *instance) {
	if i.cancel == nil {
		return
	}
	i.cancel()
	<-i.stopped
	i.cancel = nil
	m.set(i, StateStopped, "", nil)
}

// supervise 运行插件并在意外退出后重启，间隔逐次加倍。
func (m *Manager) supervise(ctx context.Context, i *instance) {
	id := i.manifest.ID
	defer m.unregister(id)
	failures := 0
	for ctx.Err() == nil {
		m.set(i, StateStarting, "", nil)
		started := time.Now()
		p, err := launch(ctx, filepath.Join(m.dir, id), i.manifest, plugin.InitializeParams{
			Protocol: plugin.ProtocolVersion, Host: "mofubot/" + m.Version, Config: withDefaults(i.manifest, i.settings.Config), DataDir: filepath.Join(m.data, id),
		}, i.logs, m.serve)
		if err == nil {
			m.set(i, StateRunning, "", p)
			m.register(i.manifest, p.caps.Models)
			i.logs.Note("已启动，版本 %s", i.manifest.Version)
			select {
			case <-ctx.Done():
				p.stop()
				i.logs.Note("已停止")
				return
			case <-p.done:
			}
			if err = p.err; err == nil {
				err = errors.New("插件自行退出")
			}
			err = fmt.Errorf("运行中断: %w", err)
		}
		if ctx.Err() != nil {
			return
		}
		if time.Since(started) > time.Minute {
			failures = 0
		}
		failures++
		i.logs.Note("%s", err)
		slog.Warn("插件异常", "plugin", id, "failures", failures, "error", err)
		m.set(i, StateFailed, err.Error(), nil)
		if failures >= maxFailures {
			i.logs.Note("连续 %d 次失败，不再自动重启", failures)
			return
		}
		select {
		case <-ctx.Done():
		case <-time.After(time.Second << (failures - 1)):
		}
	}
}

func withDefaults(manifest *plugin.Manifest, values map[string]any) map[string]any {
	out := map[string]any{}
	for _, f := range manifest.Config {
		if v, ok := values[f.Key]; ok {
			out[f.Key] = v
		} else if f.Default != nil {
			out[f.Key] = f.Default
		}
	}
	return out
}

// List 按名称列出插件。
func (m *Manager) List() []View {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]View, 0, len(m.items))
	for _, i := range m.items {
		out = append(out, view(i))
	}
	slices.SortFunc(out, func(a, b View) int {
		return strings.Compare(a.Manifest.Name+a.Manifest.ID, b.Manifest.Name+b.Manifest.ID)
	})
	return out
}

func view(i *instance) View {
	v := View{Manifest: *i.manifest, Source: i.source, Settings: i.settings, State: i.state, Error: i.err, Secrets: []string{}}
	v.Settings.Config = map[string]any{}
	for _, f := range i.manifest.Config {
		value, ok := i.settings.Config[f.Key]
		switch {
		case !ok:
		case f.Type == "secret":
			v.Secrets = append(v.Secrets, f.Key)
		default:
			v.Settings.Config[f.Key] = value
		}
	}
	if i.process != nil {
		v.Capabilities = i.process.caps
	}
	return v
}

// Get 返回一个插件。
func (m *Manager) Get(id string) (View, error) {
	i, err := m.get(id)
	if err != nil {
		return View{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	return view(i), nil
}

// Logs 返回插件最近的日志。
func (m *Manager) Logs(id string) ([]string, error) {
	i, err := m.get(id)
	if err != nil {
		return nil, err
	}
	return i.logs.Lines(), nil
}

// Install 安装或升级上传的插件。新插件默认停用，由管理员填写配置后启用；升级保留设置与数据。
func (m *Manager) Install(ctx context.Context, archive []byte) (View, error) {
	return m.install(ctx, Uploaded, "", func(dir string) error { return unpack(archive, dir) })
}

// install 安装 fill 放进文件夹里的插件。id 不为空时，插件的标识必须与它相同。
//
// 标识相同但来源不同的可能是别人写的另一个插件，不能拿到原来的配置和密钥，也不能直接运行。
func (m *Manager) install(ctx context.Context, source, id string, fill func(dir string) error) (View, error) {
	m.change.Lock()
	defer m.change.Unlock()
	if err := os.MkdirAll(m.dir, 0o755); err != nil { // #nosec G301 -- 插件程序不含秘密
		return View{}, err
	}
	// 临时目录与目标同在一个文件系统，才能用重命名原子替换。
	temporary, err := os.MkdirTemp(m.dir, ".install-")
	if err != nil {
		return View{}, err
	}
	defer func() { _ = os.RemoveAll(temporary) }()
	fresh := filepath.Join(temporary, "new")
	if err := os.Mkdir(fresh, 0o755); err != nil { // #nosec G301
		return View{}, err
	}
	if err := fill(fresh); err != nil {
		return View{}, err
	}
	manifest, err := readManifest(fresh)
	if err != nil {
		return View{}, err
	}
	if id != "" && manifest.ID != id {
		return View{}, fmt.Errorf("%w: 安装包里是另一个插件 %s", ErrInvalid, manifest.ID)
	}
	if err := prepare(fresh, manifest); err != nil {
		return View{}, err
	}
	s, from, err := m.load(ctx, manifest.ID)
	if err != nil {
		return View{}, err
	}
	old, _ := m.get(manifest.ID)
	if !sameOrigin(old, from, source, manifest.Author) {
		s.Config, s.Enabled = map[string]any{}, false
	}
	if err := required(manifest, s.Config); err != nil {
		// 新版本增加了必填配置，先停用，等管理员补齐。
		s.Enabled = false
	}
	if err := m.store(ctx, manifest.ID, source, s); err != nil {
		return View{}, err
	}
	if old != nil {
		m.stop(old)
	}
	target := filepath.Join(m.dir, manifest.ID)
	if err := os.Rename(target, filepath.Join(temporary, "old")); err != nil && !errors.Is(err, os.ErrNotExist) {
		return View{}, err
	}
	if err := os.Rename(fresh, target); err != nil {
		return View{}, errors.Join(err, os.Rename(filepath.Join(temporary, "old"), target))
	}
	i := m.add(manifest, source, s)
	m.mu.Lock()
	defer m.mu.Unlock()
	return view(i), nil
}

// sameOrigin 判断新装的和已有的是不是同一个插件。from 是原来的来源，不知道时只能看作者。
func sameOrigin(old *instance, from, source, author string) bool {
	return from == source || from == "" && old != nil && old.manifest.Author == author
}

func required(manifest *plugin.Manifest, values map[string]any) error {
	values = withDefaults(manifest, values)
	for _, f := range manifest.Config {
		if v := values[f.Key]; f.Required && (v == nil || v == "") {
			return fmt.Errorf("%w: 请先填写“%s”", ErrInvalid, f.Label)
		}
	}
	return nil
}

// Save 保存设置并按需要重启插件。
func (m *Manager) Save(ctx context.Context, id string, s Settings) (View, error) {
	m.change.Lock()
	defer m.change.Unlock()
	i, err := m.get(id)
	if err != nil {
		return View{}, err
	}
	if !s.Valid() {
		return View{}, fmt.Errorf("%w: 使用范围 %q 不支持", ErrInvalid, s.Access)
	}
	s.Normalize()
	if s.Config, err = mergeConfig(i.manifest, i.settings.Config, s.Config); err != nil {
		return View{}, err
	}
	if s.Enabled {
		if err := required(i.manifest, s.Config); err != nil {
			return View{}, err
		}
	}
	if err := m.store(ctx, id, i.source, s); err != nil {
		return View{}, err
	}
	m.stop(i)
	m.mu.Lock()
	i.settings = s
	m.mu.Unlock()
	if s.Enabled {
		m.start(i)
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	return view(i), nil
}

// Restart 重新启动已启用的插件，连续失败停下来之后也用它再试。
func (m *Manager) Restart(ctx context.Context, id string) (View, error) {
	m.change.Lock()
	defer m.change.Unlock()
	i, err := m.get(id)
	if err != nil {
		return View{}, err
	}
	if !i.settings.Enabled {
		return View{}, fmt.Errorf("%w: 先启用插件", ErrInvalid)
	}
	m.stop(i)
	m.start(i)
	m.mu.Lock()
	defer m.mu.Unlock()
	return view(i), nil
}

func mergeConfig(manifest *plugin.Manifest, old, next map[string]any) (map[string]any, error) {
	out := map[string]any{}
	for _, f := range manifest.Config {
		v, ok := next[f.Key]
		if f.Type == "secret" {
			switch v {
			case nil, "":
				if saved, had := old[f.Key]; had {
					out[f.Key] = saved
				}
				continue
			case "-":
				continue
			}
		}
		if !ok || v == nil {
			continue
		}
		valid := false
		switch v := v.(type) {
		case string:
			valid = f.Type == "text" || f.Type == "secret" || (f.Type == "select" && (v == "" || slices.Contains(f.Options, v)))
		case float64:
			valid = f.Type == "number"
		case bool:
			valid = f.Type == "boolean"
		}
		if !valid {
			return nil, fmt.Errorf("%w: “%s”的值不合法", ErrInvalid, f.Label)
		}
		out[f.Key] = v
	}
	return out, nil
}

// Remove 卸载插件，连同它的设置与数据。
func (m *Manager) Remove(ctx context.Context, id string) error {
	m.change.Lock()
	defer m.change.Unlock()
	i, err := m.get(id)
	if err != nil {
		return err
	}
	m.stop(i)
	if _, err := m.db.Write.ExecContext(ctx, `DELETE FROM plugins WHERE id = ?`, id); err != nil {
		return err
	}
	m.mu.Lock()
	delete(m.items, id)
	m.mu.Unlock()
	return errors.Join(os.RemoveAll(filepath.Join(m.dir, id)), os.RemoveAll(filepath.Join(m.data, id)))
}

// serve 处理插件发来的请求。
func (m *Manager) serve(ctx context.Context, method string, raw json.RawMessage) (any, error) {
	invalid := func(err error) error { return &rpc.Error{Code: rpc.CodeInvalidParams, Message: err.Error()} }
	switch method {
	case plugin.MethodDelta:
		var in plugin.DeltaParams
		if err := json.Unmarshal(raw, &in); err != nil {
			return nil, invalid(err)
		}
		m.mu.Lock()
		emit := m.streams[in.Stream]
		m.mu.Unlock()
		if emit != nil {
			emit(in.Delta)
		}
		return nil, nil
	case plugin.MethodHostGenerate:
		var in plugin.HostGenerateParams
		if err := json.Unmarshal(raw, &in); err != nil {
			return nil, invalid(err)
		}
		resp, err := m.Models.Generate(ctx, models.Call{Task: models.TaskLight, SiteID: in.SiteID}, llm.Request{System: in.System, Messages: []llm.Message{llm.UserText(in.Prompt)}}, nil)
		if err != nil {
			return nil, err
		}
		return plugin.Result{Text: resp.Message.Text()}, nil
	case plugin.MethodHostRender:
		var in plugin.HostRenderParams
		if err := json.Unmarshal(raw, &in); err != nil {
			return nil, invalid(err)
		}
		if in.Width < 0 || in.Width > 2000 {
			return nil, invalid(errors.New("宽度最大为 2000"))
		}
		picture, err := m.Render(ctx, in.HTML, in.Width)
		if err != nil {
			return nil, err
		}
		return plugin.Result{Image: "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(picture)}, nil
	case plugin.MethodHostSearch:
		var in plugin.HostSearchParams
		if err := json.Unmarshal(raw, &in); err != nil {
			return nil, invalid(err)
		}
		hits, err := m.Knowledge.Search(ctx, in.SiteID, knowledge.Query{Text: in.Query, Limit: in.Limit})
		if err != nil {
			return nil, err
		}
		out := make([]plugin.Hit, 0, len(hits))
		for _, h := range hits {
			out = append(out, plugin.Hit{ID: h.ID, Title: h.Title, URL: h.URL, Excerpt: h.Excerpt})
		}
		return out, nil
	}
	return nil, &rpc.Error{Code: rpc.CodeMethodNotFound, Message: "不支持的方法 " + method}
}
