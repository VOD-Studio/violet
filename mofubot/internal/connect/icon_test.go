package connect

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/store"
)

func TestSiteHost(t *testing.T) {
	for address, want := range map[string]string{
		"https://Plants.example/a?b=1":  "plants.example",
		"http://plants.example":         "plants.example",
		"https://plants.example:8443/a": "",
		"http://127.0.0.1/a":            "",
		"http://[::1]/a":                "",
		"http://localhost/a":            "",
		"ftp://plants.example":          "",
		"javascript:alert(1)":           "",
	} {
		if got := siteHost(address); got != want {
			t.Errorf("%s 得到 %q，应为 %q", address, got, want)
		}
	}
}

func TestDeclaredIcons(t *testing.T) {
	base, _ := url.Parse("https://plants.example/a/")
	got := declaredIcons([]byte(`<head>
		<link rel="stylesheet" href="/x.css">
		<link rel="apple-touch-icon" href="/touch.png">
		<link rel="icon" sizes="16x16" href="small.png">
		<link rel="Shortcut Icon" href="//cdn.example/any.ico">
		<link rel="icon" sizes="32x32" href="/fit.png">
		<link rel="icon" href="data:image/png;base64,AA">
		</head><body><link rel="icon" href="/late.png">`), base)
	want := []string{"https://plants.example/fit.png", "https://cdn.example/any.ico", "https://plants.example/a/small.png", "https://plants.example/touch.png"}
	if !slices.Equal(got, want) {
		t.Fatalf("得到 %v", got)
	}
}

func TestFetchIcon(t *testing.T) {
	png := "\x89PNG\r\n\x1a\n图"
	home, icon := `<link rel=icon href=/bad.png><link rel=icon href=/good.png>`, png
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			_, _ = w.Write([]byte(home))
		case "/good.png", "/favicon.ico":
			_, _ = w.Write([]byte(icon))
		default:
			// 声明是图片，内容却是网页。
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte("<html>没有</html>"))
		}
	}))
	defer server.Close()
	f, target := newFetcher(), &url.URL{Scheme: "http", Host: strings.TrimPrefix(server.URL, "http://"), Path: "/"}
	if _, err := f.icon(t.Context(), target); !errors.Is(err, errPrivate) {
		t.Fatalf("应拒绝本机地址：%v", err)
	}
	f.allow = func(netip.AddrPort) bool { return true }
	if got, err := f.icon(t.Context(), target); err != nil || got.MIME != "image/png" || string(got.Data) != png {
		t.Fatalf("应跳过不是图片的内容：%+v %v", got, err)
	}
	home, icon = "没有声明", `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>`
	if got, err := f.icon(t.Context(), target); err != nil || got.MIME != "image/svg+xml" {
		t.Fatalf("没有声明时应试默认地址：%+v %v", got, err)
	}
	icon = png + strings.Repeat("大", maxIcon)
	if _, err := f.icon(t.Context(), target); err == nil {
		t.Fatal("应拒绝太大的图标")
	}
}

func TestIconOnlyForMetSites(t *testing.T) {
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "db"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	s := New(db, nil)
	if _, err := s.Icon(t.Context(), "plants.example"); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("没见过的网站不应去取：%v", err)
	}
	s.Met(t.Context(), assistant.Source{URL: "https://plants.example/a"}, assistant.Source{URL: "http://10.0.0.1/"})
	if _, err := db.Write.ExecContext(t.Context(), `UPDATE site_icons SET mime = 'image/png', data = x'01', fetched_at = unixepoch()`); err != nil {
		t.Fatal(err)
	}
	if got, err := s.Icon(t.Context(), "Plants.example"); err != nil || got.MIME != "image/png" {
		t.Fatalf("应使用保存的图标：%+v %v", got, err)
	}
	// 刚取过而没有取到时不再去取。
	if _, err := db.Write.ExecContext(t.Context(), `UPDATE site_icons SET data = NULL`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Icon(t.Context(), "plants.example"); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("应记住取不到：%v", err)
	}
}
