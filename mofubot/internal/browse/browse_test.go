package browse

import (
	"bytes"
	"context"
	"errors"
	"image/jpeg"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// start 启动本机的浏览器，没有安装时跳过。
func start(t *testing.T) string {
	t.Helper()
	program := os.Getenv("MOFUBOT_TEST_BROWSER")
	for _, name := range []string{"google-chrome", "chromium", "chromium-browser"} {
		if path, err := exec.LookPath(name); program == "" && err == nil {
			program = path
		}
	}
	if program == "" {
		t.Skip("没有安装浏览器，可用 MOFUBOT_TEST_BROWSER 指定")
	}
	l, err := (&net.ListenConfig{}).Listen(t.Context(), "tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := l.Addr().String()
	_ = l.Close()
	_, port, _ := net.SplitHostPort(address)
	dir, err := os.MkdirTemp("", "browse")
	if err != nil {
		t.Fatal(err)
	}
	// 关掉浏览器自带的内网保护：不能指望每个版本都有它。
	cmd := exec.Command(program, "--headless=new", "--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets,BlockInsecurePrivateNetworkRequests", "--no-sandbox", "--disable-gpu", "--no-first-run", "--user-data-dir="+dir, "--remote-debugging-port="+port, "about:blank") // #nosec G204 -- 测试使用本机的浏览器
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		_ = os.RemoveAll(dir)
	})
	b := New("http://"+address, http.DefaultClient)
	for range 100 {
		if err = b.Check(t.Context()); err == nil {
			return "http://" + address
		}
		time.Sleep(200 * time.Millisecond)
	}
	t.Fatal(err)
	return ""
}

func TestBrowser(t *testing.T) {
	address := start(t)
	var private atomic.Int32
	inner := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { private.Add(1) }))
	defer inner.Close()
	secret := inner.Listener.Addr().String()

	// 所有请求都由这个客户端发出，site.test 是唯一的公开网站。
	pages := map[string]string{
		"/":      `<title>花店</title><link rel="stylesheet" href="/s.css"><div id="a"></div><script src="/a.js"></script>`,
		"/a.js":  `fetch("/data").then((r) => r.text()).then((v) => { document.querySelector("#a").textContent = v });`,
		"/data":  "今天的花：洋桔梗",
		"/s.css": `body { margin: 0; background: rgb(255, 0, 0) } #a { height: 1500px }`,
		"/probe": `<p id="a">探测</p><img src="http://` + secret + `/img"><iframe src="http://` + secret + `/frame"></iframe><script>
			alert("别卡住");
			fetch("http://` + secret + `/fetch", { mode: "no-cors" }).catch(() => {});
			try { new WebSocket("ws://` + secret + `/ws") } catch {}
			new Worker(URL.createObjectURL(new Blob(['fetch("http://` + secret + `/worker", { mode: "no-cors" }).catch(() => {}); new WebSocket("ws://` + secret + `/ws")'])));
			navigator.sendBeacon("http://` + secret + `/beacon");
			document.querySelector("#a").textContent += typeof RTCPeerConnection;
		</script>`,
	}
	client := &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "site.test" {
			return nil, errors.New("不是公开网站")
		}
		rec := httptest.NewRecorder()
		body, ok := pages[r.URL.Path]
		switch {
		case r.URL.Path == "/old":
			http.Redirect(rec, r, "/", http.StatusFound)
		case !ok:
			http.NotFound(rec, r)
		default:
			kind := "text/html; charset=utf-8"
			if strings.HasSuffix(r.URL.Path, ".css") {
				kind = "text/css"
			} else if strings.HasSuffix(r.URL.Path, ".js") {
				kind = "text/javascript; charset=utf-8"
			}
			rec.Header().Set("Content-Type", kind)
			_, _ = io.WriteString(rec, body)
		}
		return rec.Result(), nil
	})}
	b := New(address, client)

	page, err := b.Read(t.Context(), "http://site.test/old")
	if err != nil || page.URL != "http://site.test/" || !strings.Contains(page.HTML, "今天的花：洋桔梗") {
		t.Fatalf("应跟随跳转并运行脚本：%+v %v", page, err)
	}
	raw, err := b.Shot(t.Context(), Content{URL: "http://site.test/", Width: 600})
	if err != nil {
		t.Fatal(err)
	}
	picture, err := jpeg.Decode(bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	if size := picture.Bounds().Size(); size.X != 600 || size.Y != 1500 {
		t.Errorf("应截下整页：%v", size)
	}
	if r, g, _, _ := picture.At(300, 1000).RGBA(); r>>8 < 240 || g>>8 > 20 {
		t.Errorf("样式没有生效：%v %v", r>>8, g>>8)
	}
	raw, err = b.Shot(t.Context(), Content{HTML: `<body style="margin:0"><div style="height:120px">卡片</div>`, Width: 320})
	if err != nil {
		t.Fatal(err)
	}
	if picture, err = jpeg.Decode(bytes.NewReader(raw)); err != nil || picture.Bounds().Dx() != 320 || picture.Bounds().Dy() != 120 {
		t.Errorf("应按内容的高度截图：%v %v", picture.Bounds(), err)
	}

	if page, err = b.Read(t.Context(), "http://site.test/probe"); err != nil || !strings.Contains(page.HTML, "探测undefined") {
		t.Fatalf("应能打开：%+v %v", page, err)
	}
	if n := private.Load(); n != 0 {
		t.Errorf("网页碰到了内网 %d 次", n)
	}
	if _, err = b.Read(t.Context(), "http://"+secret+"/"); err == nil || private.Load() != 0 {
		t.Errorf("不应打开内网地址：%v", err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err = b.Read(ctx, "http://site.test/"); err == nil {
		t.Error("取消后不应继续")
	}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
