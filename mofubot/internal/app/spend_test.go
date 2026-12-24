package app

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/protocol"
)

func TestAdminAsksAboutSpending(t *testing.T) {
	r := newChatRoom(t)
	speech := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"balance":1782.0}`)
	}))
	t.Cleanup(speech.Close)
	if _, err := r.app.Assistant.Models.SaveProvider(t.Context(), models.Provider{Kind: "breeze", Name: "小风", BaseURL: speech.URL, APIKey: "sk-speech", Enabled: true}); err != nil {
		t.Fatal(err)
	}
	ask := []reply{{tools: []toolUse{{"mofu_usage", `{"days":7}`}}}, {text: "还剩 1782 积分"}}
	site := func(m *protocol.ChatMessage) { m.Mentioned, m.Sender.Admin = true, true }

	r.model.script(ask...)
	r.say("小明", "你还剩多少额度", mention)
	r.next()
	if sent := r.model.lastMessages(); strings.Contains(sent, "1782 积分") || !strings.Contains(sent, "不要编数字") {
		t.Fatal("余额只能告诉管理员，其他人问起时不能编")
	}

	r.model.script(ask...)
	r.say("站长", "你还剩多少额度", site)
	r.next()
	sent := r.model.lastMessages()
	for _, want := range []string{"小风：1782 积分", "主模型：不提供余额查询", "今天", "最近 7 天", "合计", "免费或不知道价格", "画图：上限 30，已用 0，还剩 30"} {
		if !strings.Contains(sent, want) {
			t.Errorf("结果里没有 %q", want)
		}
	}
	if strings.Contains(sent, "sk-") {
		t.Error("不能带上密钥")
	}

	if _, _, err := r.app.Sites.Create(t.Context(), "另一个网站"); err != nil {
		t.Fatal(err)
	}
	r.model.script(ask...)
	r.say("站长", "现在呢", site)
	r.next()
	if sent := r.model.lastMessages(); strings.Contains(sent, "小风：") || !strings.Contains(sent, "几个网站共用模型") {
		t.Error("接入几个网站时，不能把共用的余额告诉其中一个")
	}
}
