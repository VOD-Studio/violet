package app

import (
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/protocol"
)

func TestChatSeesQuotes(t *testing.T) {
	r := newChatRoom(t)
	r.model.script(reply{text: "停水要提前接水"})
	r.say("小明", "@Mofu 这是什么意思", func(m *protocol.ChatMessage) {
		m.Mentioned, m.ReplyTo, m.Quote = true, "old", &protocol.ChatQuote{Name: "小红", Text: "明天全天停水"}
	})
	r.next()
	if seen := r.model.lastMessages(); strings.Count(seen, "小红：明天全天停水") != 2 {
		t.Errorf("应看到没有收到过的原话：%s", seen)
	}

	// 收到过的消息以保存的为准，撤回之后就看不到了。
	id := r.say("小红", "后天恢复供水", nil)
	r.model.script(reply{text: "后天"})
	r.say("小明", "哪天恢复来着", func(m *protocol.ChatMessage) { m.Mentioned, m.ReplyTo = true, id })
	r.next()
	if seen := r.model.lastMessages(); !strings.Contains(seen, `小红：后天恢复供水\n\u003c/引用\u003e`) {
		t.Errorf("应指明引用的内容：%s", seen)
	}
}
