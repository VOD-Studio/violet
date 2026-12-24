package main

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/sdk/plugin"
)

func TestAsked(t *testing.T) {
	for text, want := range map[string]string{
		"绝绝子是什么梗":            "绝绝子",
		"@Mofu 请问“尊嘟假嘟”是啥梗？": "尊嘟假嘟",
		"刚才他说的 xyzz 是什么梗":    "xyzz",
		"泰裤辣这个是哪来的梗":         "泰裤辣",
		"你知道yyds是什么梗吗":       "yyds",
		"有人知道尊嘟假嘟是什么梗吗":      "尊嘟假嘟",
		"我想问一下鸡你太美是啥梗":       "鸡你太美",
		"所以city不city是什么梗":    "city不city",
		"大家知道那个依托答辩是什么梗吗":    "依托答辩",
		"你知道的太多了是什么梗":        "你知道的太多了",
		"尊嘟假嘟什么梗":            "尊嘟假嘟",
		"什么是“尊嘟假嘟”这个梗":       "尊嘟假嘟",
		"什么叫绝绝子的梗":           "绝绝子",
		"什么是虎尾兰":             "",
		"最近有什么梗":             "",
		"你们在玩什么梗":            "",
		"那个是什么梗":             "",
		"这是什么梗":              "",
		"这句代码是什么意思":          "",
		"今天吃什么":              "",
	} {
		if got := asked(text); got != want {
			t.Errorf("%s：得到 %q，应为 %q", text, got, want)
		}
	}
}

func TestLookup(t *testing.T) {
	reads, busy := 0, false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if busy {
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		reads++
		switch {
		case r.URL.Path == "/api/v1/public/memes/xyzz":
			_, _ = w.Write([]byte(`{"item":{"slug":"xyzz","title":"永远的神","aliases":["xyzz"],"content_html":"<h2>来源</h2><p>电竞圈 &amp; 直播</p><script>坏</script>"}}`))
		case r.URL.Query().Get("q") == "xyzz":
			_, _ = w.Write([]byte(`{"items":[{"slug":"other","title":"提到 xyzz 的"},{"slug":"xyzz","title":"永远的神","aliases":["XYZZ"]},{"slug":"bad","title":"不看的","tags":["低俗"]}]}`))
		case r.URL.Query().Get("q") == "提到":
			_, _ = w.Write([]byte(`{"items":[{"slug":"other","title":"提到 xyzz 的","summary":"说明"},{"slug":"bad","title":"不看的","tags":["低俗"]}]}`))
		default:
			_, _ = w.Write([]byte(`{"items":[]}`))
		}
	}))
	t.Cleanup(server.Close)
	b := &memes{wiki: newWiki(server.URL)}
	if err := b.init(t.Context(), nil, plugin.InitializeParams{Config: map[string]any{"ahead": true, "skip": "政治，低俗"}}); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		got, err := b.context(t.Context(), plugin.Scope{Text: "xyzz是什么梗"})
		if err != nil || !strings.Contains(got, "来源\n电竞圈 & 直播") || strings.Contains(got, "坏") || !strings.Contains(got, "https://cnmeme.wiki/entry/xyzz") {
			t.Fatalf("应按别名找到词条：%q %v", got, err)
		}
	}
	if reads != 2 {
		t.Errorf("同一个词应使用缓存，请求了 %d 次", reads)
	}
	if got, _ := b.answer(t.Context(), "提到", plugin.Scope{}); !strings.Contains(got.Text, "你是不是想查「提到 xyzz 的」") || strings.Contains(got.Text, "不看的") {
		t.Errorf("没有同名词条时应列出相近的，并跳过不看的标签：%q", got.Text)
	}
	if got, _ := b.explain(t.Context(), "没有的"); !strings.Contains(got, "没有收录") {
		t.Errorf("查不到时应说明：%q", got)
	}
	if got, err := b.answer(t.Context(), "你只是怕了", plugin.Scope{}); err != nil || !strings.HasPrefix(got.Text, "你只是怕了\n") || strings.Contains(got.Text, "http") {
		t.Errorf("内置的梗不用联网：%q %v", got.Text, err)
	}
	before := reads
	if got, err := b.context(t.Context(), plugin.Scope{Text: "真香是什么梗"}); got != "" || err != nil || reads != before {
		t.Errorf("内置的梗不用先查：%q %v", got, err)
	}
	busy = true
	for _, word := range []string{"甲", "乙"} {
		if _, err := b.explain(t.Context(), word); err != errBusy {
			t.Errorf("要求放慢时应停一会儿：%v", err)
		}
	}
}

func TestWikiErrorsAreReadable(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusBadGateway) }))
	b := &memes{wiki: newWiki(server.URL)}
	if _, err := b.answer(t.Context(), "没听过的", plugin.Scope{}); err != errDown {
		t.Errorf("服务出错时应说连不上：%v", err)
	}
	server.Close()
	if _, err := b.answer(t.Context(), "也没听过", plugin.Scope{}); err != errDown {
		t.Errorf("连不上时不应带出地址：%v", err)
	}
}

// 自带的插件只在版本号变大时升级。改了梗库却没有升版本，装过的人会一直用旧的。
func TestLibraryChangesNeedANewVersion(t *testing.T) {
	const (
		version = "1.3.0"
		library = "9e95a583ef494a4683436467d9666b61200bf480839332f575d304c8d8297010"
	)
	raw, err := os.ReadFile("plugin.json")
	if err != nil {
		t.Fatal(err)
	}
	var manifest plugin.Manifest
	if err := json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}
	if raw, err = os.ReadFile("../../internal/meme/library.txt"); err != nil {
		t.Fatal(err)
	}
	if sum := fmt.Sprintf("%x", sha256.Sum256(raw)); sum != library || manifest.Version != version {
		t.Fatalf("梗库或版本变了：先给 plugin.json 升版本，再把这里改成 %s 和 %s", manifest.Version, sum)
	}
}
