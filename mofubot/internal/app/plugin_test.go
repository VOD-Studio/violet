package app

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/plugin"
	"github.com/VOD-Studio/mofubot/protocol"
)

func buildPlugin(t *testing.T, source string) []byte {
	t.Helper()
	out := filepath.Join(t.TempDir(), "plugin")
	if raw, err := exec.CommandContext(t.Context(), "go", "build", "-o", out, source).CombinedOutput(); err != nil {
		t.Fatalf("构建插件失败：%s", raw)
	}
	raw, err := os.ReadFile(out)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func pack(t *testing.T, files map[string][]byte) []byte {
	t.Helper()
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for name, body := range files {
		w, err := z.Create(name)
		if err == nil {
			_, err = w.Write(body)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

const probeManifest = `{"id":"my-probe","name":"探针","version":"1","protocol":1,"command":["./plugin"],
	"config":[{"key":"word","label":"词","type":"text","default":"默认"},{"key":"key","label":"密钥","type":"secret","required":true}]}`

// admin 调用后台接口并返回状态码。
func (h *harness) admin(method, path string, body []byte, out any) int {
	h.t.Helper()
	req, _ := http.NewRequestWithContext(h.t.Context(), method, h.url+"/v1/admin/"+path, bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+adminToken)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		h.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	raw, _ := io.ReadAll(resp.Body)
	if out != nil && resp.StatusCode < 300 {
		if err := json.Unmarshal(raw, out); err != nil {
			h.t.Fatalf("%s: %s", err, raw)
		}
	}
	return resp.StatusCode
}

func (h *harness) configurePlugin(s plugin.Settings) (int, plugin.View) {
	h.t.Helper()
	if s.Access == "" {
		s.Access = assistant.AccessAll
	}
	raw, _ := json.Marshal(s)
	var v plugin.View
	return h.admin("PUT", "plugins/my-probe", raw, &v), v
}

func (h *harness) pluginState(want string) {
	h.t.Helper()
	h.eventually("插件状态变为 "+want, func() bool { v, err := h.app.Plugins.Get("my-probe"); return err == nil && v.State == want })
}

func TestPluginLifecycle(t *testing.T) {
	h := newHarness(t)
	t.Setenv("MOFUBOT_SECRET_KEY", "不能泄露给插件")
	archive := pack(t, map[string][]byte{"probe/plugin.json": []byte(probeManifest), "probe/plugin": buildPlugin(t, "./testdata/probe")})

	var installed plugin.View
	if code := h.admin("POST", "plugins", archive, &installed); code != 200 || installed.Settings.Enabled || installed.State != plugin.StateStopped {
		t.Fatalf("安装后应默认停用：%d %+v", code, installed)
	}
	if code, _ := h.configurePlugin(plugin.Settings{Enabled: true}); code != 400 {
		t.Fatalf("缺少必填配置时不能启用：%d", code)
	}
	if code, _ := h.configurePlugin(plugin.Settings{Enabled: true, Config: map[string]any{"key": "bad"}}); code != 200 {
		t.Fatal(code)
	}
	h.pluginState(plugin.StateFailed)
	if v, _ := h.app.Plugins.Get("my-probe"); !strings.Contains(v.Error, "密钥不正确") {
		t.Fatalf("应显示插件给出的原因：%s", v.Error)
	}
	code, v := h.configurePlugin(plugin.Settings{Enabled: true, Config: map[string]any{"key": "good", "word": "你好"}})
	if raw, _ := json.Marshal(v); code != 200 || strings.Contains(string(raw), "good") || !slices.Equal(v.Secrets, []string{"key"}) {
		t.Fatalf("密钥不能返回给后台：%s", raw)
	}
	h.pluginState(plugin.StateRunning)

	alice := h.user("alice")
	t.Run("工具与背景", func(t *testing.T) {
		h.model.script(reply{tools: []toolUse{{"my_probe__look", "{}"}}}, reply{text: "看到了"})
		done := last(t, alice.say("", "看看原词", nil), assistant.EventDone)
		if done.Data.Sticker != "data:image/png;base64,AAAA" {
			t.Fatalf("缺少图片：%+v", done.Data)
		}
		seen := h.model.lastMessages()
		for _, want := range []string{"你好 user:alice", "插件补充的背景", "看看新词"} {
			if !strings.Contains(seen, want) {
				t.Errorf("模型没有看到 %q", want)
			}
		}
		if strings.Contains(seen, "my_probe__manage") {
			t.Error("普通用户不能看到管理员工具")
		}
		h.eventually("执行回答后的钩子", func() bool {
			raw, _ := os.ReadFile(filepath.Join(h.dataDir, "plugin-data/my-probe/after"))
			return string(raw) == "看到了"
		})
	})

	t.Run("写操作需要本人确认", func(t *testing.T) {
		touched := filepath.Join(h.dataDir, "plugin-data/my-probe/touched")
		for _, approve := range []bool{false, true} {
			h.model.script(reply{tools: []toolUse{{"my_probe__touch", `{"a":"b"}`}}}, reply{text: "好"})
			alice.say("", "写", func(e assistant.Event) bool {
				if e.Type != assistant.EventConfirm {
					return true
				}
				if !e.Local || e.Confirmation.Details[0].Value != "b" {
					t.Errorf("确认信息不完整：%+v", e)
				}
				path := "/confirmations/" + e.Confirmation.ID
				if code := h.user("mallory").request("POST", path, map[string]bool{"approve": true}).StatusCode; code != 404 {
					t.Errorf("其他用户不能代为确认：%d", code)
				}
				if code := alice.request("POST", path, map[string]bool{"approve": approve}).StatusCode; code != 204 {
					t.Errorf("确认失败：%d", code)
				}
				return true
			})
			if _, err := os.Stat(touched); (err == nil) != approve {
				t.Fatalf("同意=%v 时执行结果不符：%v", approve, err)
			}
		}
	})

	t.Run("命令与直接回答", func(t *testing.T) {
		h.model.script(reply{text: "总结好了"})
		if got := last(t, alice.say("", "/ask 虎尾兰", nil), assistant.EventDone).Text; got != "总结好了" {
			t.Fatalf("命令结果：%q", got)
		}
		h.model.script()
		if got := last(t, alice.say("", "暗号", nil), assistant.EventDone).Text; got != "对上了" {
			t.Fatalf("直接回答：%q", got)
		}
		if got := last(t, alice.say("", "/card 花", nil), assistant.EventDone).Text; got != "后台还没有配置浏览器" {
			t.Fatalf("没有浏览器时应说明原因：%q", got)
		}
		h.app.Plugins.Render = func(_ context.Context, html string, width int) ([]byte, error) {
			return []byte(html + strconv.Itoa(width)), nil
		}
		if got := last(t, alice.say("", "/card 花", nil), assistant.EventDone); got.Data.Sticker != "data:image/jpeg;base64,"+base64.StdEncoding.EncodeToString([]byte("<b>花</b>300")) {
			t.Fatalf("应附上渲染的图片：%+v", got.Data)
		}
		if got := last(t, alice.say("", "/help", nil), assistant.EventDone).Text; !strings.Contains(got, "/ask") {
			t.Fatalf("命令列表：%q", got)
		}
	})

	t.Run("崩溃后自动恢复", func(t *testing.T) {
		h.model.script(reply{tools: []toolUse{{"my_probe__crash", "{}"}}}, reply{text: "没成功"})
		if got := last(t, alice.say("", "崩", nil), assistant.EventDone).Text; got != "没成功" {
			t.Fatalf("插件崩溃不应中断回答：%q", got)
		}
		h.pluginState(plugin.StateFailed) // 连接断开后要过一会儿才发现进程退出，这之前仍显示运行中
		h.pluginState(plugin.StateRunning)
	})

	t.Run("提供模型", func(t *testing.T) {
		p, err := h.app.Assistant.Models.SaveProvider(t.Context(), models.Provider{Kind: "plugin:my-probe/echo", Name: "复读", APIKey: "钥", Enabled: true})
		if err != nil {
			t.Fatal(err)
		}
		m, err := h.app.Assistant.Models.SaveModel(t.Context(), models.Model{ProviderID: p.ID, Model: "echo"})
		if err != nil {
			t.Fatal(err)
		}
		if err := h.app.Assistant.Models.SetRoute(t.Context(), models.TaskChat, []string{m.ID}); err != nil {
			t.Fatal(err)
		}
		list := alice.say("", "喂", nil)
		streamed := ""
		for _, e := range list {
			if e.Type == assistant.EventDelta {
				streamed += e.Text
			}
		}
		if got := last(t, list, assistant.EventDone).Text; got != "钥复读：喂" || streamed != got {
			t.Fatalf("回答 %q，流式 %q", got, streamed)
		}
		if err := h.app.Assistant.Models.SetRoute(t.Context(), models.TaskChat, []string{h.modelID}); err != nil {
			t.Fatal(err)
		}
	})

	t.Run("使用范围", func(t *testing.T) {
		commands := func(u as) string {
			raw, _ := io.ReadAll(u.request("GET", "/commands", nil).Body)
			return string(raw)
		}
		for _, c := range []struct {
			s     plugin.Settings
			guest bool
			user  bool
		}{{plugin.Settings{Audience: assistant.Audience{Access: assistant.AccessUsers}}, false, true}, {plugin.Settings{Audience: assistant.Audience{Access: assistant.AccessAdmins}}, false, false}, {plugin.Settings{Audience: assistant.Audience{Access: assistant.AccessAdmins, People: []string{"user:alice"}}}, false, true}, {plugin.Settings{Audience: assistant.Audience{Sites: []string{"other"}}}, false, false}} {
			c.s.Enabled = true
			h.configurePlugin(c.s)
			h.pluginState(plugin.StateRunning)
			if got := strings.Contains(commands(h.guest("a")), "ask"); got != c.guest {
				t.Errorf("%+v 访客可用=%v", c.s, got)
			}
			if got := strings.Contains(commands(alice), "ask"); got != c.user {
				t.Errorf("%+v 用户可用=%v", c.s, got)
			}
		}
	})

	t.Run("停用后立即不可用", func(t *testing.T) {
		h.configurePlugin(plugin.Settings{})
		h.model.script(reply{text: "嗯"})
		alice.say("", "暗号", nil)
		if strings.Contains(h.model.lastMessages(), "my_probe__") {
			t.Error("停用后工具仍然可用")
		}
		if _, err := h.app.Assistant.Models.SaveProvider(t.Context(), models.Provider{Kind: "plugin:my-probe/echo", Name: "x"}); err == nil {
			t.Error("停用后模型来源仍然可选")
		}
	})

	t.Run("升级保留设置，卸载清除全部", func(t *testing.T) {
		if code := h.admin("POST", "plugins", archive, &installed); code != 200 || !slices.Equal(installed.Secrets, []string{"key"}) {
			t.Fatalf("升级后设置丢失：%d %+v", code, installed)
		}
		if code := h.admin("DELETE", "plugins/my-probe", nil, nil); code != 204 {
			t.Fatal(code)
		}
		for _, dir := range []string{"plugins", "plugin-data"} {
			if entries, _ := os.ReadDir(filepath.Join(h.dataDir, dir)); len(entries) > 0 {
				t.Errorf("%s 没有清理：%v", dir, entries)
			}
		}
	})
}

func TestPluginPackageIsValidated(t *testing.T) {
	h := newHarness(t)
	ok := map[string][]byte{"plugin.json": []byte(probeManifest), "plugin": []byte("#!/bin/sh\n")}
	with := func(name, body string) map[string][]byte {
		out := map[string][]byte{name: []byte(body)}
		for k, v := range ok {
			if k != name {
				out[k] = v
			}
		}
		return out
	}
	for name, files := range map[string]map[string][]byte{
		"缺少清单":   {"plugin": nil},
		"路径越界":   with("../escape", "x"),
		"编号不合法":  with("plugin.json", strings.Replace(probeManifest, "my-probe", "../x", 1)),
		"协议不支持":  with("plugin.json", strings.Replace(probeManifest, `"protocol":1`, `"protocol":9`, 1)),
		"程序不在包内": with("plugin.json", strings.Replace(probeManifest, "./plugin", "./../plugin", 1)),
		"程序不存在":  with("plugin.json", strings.Replace(probeManifest, "./plugin", "./missing", 1)),
	} {
		t.Run(name, func(t *testing.T) {
			if code := h.admin("POST", "plugins", pack(t, files), nil); code != 400 {
				t.Fatalf("状态 %d", code)
			}
		})
	}
	if code := h.admin("POST", "plugins", []byte("不是压缩包"), nil); code != 400 {
		t.Fatal(code)
	}
	if entries, _ := os.ReadDir(filepath.Join(h.dataDir, "plugins")); len(entries) > 0 {
		t.Errorf("失败的安装留下了文件：%v", entries)
	}
	if entries, _ := os.ReadDir(h.dataDir); slices.ContainsFunc(entries, func(e os.DirEntry) bool { return e.Name() == "escape" }) {
		t.Error("安装包写到了目录之外")
	}
}

func TestPluginThatCannotStartDoesNotBlock(t *testing.T) {
	h := newHarness(t)
	script := "#!/bin/sh\necho 启动失败的原因 >&2\nexit 1\n"
	manifest := `{"id":"my-probe","name":"坏插件","version":"1","protocol":1,"command":["./plugin"]}`
	if code := h.admin("POST", "plugins", pack(t, map[string][]byte{"plugin.json": []byte(manifest), "plugin": []byte(script)}), nil); code != 200 {
		t.Fatal(code)
	}
	h.configurePlugin(plugin.Settings{Enabled: true})
	h.pluginState(plugin.StateFailed)
	var logs struct{ Lines []string }
	h.admin("GET", "plugins/my-probe/logs", nil, &logs)
	if !strings.Contains(strings.Join(logs.Lines, "\n"), "启动失败的原因") {
		t.Errorf("日志没有保留：%v", logs.Lines)
	}
	if code := h.admin("POST", "plugins/my-probe/restart", nil, nil); code != 200 {
		t.Errorf("应能重新启动：%d", code)
	}
	h.pluginState(plugin.StateFailed)
	h.model.script(reply{text: "照常回答"})
	if got := last(t, h.guest("a").say("", "在吗", nil), assistant.EventDone).Text; got != "照常回答" {
		t.Fatal(got)
	}
	start := time.Now()
	h.configurePlugin(plugin.Settings{})
	if time.Since(start) > 2*time.Second {
		t.Error("停用等待过久")
	}
	if code := h.admin("POST", "plugins/my-probe/restart", nil, nil); code != 400 {
		t.Errorf("停用时不能重新启动：%d", code)
	}
}

// installProbe 装好并启用探针插件。
func (h *harness) installProbe() {
	h.t.Helper()
	archive := pack(h.t, map[string][]byte{"plugin.json": []byte(probeManifest), "plugin": buildPlugin(h.t, "./testdata/probe")})
	if code := h.admin("POST", "plugins", archive, nil); code != 200 {
		h.t.Fatal(code)
	}
	if code, _ := h.configurePlugin(plugin.Settings{Enabled: true, Config: map[string]any{"key": "good"}}); code != 200 {
		h.t.Fatal(code)
	}
	h.pluginState(plugin.StateRunning)
}

func TestPluginAdminCommandsInRooms(t *testing.T) {
	r := newChatRoom(t)
	r.installProbe()
	for _, admin := range []bool{false, true} {
		list, err := r.client.ChatCommands(t.Context(), protocol.ChatCommandsRequest{Room: r.room, Admin: admin})
		if err != nil {
			t.Fatal(err)
		}
		if got := slices.ContainsFunc(list, func(c protocol.ChatCommand) bool { return c.Name == "manage" && c.Admin }); got != admin {
			t.Errorf("管理员=%v 时列出管理命令=%v", admin, got)
		}
	}
	r.say("小明", "/manage 一下", nil)
	r.quiet()
	r.say("站长", "/manage 一下", func(m *protocol.ChatMessage) { m.Sender.Admin = true })
	if m := r.next(); m.Text != "管理员 true 一下" {
		t.Fatalf("网站管理员在聊天室里也应能用：%+v", m)
	}
	if got := last(t, r.user("alice").say("", "/ask\nqwzx", nil), assistant.EventDone).Text; got != "没找到" {
		t.Fatal("命令后面换行写参数也应执行")
	}
}

func TestPluginHooksInRooms(t *testing.T) {
	r := newChatRoom(t)
	r.installProbe()
	after := func(want string) {
		t.Helper()
		r.eventually("发出后执行钩子", func() bool {
			raw, _ := os.ReadFile(filepath.Join(r.dataDir, "plugin-data/my-probe/after"))
			return string(raw) == want
		})
	}
	r.room = protocol.ChatRoom{ID: "d1", Direct: true}
	r.say("小明", "暗号", nil)
	if m := r.next(); m.Text != "对上了" {
		t.Fatalf("插件应能直接回答：%+v", m)
	}
	after("对上了")
	r.model.script(reply{text: "看到了"})
	r.say("小明", "看看原词", nil)
	r.next()
	if seen := r.model.lastMessages(); !strings.Contains(seen, "请按这样理解：看看新词") {
		t.Fatalf("模型应看到改写后的话：%s", seen)
	}
	after("看到了")
}

func TestPluginPictureThatCannotBeSent(t *testing.T) {
	r := newChatRoom(t)
	r.installProbe()
	r.say("小明", "/huge", nil)
	if m := r.next(); m.Text != "图片没有发出来：图片太大" || m.Image != "" {
		t.Fatalf("应说明原因：%+v", m.Text)
	}
	r.say("小明", "/huge 说明", nil)
	if m := r.next(); m.Text != "说明\n（图片没有发出来：图片太大）" {
		t.Fatalf("文字应保留：%+v", m.Text)
	}
}
