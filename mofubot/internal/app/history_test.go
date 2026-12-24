package app

import (
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/protocol"
)

// TestOldMessagesAreLookedUp 问起以前的事时先翻聊天记录，不需要对方同意，也不凭印象回答。
func TestOldMessagesAreLookedUp(t *testing.T) {
	r := newChatRoom(t)
	yesterday := func(m *protocol.ChatMessage) { m.SentAt = time.Now().AddDate(0, 0, -1) }
	r.say("小明", "让老王来做 kizuna 的对接", yesterday)
	r.say("小红", "我不想让别人知道我养了 kizuna 猫", yesterday)
	r.say("小红", "@Mofu /forget", mention)
	r.next()
	for range 45 {
		r.say("老王", "今天天气不错", nil)
	}

	prompt := func(text string) string {
		t.Helper()
		r.model.script(reply{text: "说过"})
		r.say("小明", "@Mofu "+text, mention)
		r.next()
		return r.model.lastMessages()
	}
	if got := prompt("我昨天是不是说让老王做kizuna"); !strings.Contains(got, "以前的聊天") || !strings.Contains(got, "小明：让老王来做 kizuna 的对接") {
		t.Errorf("应先找到昨天说的话：%s", got)
	} else if strings.Contains(got, "养了 kizuna 猫") {
		t.Error("要求被忘记的人以前说的话不应出现")
	}
	if got := prompt("我昨天是不是说要去爬山"); strings.Contains(got, "<以前的聊天>") || !strings.Contains(got, "没有找到与这句话有关") {
		t.Errorf("没有时应说明：%s", got)
	}
	if got := prompt("晚上吃什么"); strings.Contains(got, "更早的聊天记录") {
		t.Error("没有问旧事时不用查")
	}

	zone, err := time.LoadLocation("Asia/Shanghai") // 日期按站点时区算
	if err != nil {
		t.Fatal(err)
	}
	day := time.Now().In(zone).AddDate(0, 0, -1).Format(time.DateOnly)
	r.model.script(reply{tools: []toolUse{{"mofu_room_history", `{"query":"对接","person":"小明","date":"` + day + `"}`}}}, reply{text: "让老王做"})
	r.say("小明", "@Mofu 谁负责来着", mention)
	if m := r.next(); m.Text != "让老王做" || !strings.Contains(r.model.lastMessages(), "小明：让老王来做 kizuna 的对接") {
		t.Fatalf("应能自己翻聊天记录：%+v", m)
	}

	rooms, err := r.app.Chat.Rooms(t.Context(), r.siteID)
	if err != nil {
		t.Fatal(err)
	}
	room := rooms[0]
	room.Remember = false
	if _, err := r.app.Chat.SaveRoom(t.Context(), r.siteID, room); err != nil {
		t.Fatal(err)
	}
	if got := prompt("我昨天是不是说让老王做kizuna"); strings.Contains(got, "以前的聊天") {
		t.Error("关闭“记住聊过的事”后不应翻旧消息")
	}
}

// TestCommandWithoutSlash @ 它只写命令名称时同样执行。
func TestCommandWithoutSlash(t *testing.T) {
	r := newChatRoom(t)
	r.app.Updates.Own = []protocol.Release{release("0.9.0", time.Now(), "会查更新日志")}
	r.say("小明", "@Mofu 更新日志", mention)
	if m := r.next(); !strings.Contains(m.Text, "· 会查更新日志") {
		t.Fatalf("应直接发出更新日志：%+v", m)
	}

	r.model.script(reply{text: "本鱼刚把更新日志翻出来了"}, reply{text: "没翻到"})
	r.say("小明", "@Mofu 更新日志翻一下呗", mention)
	if m := r.next(); m.Text != "没翻到" {
		t.Fatalf("没有发出时不能说已经翻出来：%+v", m)
	}
}
