package app

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/protocol"
)

type chatRoom struct {
	*harness
	site *site.Site
	out  chan protocol.ChatOutgoing
	room protocol.ChatRoom
	n    int
}

func (r *chatRoom) say(name, text string, change func(*protocol.ChatMessage)) string {
	r.t.Helper()
	r.n++
	m := protocol.ChatMessage{ID: fmt.Sprintf("m%d", r.n), Sender: protocol.ChatSender{ID: "id-" + name, Name: name}, Text: text, SentAt: time.Now()}
	if change != nil {
		change(&m)
	}
	if err := r.app.Chat.Receive(r.t.Context(), r.site, protocol.ChatIncoming{Room: r.room, Message: m}); err != nil {
		r.t.Fatal(err)
	}
	return m.ID
}

func mention(m *protocol.ChatMessage) { m.Mentioned = true }

func (r *chatRoom) next() protocol.ChatOutgoing {
	r.t.Helper()
	select {
	case m := <-r.out:
		return m
	case <-time.After(5 * time.Second):
		r.t.Fatal("没有等到发言")
		return protocol.ChatOutgoing{}
	}
}

func (r *chatRoom) quiet() {
	r.t.Helper()
	select {
	case m := <-r.out:
		r.t.Fatalf("不应发言：%+v", m)
	case <-time.After(250 * time.Millisecond):
	}
}

func newChatRoom(t *testing.T) *chatRoom {
	h := newHarness(t)
	current, err := h.app.Sites.Get(t.Context(), h.siteID)
	if err != nil {
		t.Fatal(err)
	}
	h.app.Chat.Scale = 0.01
	config := settings.Default()
	config.Chat.Typing, config.Chat.Frequency = false, 1
	if err := h.app.Assistant.Settings.Save(t.Context(), h.siteID, config); err != nil {
		t.Fatal(err)
	}
	return &chatRoom{harness: h, site: current, out: h.chat, room: protocol.ChatRoom{ID: "r1", Name: "闲聊"}}
}

func (r *chatRoom) listen() {
	r.t.Helper()
	r.say("小明", "大家好", nil)
	if _, err := r.app.Chat.SaveRoom(r.t.Context(), r.siteID, chat.Room{ID: "r1", Listen: true}); err != nil {
		r.t.Fatal(err)
	}
}

func TestChatReplies(t *testing.T) {
	r := newChatRoom(t)
	r.say("小红", "我想在客厅放盆虎尾兰", nil)
	r.quiet()

	r.model.script(reply{tools: []toolUse{{"mofu_search", `{"query":"虎尾兰"}`}}}, reply{text: "耐阴，客厅没问题\n@小红 放心"})
	r.say("小明", "@Mofu 她说的那个能放暗处吗", mention)
	if m := r.next(); m.Text != "耐阴，客厅没问题" || m.RoomID != "r1" {
		t.Fatalf("回复不符：%+v", m)
	}
	if m := r.next(); m.Text != "<@id-小红> 放心" {
		t.Fatalf("没有转换 @：%+v", m)
	}
	seen := r.model.lastMessages()
	if !strings.Contains(seen, "我想在客厅放盆虎尾兰") || strings.Contains(seen, "place_order") {
		t.Error("应带上前文，且只提供公开的只读功能")
	}

	r.say("别的助手", "@Mofu 你好", func(m *protocol.ChatMessage) { m.Mentioned, m.Sender.Automated = true, true })
	r.quiet()

	r.say("小明", "@Mofu /安静 10", mention)
	if m := r.next(); !strings.Contains(m.Text, "10 分钟") {
		t.Fatalf("没有回应命令：%+v", m)
	}
	r.say("小明", "@Mofu 在吗", mention)
	r.quiet()
	r.say("小明", "@Mofu /醒醒", mention)
	r.next()
	r.model.script(reply{text: "在的"})
	r.say("小明", "@Mofu 在吗", mention)
	if m := r.next(); m.Text != "在的" {
		t.Fatalf("恢复后没有回复：%+v", m)
	}
}

func TestChatDeletedMessageIsForgotten(t *testing.T) {
	r := newChatRoom(t)
	id := r.say("小明", "我的地址是秘密街 1 号", nil)
	r.say("小明", "", func(m *protocol.ChatMessage) { m.ID, m.Deleted = id, true })
	r.model.script(reply{text: "不知道"})
	r.say("小红", "@Mofu 他住哪", mention)
	r.next()
	if strings.Contains(r.model.lastMessages(), "秘密街") {
		t.Error("仍在使用已删除的消息")
	}
}

func TestChatComments(t *testing.T) {
	r := newChatRoom(t)
	r.room = protocol.ChatRoom{ID: "post:1", Name: "小红的动态", Comments: true}
	r.say("小红", "今天给虎尾兰换了盆", nil)
	r.model.script(reply{text: "换盆后先放阴凉处\n一周再浇水"})
	id := r.say("小明", "@Mofu 接下来怎么养", mention)
	m := r.next()
	if m.Text != "换盆后先放阴凉处\n一周再浇水" || m.ReplyTo != id {
		t.Fatalf("评论应合成一条并引用原文：%+v", m)
	}
	r.quiet()
	if seen := r.model.lastMessages(); !strings.Contains(seen, "今天给虎尾兰换了盆") || !strings.Contains(seen, "评论区") {
		t.Error("应带上正文")
	}
	if rooms, err := r.app.Chat.Rooms(t.Context(), r.siteID); err != nil || len(rooms) != 0 {
		t.Errorf("评论区不应出现在聊天室设置里：%v %v", rooms, err)
	}
}

func TestChatListening(t *testing.T) {
	r := newChatRoom(t)
	r.model.reply("你在旁听聊天室", `{"action":"silent"}`)
	r.listen()
	r.say("小明", "晚上吃什么", nil)
	r.quiet()
	if r.model.heard("你在旁听聊天室") == "" {
		t.Fatal("没有考虑是否插话")
	}

	r.model.reply("你在旁听聊天室", `{"action":"reply","message":3,"mood":"期待"}`)
	r.model.script(reply{text: "虎尾兰好养"})
	id := r.say("小红", "有什么植物好养吗", nil)
	r.say("小红", "想买一盆", nil)
	if m := r.next(); m.Text != "虎尾兰好养" {
		t.Fatalf("没有插话：%+v", m)
	}
	if !strings.Contains(r.model.lastMessages(), "你想接第 3 条的话") {
		t.Errorf("没有针对选中的消息 %s", id)
	}
	// 刚说过话，先休息。
	r.say("小红", "谢谢", nil)
	r.quiet()

	r.model.script(reply{text: "怎么啦"})
	r.say("小明", "Mofu 你觉得呢", nil)
	if m := r.next(); m.Text != "怎么啦" {
		t.Fatalf("提到名字应回复：%+v", m)
	}
}

func TestChatAbsorbsNewMessages(t *testing.T) {
	r := newChatRoom(t)
	hold := make(chan struct{})
	r.model.script(reply{text: "过时的回答", hold: hold}, reply{text: "都看到了"})
	r.say("小明", "@Mofu 帮我看看", mention)
	r.eventually("开始思考", func() bool { return r.model.count() == 1 })
	r.say("小明", "@Mofu 我说的是虎尾兰", mention)
	r.eventually("重新思考", func() bool { return r.model.count() == 2 })
	close(hold)
	if m := r.next(); m.Text != "都看到了" {
		t.Fatalf("应合并回复：%+v", m)
	}
	if !strings.Contains(r.model.lastMessages(), "我说的是虎尾兰") {
		t.Error("没有考虑新消息")
	}
	r.quiet()
}
