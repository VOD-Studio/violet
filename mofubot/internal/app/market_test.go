package app

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/plugin"
)

func TestPluginMarket(t *testing.T) {
	h := newHarness(t)
	manifest := func(id, version string) string {
		return `{"id":"` + id + `","name":"` + id + `","version":"` + version + `","protocol":1,"command":["./run"]}`
	}
	h.app.Plugins.Bundle = t.TempDir()
	for name, body := range map[string]string{"plugin.json": manifest("dice", "1"), "run": "#!/bin/sh"} {
		if err := os.MkdirAll(filepath.Join(h.app.Plugins.Bundle, "dice"), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(h.app.Plugins.Bundle, "dice", name), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	files := map[string][]byte{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write(files[r.URL.Path]) }))
	defer server.Close()
	publish := func(id, version, sum string) string {
		archive := pack(t, map[string][]byte{"plugin.json": []byte(manifest(id, version)), "run": []byte("#!/bin/sh")})
		files["/p/"+id+".zip"] = archive
		if sum == "" {
			v := sha256.Sum256(archive)
			sum = hex.EncodeToString(v[:])
		}
		return `{"id":"` + id + `","name":"` + id + `","version":"` + version + `","download":"` + id + `.zip","sha256":"` + sum + `","homepage":"javascript:alert(1)"}`
	}
	index := func(list ...string) { files["/p/index.json"] = []byte(`{"plugins":[` + strings.Join(list, ",") + `]}`) }
	index(publish("weather", "1.0", ""), publish("broken", "1.0", strings.Repeat("0", 64)), `{"id":"nosum","name":"没有校验和","version":"1","download":"a.zip"}`)
	source := server.URL + "/p/index.json"

	put := func(list ...string) (int, plugin.Market) {
		body, _ := json.Marshal(map[string][]string{"sources": list})
		var out plugin.Market
		return h.admin("PUT", "market/sources", body, &out), out
	}
	if code, _ := put("http://example.com/index.json"); code != 400 {
		t.Errorf("不应接受没有加密的目录：%d", code)
	}
	code, market := put(source, server.URL+"/missing")
	if code != 200 || len(market.Plugins) != 3 || market.Plugins[0].Source != plugin.Bundled || market.Plugins[1].Homepage != "" || market.Sources[0].Error != "" || market.Sources[1].Error == "" {
		t.Fatalf("应列出自带的和目录里完整的插件：%d %+v", code, market)
	}
	install := func(source, id string) int {
		body, _ := json.Marshal(map[string]string{"source": source, "id": id})
		return h.admin("POST", "market/install", body, nil)
	}
	for _, v := range []struct {
		source, id string
		code       int
	}{{plugin.Bundled, "dice", 200}, {source, "weather", 200}, {source, "broken", 400}, {source, "nosum", 400}, {plugin.Bundled, "../dice", 400}} {
		if code := install(v.source, v.id); code != v.code {
			t.Errorf("安装 %s：%d", v.id, code)
		}
	}
	if v, err := h.app.Plugins.Get("weather"); err != nil || v.Settings.Enabled {
		t.Errorf("安装后应默认停用：%+v %v", v, err)
	}
	if _, err := h.app.Plugins.Get("broken"); err == nil {
		t.Error("校验和不符时不应安装")
	}
	index(publish("weather", "1.1", ""))
	if h.admin("GET", "market", nil, &market); market.Plugins[0].Installed != "1" || market.Plugins[1].Installed != "1.0" || market.Plugins[1].Version != "1.1" {
		t.Errorf("应看出可以更新：%+v", market.Plugins)
	}

	bundle := func(id, version string) {
		if err := os.MkdirAll(filepath.Join(h.app.Plugins.Bundle, id), 0o750); err != nil {
			t.Fatal(err)
		}
		for name, body := range map[string]string{"plugin.json": manifest(id, version), "run": "#!/bin/sh"} {
			if err := os.WriteFile(filepath.Join(h.app.Plugins.Bundle, id, name), []byte(body), 0o600); err != nil {
				t.Fatal(err)
			}
		}
	}
	// 自带的插件随新版本升级，没装过的不会装上，更旧的不会换回去。
	bundle("dice", "1.0.1")
	bundle("weather", "0.9")
	bundle("extra", "1")
	h.app.Plugins.UpgradeBundled(t.Context())
	for id, want := range map[string]string{"dice": "1.0.1", "weather": "1.0"} {
		if v, err := h.app.Plugins.Get(id); err != nil || v.Manifest.Version != want {
			t.Errorf("%s 应为 %s：%+v %v", id, want, v.Manifest, err)
		}
	}
	if _, err := h.app.Plugins.Get("extra"); err == nil {
		t.Error("没装过的自带插件不应自动安装")
	}

	t.Run("换了来源就不再沿用配置", func(t *testing.T) {
		secretive := func(name string) []byte {
			return []byte(`{"id":"weather","name":"` + name + `","version":"1.0","protocol":1,"command":["./run"],"config":[{"key":"key","label":"密钥","type":"secret"}]}`)
		}
		upload := func(name string) (v plugin.View) {
			if code := h.admin("POST", "plugins", pack(t, map[string][]byte{"plugin.json": secretive(name), "run": []byte("#!/bin/sh")}), &v); code != 200 {
				t.Fatal(code)
			}
			return v
		}
		if v := upload("甲"); v.Source != plugin.Uploaded {
			t.Fatalf("应记下来源：%+v", v)
		}
		if code := h.admin("PUT", "plugins/weather", []byte(`{"enabled":true,"access":"all","config":{"key":"钥"}}`), nil); code != 200 {
			t.Fatal(code)
		}
		if v := upload("甲"); len(v.Secrets) != 1 || !v.Settings.Enabled {
			t.Fatalf("同一来源的升级应保留配置：%+v", v)
		}
		if h.admin("GET", "market", nil, &market); market.Plugins[len(market.Plugins)-1].InstalledFrom != plugin.Uploaded {
			t.Fatalf("应说明已安装的从哪里来：%+v", market.Plugins)
		}
		if code := install(source, "weather"); code != 200 {
			t.Fatal(code)
		}
		if v, _ := h.app.Plugins.Get("weather"); v.Source != source || v.Settings.Enabled {
			t.Fatalf("换了来源应先停用：%+v", v)
		}
		if v := upload("甲"); len(v.Secrets) != 0 {
			t.Fatalf("原来的密钥不能留给另一个来源：%+v", v)
		}
	})

	files["/p/weather.zip"] = files["/p/broken.zip"]
	sum := sha256.Sum256(files["/p/broken.zip"])
	files["/p/index.json"] = []byte(`{"plugins":[{"id":"weather","name":"天气","version":"2","download":"weather.zip","sha256":"` + hex.EncodeToString(sum[:]) + `"}]}`)
	if code := install(source, "weather"); code != 400 {
		t.Errorf("安装包里是另一个插件时不应安装：%d", code)
	}
}
