package app

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"testing"

	"github.com/VOD-Studio/mofubot/protocol"
	mofubot "github.com/VOD-Studio/mofubot/sdk/go"
)

// publisher 记录网站收到的发布。
type publisher struct {
	mu    sync.Mutex
	posts []string
	fail  error
}

func (p *publisher) list() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]string(nil), p.posts...)
}

func (h *harness) withPublisher() *publisher {
	h.t.Helper()
	p := &publisher{}
	add := func(name, keyword string) protocol.Function {
		f := protocol.Function{Name: name, Title: "发布", Description: "用自己的账号发布", Risk: protocol.RiskWrite, Own: true, Keywords: []string{keyword},
			Parameters: json.RawMessage(`{"type":"object","properties":{"content":{"type":"string"}},"required":["content"]}`)}
		if err := h.client.Handle(f, func(_ context.Context, caller mofubot.Caller, args json.RawMessage) (any, error) {
			p.mu.Lock()
			defer p.mu.Unlock()
			if caller.User != nil {
				h.t.Error("以 MofuBot 账号执行时不应附带用户身份")
			}
			if err := p.fail; err != nil {
				p.fail = nil
				return nil, err
			}
			p.posts = append(p.posts, name+string(args))
			return map[string]string{"url": "/posts/1"}, nil
		}); err != nil {
			h.t.Fatal(err)
		}
		return f
	}
	// 客户端已经连接，直接登记一次。
	all, err := h.app.Sites.Functions(h.t.Context(), h.siteID)
	if err != nil {
		h.t.Fatal(err)
	}
	if err := h.app.Sites.RegisterFunctions(h.t.Context(), h.siteID, append(all, add("post_moment", "动态"), add("post_note", "日记"))); err != nil {
		h.t.Fatal(err)
	}
	return p
}

func TestChatPublishesOnlyForAdmins(t *testing.T) {
	r := newChatRoom(t)
	p := r.withPublisher()
	post := reply{tools: []toolUse{{"post_moment", `{"content":"大家好"}`}}}
	r.model.script(post, reply{text: "发不了"})
	r.say("小明", "发条动态", mention)
	r.next()
	if len(p.list()) != 0 || strings.Contains(r.model.lastMessages(), `"name":"post_moment","parameters"`) {
		t.Fatal("普通成员不能让它发布")
	}
	r.model.script(post, reply{text: "发好了"})
	r.say("站长", "发条动态", func(m *protocol.ChatMessage) { m.Mentioned, m.Sender.Admin = true, true })
	r.next()
	if got := p.list(); len(got) != 1 {
		t.Fatalf("管理员应能让它发布：%v", got)
	}
}

func TestChatSharesFullLinks(t *testing.T) {
	r := newChatRoom(t)
	r.withPublisher()
	home := r.site.Hello.URL
	admin := func(m *protocol.ChatMessage) { m.Mentioned, m.Sender.Admin = true, true }
	post := reply{tools: []toolUse{{"post_note", `{"content":"键盘推荐"}`}}}
	for _, c := range []struct{ said, want string }{
		{"写好了：/posts/1", "写好了：" + home + "/posts/1"},
		{"[键盘推荐](/posts/1)", "[键盘推荐](" + home + "/posts/1)"},
		{"写好了", "写好了\n" + home + "/posts/1"},
		{"写好了 " + home + "/posts/1", "写好了 " + home + "/posts/1"},
	} {
		r.model.script(post, reply{text: c.said})
		r.say("站长", "写篇文章，写完发进来", admin)
		got := r.next().Text
		if strings.Contains(c.want, "\n") {
			got += "\n" + r.next().Text
		}
		if got != c.want {
			t.Errorf("%q 应发成 %q，得到 %q", c.said, c.want, got)
		}
	}
	r.quiet()
}

func TestChatSharesCards(t *testing.T) {
	r := newChatRoom(t)
	r.site.Hello.Cards = []protocol.CardKind{{Type: "song", Title: "歌曲", Description: "id 是搜索结果里的 id"}}
	r.model.script(
		reply{tools: []toolUse{{"mofu_share_card", `{"type":"video","id":"1"}`}, {"mofu_share_card", `{"type":"song","id":"186016"}`}}},
		reply{text: "听听这首"},
	)
	r.say("小明", "推荐首歌", mention)
	if m := r.next(); m.Text != "听听这首" || m.Card != nil {
		t.Fatalf("应先说话：%+v", m)
	}
	if m := r.next(); m.Card == nil || *m.Card != (protocol.ChatCard{Type: "song", ID: "186016"}) || m.Text != "" {
		t.Fatalf("应发出卡片：%+v", m)
	}
	r.quiet()

	// 让它唱歌时不能只用嘴推脱。
	r.judge(`{"want":"mofu_share_card","done":false}`)
	r.model.script(reply{text: "先把白饭端来再说"}, reply{tools: []toolUse{{"mofu_share_card", `{"type":"song","id":"186016"}`}}}, reply{text: "听原唱吧"})
	r.say("小明", "你来唱首晴天", mention)
	if m := r.next(); m.Text != "听原唱吧" {
		t.Fatalf("推脱时应重来：%+v", m)
	}
	if m := r.next(); m.Card == nil {
		t.Fatalf("应发出卡片：%+v", m)
	}
	r.quiet()
}
