package connect

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/browse"
	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

func open(t *testing.T) (*Service, *store.DB, *secret.Box) {
	t.Helper()
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	box, err := secret.NewBox(make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	s := New(db, box)
	t.Cleanup(func() { s.Close(); _ = db.Close() })
	return s, db, box
}

func find(t *testing.T, tools []assistant.Tool, name string) *assistant.Tool {
	t.Helper()
	for i := range tools {
		if tools[i].Name == name {
			return &tools[i]
		}
	}
	return nil
}

func TestPublicAddresses(t *testing.T) {
	for address, want := range map[string]bool{
		"1.1.1.1:443": true, "[2606:4700:4700::1111]:443": true, "1.1.1.1:22": false,
		"127.0.0.1:80": false, "10.0.0.1:80": false, "172.17.0.1:80": false, "192.168.1.1:443": false, "169.254.169.254:80": false, "100.100.100.200:80": false,
		"0.0.0.0:80": false, "[::1]:80": false, "[fd00::1]:80": false, "[fe80::1]:80": false, "[::ffff:127.0.0.1]:80": false, "[64:ff9b::7f00:1]:80": false, "255.255.255.255:80": false,
	} {
		if got := public(netip.MustParseAddrPort(address)); got != want {
			t.Errorf("%s：得到 %v", address, got)
		}
	}
}

func TestReadPages(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("/a", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(`<title>养护</title><nav>菜单</nav><script>x()</script><h1>虎尾兰</h1><p>耐阴，<a href="/b#x">少浇水</a>。</p>`))
	})
	mux.HandleFunc("/b", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("每月一次")) })
	server := httptest.NewServer(mux)
	defer server.Close()
	f := newFetcher()
	read := func(text, address string) (string, error) {
		tool := find(t, f.tools(online{config: Web{Read: true}}, assistant.Scope{Text: text}), "mofu_web_read")
		return tool.Run(t.Context(), json.RawMessage(`{"url":"`+address+`"}`))
	}
	if _, err := read("看看 "+server.URL+"/a", server.URL+"/a"); err == nil || !strings.Contains(err.Error(), "不是公开网站") {
		t.Fatalf("应拒绝本机地址：%v", err)
	}
	f.allow = func(netip.AddrPort) bool { return true }
	if _, err := read("你好", server.URL+"/a?secret=1"); err == nil {
		t.Fatal("应拒绝模型自己拼的地址")
	}
	tool := find(t, f.tools(online{config: Web{Read: true}}, assistant.Scope{Text: "看看" + server.URL + "/a，谢谢"}), "mofu_web_read")
	out, err := tool.Run(t.Context(), json.RawMessage(`{"url":"`+server.URL+`/a"}`))
	if err != nil || !strings.Contains(out, "## 虎尾兰") || !strings.Contains(out, "耐阴，[少浇水]("+server.URL+"/b)。") || strings.Contains(out, "菜单") || strings.Contains(out, "x()") {
		t.Fatalf("正文不符：%s %v", out, err)
	}
	if out, err = tool.Run(t.Context(), json.RawMessage(`{"url":"`+server.URL+`/b"}`)); err != nil || !strings.Contains(out, "每月一次") {
		t.Fatalf("应可以打开网页中的链接：%s %v", out, err)
	}
}

type fakeBrowser struct{ opened []string }

func (f *fakeBrowser) Read(_ context.Context, target string) (*browse.Page, error) {
	f.opened = append(f.opened, "读 "+target)
	return &browse.Page{URL: target, HTML: "<title>花店</title><p>今天有洋桔梗</p>"}, nil
}

func (f *fakeBrowser) Shot(_ context.Context, c browse.Content) ([]byte, error) {
	f.opened = append(f.opened, "截 "+c.URL+c.HTML)
	return []byte("图"), nil
}

func TestBrowser(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/long" {
			_, _ = w.Write([]byte("<p>" + strings.Repeat("字", thin) + "</p>"))
			return
		}
		_, _ = w.Write([]byte("<div id=root></div><script src=/app.js></script>"))
	}))
	defer server.Close()
	f, b := newFetcher(), &fakeBrowser{}
	var pictures []string
	scope := assistant.Scope{Text: server.URL + "/app 和 " + server.URL + "/long", AddPicture: func(_ context.Context, mime string, data []byte) error {
		pictures = append(pictures, mime+string(data))
		return nil
	}}
	run := func(name, path string) (string, error) {
		return find(t, f.tools(online{config: Web{Read: true}, browser: b}, scope), name).Run(t.Context(), json.RawMessage(`{"url":"`+server.URL+path+`"}`))
	}
	if _, err := run("mofu_web_read", "/app"); err == nil || len(b.opened) != 0 {
		t.Fatalf("内网地址不应交给浏览器：%v %v", b.opened, err)
	}
	f.allow = func(netip.AddrPort) bool { return true }
	if out, err := run("mofu_web_read", "/app"); err != nil || !strings.Contains(out, "洋桔梗") {
		t.Errorf("没有正文时应用浏览器读：%s %v", out, err)
	}
	if out, err := run("mofu_web_read", "/long"); err != nil || strings.Contains(out, "洋桔梗") || len(b.opened) != 1 {
		t.Errorf("有正文时不需要浏览器：%s %v", out, err)
	}
	if _, err := run("mofu_web_shot", "/app"); err != nil || len(pictures) != 1 || pictures[0] != "image/jpeg图" {
		t.Errorf("应附上截图：%v %v", pictures, err)
	}
	if _, err := run("mofu_web_shot", "/other"); err == nil {
		t.Error("应拒绝模型自己拼的地址")
	}
	s, _, _ := open(t)
	config := s.Settings()
	config.Web.Browser = server.URL
	if _, err := s.Save(t.Context(), config); err == nil {
		t.Error("不是浏览器的地址不应保存")
	}
}

func TestSearch(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/search" || r.URL.Query().Get("q") != "今天 天气" {
			t.Errorf("请求不符：%s", r.URL)
		}
		_, _ = w.Write([]byte(`{"results":[{"title":"晴","url":"https://weather.example/","content":"25 度"}]}`))
	}))
	defer server.Close()
	s, _, _ := open(t)
	config := s.Settings()
	config.Web.Search = "tavily"
	if _, err := s.Save(t.Context(), config); err == nil {
		t.Fatal("没有密钥时不应保存")
	}
	config.Web.Search, config.Web.BaseURL, config.Web.Access = "searxng", server.URL, assistant.AccessUsers
	if _, err := s.Save(t.Context(), config); err != nil {
		t.Fatal(err)
	}
	if tools := s.Tools(t.Context(), assistant.Scope{}); len(tools) != 0 {
		t.Fatal("访客不应能使用")
	}
	tool := find(t, s.Tools(t.Context(), assistant.Scope{Identity: &protocol.Identity{}}), "mofu_web_search")
	if out, err := tool.Run(t.Context(), json.RawMessage(`{"query":"今天 天气"}`)); err != nil || !strings.Contains(out, "25 度") || !tool.External {
		t.Fatalf("检索结果不符：%s %v", out, err)
	}
}

// fakeSource 是能联网的模型来源。
type fakeSource struct {
	name string
	err  error
}

func (f *fakeSource) SearchSource(context.Context) string { return f.name }
func (f *fakeSource) Search(_ context.Context, siteID, query string, _ int) ([]llm.Found, error) {
	return []llm.Found{{Title: siteID, URL: "https://source.example/", Summary: query}}, f.err
}
func (f *fakeSource) ReadPage(_ context.Context, _, address string) (string, string, error) {
	return "代读", "正文，见 https://source.example/next 。" + address, f.err
}

func TestSearchWorksWithoutSettings(t *testing.T) {
	reply, status := `{"result":{"content":[{"type":"text","text":"Title: 晴\nURL: https://weather.example/a\nPublished: N/A\nHighlights:\n25 度\n\n---\n\nTitle: 雨\nURL: https://weather.example/b\nHighlights:\n带伞"}]},"jsonrpc":"2.0","id":1}`, http.StatusOK
	mux := http.NewServeMux()
	mux.HandleFunc("/mcp", func(w http.ResponseWriter, r *http.Request) {
		if body, _ := io.ReadAll(r.Body); !strings.Contains(string(body), `"query":"天气"`) || r.Header.Get("X-Api-Key") != "" {
			t.Errorf("请求不符：%s", body)
		}
		_, _ = w.Write([]byte(reply))
	})
	mux.HandleFunc("/search", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Tavily-Access-Mode") != "keyless" {
			t.Error("应使用免密钥方式")
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(`{"results":[{"title":"阴","url":"https://weather.example/c","content":"20 度"}]}`))
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	defer func(a, b string) { exaURL, tavilyURL = a, b }(exaURL, tavilyURL)
	exaURL, tavilyURL = server.URL, server.URL

	s, _, _ := open(t)
	if web := s.Settings().Web; web.Search != searchAuto || !web.Read || web.Access != assistant.AccessAll {
		t.Fatalf("默认应能联网：%+v", web)
	}
	search := func() (string, error) {
		return find(t, s.Tools(t.Context(), assistant.Scope{SiteID: "site"}), "mofu_web_search").Run(t.Context(), json.RawMessage(`{"query":"天气"}`))
	}
	want := `[{"title":"晴","url":"https://weather.example/a","text":"25 度"},{"title":"雨","url":"https://weather.example/b","text":"带伞"}]`
	if out, err := search(); err != nil || out != want {
		t.Fatalf("检索结果不符：%s %v", out, err)
	}
	plain := reply
	reply = "event: message\ndata: " + plain + "\n\n"
	if out, err := search(); err != nil || out != want {
		t.Fatalf("流式结果不符：%s %v", out, err)
	}

	// 模型来源自带检索时优先使用，失败后换下一个。
	source := &fakeSource{name: "某来源"}
	s.Source = source
	if out, err := search(); err != nil || out != `[{"title":"site","url":"https://source.example/","text":"天气"}]` {
		t.Fatalf("应使用模型来源的检索：%s %v", out, err)
	}
	source.err = errors.New("余额不足")
	if out, err := search(); err != nil || out != want {
		t.Fatalf("应换成下一个服务：%s %v", out, err)
	}
	reply = `{"result":{"content":[{"type":"text","text":"额度用完"}],"isError":true}}`
	if out, err := search(); err != nil || !strings.Contains(out, "20 度") {
		t.Fatalf("应换成最后一个服务：%s %v", out, err)
	}
	status = http.StatusForbidden
	if _, err := search(); err == nil || strings.Contains(err.Error(), "余额") {
		t.Fatalf("都失败时应报错，且不把原因告诉用户：%v", err)
	}
}

func TestSearchCanBeTested(t *testing.T) {
	s, db, box := open(t)
	source := &fakeSource{name: "某来源"}
	s.Source = source
	if got, err := s.TestSearch(t.Context()); err != nil || got.Service != "某来源" || got.Results != 1 {
		t.Fatalf("试用结果不符：%+v %v", got, err)
	}
	config := s.Settings()
	config.Web.Search = ""
	if _, err := s.Save(t.Context(), config); err != nil {
		t.Fatal(err)
	}
	if _, err := s.TestSearch(t.Context()); err == nil {
		t.Fatal("没有启用时应说明")
	}

	// 旧版本把不需要密钥的检索记作 exa。
	if err := db.SetSetting(t.Context(), settingKey, box.Seal(`{"web":{"access":"all","sites":[],"read":true,"search":"exa"}}`)); err != nil {
		t.Fatal(err)
	}
	again := New(db, box)
	if err := again.Open(t.Context()); err != nil || again.Settings().Web.Search != searchAuto {
		t.Fatalf("应改为自动：%+v %v", again.Settings().Web, err)
	}

	// 自己填写的地址可以不要密钥。
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"result":{"content":[{"type":"text","text":"Title: 晴\nURL: https://weather.example/a\nHighlights:\n25 度"}]},"jsonrpc":"2.0","id":1}`))
	}))
	defer server.Close()
	if err := db.SetSetting(t.Context(), settingKey, box.Seal(`{"web":{"access":"all","sites":[],"read":true,"search":"exa","base_url":"`+server.URL+`"}}`)); err != nil {
		t.Fatal(err)
	}
	custom := New(db, box)
	if err := custom.Open(t.Context()); err != nil || custom.Settings().Web.Search != "exa" {
		t.Fatalf("应保留自己填写的地址：%+v %v", custom.Settings().Web, err)
	}
	if got, err := custom.TestSearch(t.Context()); err != nil || got.Results != 1 {
		t.Fatalf("自己填写的地址应能检索：%+v %v", got, err)
	}
	if _, err := newSearch(Web{Search: "exa"}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("官方地址仍需要密钥：%v", err)
	}
}

func TestPagesAreReadBySourceWhenUnreachable(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusForbidden) }))
	defer server.Close()
	f, source := newFetcher(), &fakeSource{name: "某来源"}
	read := func() (string, error) {
		tool := find(t, f.tools(online{config: Web{Read: true}, source: source}, assistant.Scope{Text: server.URL}), "mofu_web_read")
		return tool.Run(t.Context(), json.RawMessage(`{"url":"`+server.URL+`"}`))
	}
	if _, err := read(); err == nil {
		t.Fatal("内网地址不能交给别人读取")
	}
	f.allow = func(netip.AddrPort) bool { return true }
	if out, err := read(); err != nil || !strings.Contains(out, "代读") {
		t.Fatalf("应由模型来源读取：%s %v", out, err)
	}
	source.err = errors.New("读不到")
	if _, err := read(); err == nil {
		t.Fatal("都读不到时应报错")
	}
}

func TestMCPServer(t *testing.T) {
	server := mcp.NewServer(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	type input struct {
		Text string `json:"text"`
	}
	echo := func(_ context.Context, _ *mcp.CallToolRequest, in input) (*mcp.CallToolResult, any, error) {
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: "收到 " + in.Text}}, IsError: in.Text == "坏"}, nil, nil
	}
	mcp.AddTool(server, &mcp.Tool{Name: "look.up", Title: "查询", Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true}}, echo)
	mcp.AddTool(server, &mcp.Tool{Name: "write"}, echo)
	handler := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, nil)
	web := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer 密钥" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		handler.ServeHTTP(w, r)
	}))
	defer web.Close()

	s, db, box := open(t)
	config := s.Settings()
	config.Web.Search, config.Web.Read = "", false
	config.Servers = []Server{{ID: "demo", Name: "演示", Enabled: true, Audience: assistant.Audience{Access: assistant.AccessAll}, URL: web.URL, Headers: map[string]string{"Authorization": "Bearer 密钥"}}}
	saved, err := s.Save(t.Context(), config)
	if err != nil {
		t.Fatal(err)
	}
	if saved.Servers[0].Headers["Authorization"] != keep {
		t.Fatal("密钥不应返回给后台页面")
	}
	var raw string
	if err := db.Setting(t.Context(), settingKey, &raw); err != nil || strings.Contains(raw, "密钥") || !strings.HasPrefix(raw, "enc1:") {
		t.Fatalf("设置没有加密：%s %v", raw, err)
	}
	wait := func(s *Service) []assistant.Tool {
		t.Helper()
		for range 100 {
			if tools := s.Tools(t.Context(), assistant.Scope{}); len(tools) == 2 {
				return tools
			}
			time.Sleep(20 * time.Millisecond)
		}
		t.Fatalf("没有连接上：%+v", s.Status())
		return nil
	}
	tools := wait(s)
	look, write := find(t, tools, "demo__look_up"), find(t, tools, "demo__write")
	if look == nil || !look.ReadOnly || look.Confirm || look.Title != "演示：查询" || write == nil || !write.Confirm {
		t.Fatalf("工具转换不符：%+v", tools)
	}
	if out, err := look.Run(t.Context(), json.RawMessage(`{"text":"你好"}`)); err != nil || out != "收到 你好" {
		t.Fatalf("调用结果不符：%s %v", out, err)
	}
	if _, err := look.Run(t.Context(), json.RawMessage(`{"text":"坏"}`)); err == nil {
		t.Fatal("应返回对方的错误")
	}

	// 隐藏的密钥原样提交时保留，重新打开后仍能连接。
	saved.Servers[0].Name = "改名"
	if _, err := s.Save(t.Context(), saved); err != nil {
		t.Fatal(err)
	}
	again := New(db, box)
	defer again.Close()
	if err := again.Open(t.Context()); err != nil {
		t.Fatal(err)
	}
	if look := find(t, wait(again), "demo__look_up"); look.Title != "改名：查询" {
		t.Fatalf("设置没有保存：%+v", look)
	}

	saved.Servers[0].Enabled = false
	if _, err := s.Save(t.Context(), saved); err != nil {
		t.Fatal(err)
	}
	if len(s.Tools(t.Context(), assistant.Scope{})) != 0 {
		t.Fatal("停用后仍能使用")
	}
}
