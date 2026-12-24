package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/sdk/plugin"
)

func TestAsked(t *testing.T) {
	for text, want := range map[string]string{
		"绝绝子是什么梗":            "绝绝子",
		"@Mofu 请问“尊嘟假嘟”是啥梗？": "尊嘟假嘟",
		"刚才他说的 yyds 是什么梗":    "yyds",
		"泰裤辣这个是哪来的梗":         "泰裤辣",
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
		case r.URL.Path == "/api/v1/public/memes/yyds":
			_, _ = w.Write([]byte(`{"item":{"slug":"yyds","title":"永远的神","aliases":["yyds"],"content_html":"<h2>来源</h2><p>电竞圈 &amp; 直播</p><script>坏</script>"}}`))
		case r.URL.Query().Get("q") == "yyds":
			_, _ = w.Write([]byte(`{"items":[{"slug":"other","title":"提到 yyds 的"},{"slug":"yyds","title":"永远的神","aliases":["YYDS"]},{"slug":"bad","title":"不看的","tags":["低俗"]}]}`))
		case r.URL.Query().Get("q") == "提到":
			_, _ = w.Write([]byte(`{"items":[{"slug":"other","title":"提到 yyds 的","summary":"说明"},{"slug":"bad","title":"不看的","tags":["低俗"]}]}`))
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
		got, err := b.context(t.Context(), plugin.Scope{Text: "yyds是什么梗"})
		if err != nil || !strings.Contains(got, "来源\n电竞圈 & 直播") || strings.Contains(got, "坏") || !strings.Contains(got, "https://cnmeme.wiki/entry/yyds") {
			t.Fatalf("应按别名找到词条：%q %v", got, err)
		}
	}
	if reads != 2 {
		t.Errorf("同一个词应使用缓存，请求了 %d 次", reads)
	}
	if got, _ := b.answer(t.Context(), "提到", plugin.Scope{}); !strings.Contains(got.Text, "你是不是想查「提到 yyds 的」") || strings.Contains(got.Text, "不看的") {
		t.Errorf("没有同名词条时应列出相近的，并跳过不看的标签：%q", got.Text)
	}
	if got, _ := b.explain(t.Context(), "没有的"); !strings.Contains(got, "没有收录") {
		t.Errorf("查不到时应说明：%q", got)
	}
	busy = true
	for _, word := range []string{"甲", "乙"} {
		if _, err := b.explain(t.Context(), word); err != errBusy {
			t.Errorf("要求放慢时应停一会儿：%v", err)
		}
	}
}
