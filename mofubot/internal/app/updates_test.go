package app

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/protocol"
)

func release(version string, at time.Time, changes ...string) protocol.Release {
	return protocol.Release{Version: version, PublishedAt: at, URL: "/changelog", Sections: []protocol.ReleaseSection{{Title: "新增", Changes: changes}}}
}

func (r *chatRoom) publish(list ...protocol.Release) {
	r.t.Helper()
	if err := r.client.SetReleases(r.t.Context(), list...); err != nil {
		r.t.Fatal(err)
	}
}

func (r *chatRoom) tick() {
	r.t.Helper()
	if err := r.app.Updates.Tick(r.t.Context()); err != nil {
		r.t.Fatal(err)
	}
}

func TestChangelogIsAnsweredInTheRoom(t *testing.T) {
	r := newChatRoom(t)
	now := time.Now()
	r.app.Updates.Own = []protocol.Release{release("0.9.0", now, "会查更新日志"), release("0.8.0", now, "旧本领")}
	r.publish(release("1.0.0", now.Add(-time.Hour), "旧的"), release("1.1.0", now, "多肉专区"))

	id := r.say("小明", "/changelog", nil)
	if m := r.next(); m.ReplyTo != id || !strings.Contains(m.Text, "MofuBot 0.9.0\n新增\n· 会查更新日志") || strings.Contains(m.Text, "旧本领") || strings.Contains(m.Text, "多肉专区") {
		t.Fatalf("应只列出自己的最新版本，不带网站的：%+v", m)
	}
	r.say("小明", "/changelog v0.8.0", nil)
	if m := r.next(); !strings.Contains(m.Text, "旧本领") || strings.Contains(m.Text, "会查更新日志") {
		t.Fatalf("应只说指定的版本：%+v", m)
	}
	r.say("小明", "/changelog 1.1.0", nil)
	if m := r.next(); m.Text != "没有找到这个版本" {
		t.Fatalf("网站的版本不算自己的：%+v", m)
	}

	r.model.script(reply{tools: []toolUse{{"mofu_changelog", `{}`}}}, reply{text: "会查更新日志了"})
	r.say("小明", "@Mofu 最近更新了什么", mention)
	if m := r.next(); m.Text != "会查更新日志了" || !strings.Contains(r.model.lastMessages(), "旧本领") || strings.Contains(r.model.lastMessages(), "多肉专区") {
		t.Fatalf("应看过自己最近的版本再回答：%+v", m)
	}
	r.model.script(reply{tools: []toolUse{{"mofu_changelog", `{"site":true}`}}}, reply{text: "多了多肉专区"})
	r.say("小明", "@Mofu 网站最近更新了什么", mention)
	if m := r.next(); m.Text != "多了多肉专区" || !strings.Contains(r.model.lastMessages(), "1.1.0\\n新增\\n· 多肉专区\\n详细：http") {
		t.Fatalf("明确问网站时应查网站的：%+v", m)
	}
	r.model.script(reply{tools: []toolUse{{"mofu_changelog", `{"send":true}`}}}, reply{text: "发啦"})
	r.say("小明", "@Mofu 把更新日志发出来", mention)
	if m := r.next(); !strings.Contains(m.Text, "· 会查更新日志") || strings.Contains(m.Text, "多肉专区") {
		t.Fatalf("应原样发出自己的更新日志：%+v", m)
	}
	if m := r.next(); m.Text != "发啦" {
		t.Fatalf("然后再回答：%+v", m)
	}

	if err := r.client.SetReleases(t.Context(), protocol.Release{Version: "1"}); err == nil {
		t.Error("不完整的版本不应接受")
	}
}

func TestUpdatesAreAnnouncedOnce(t *testing.T) {
	r := newChatRoom(t)
	now := time.Now()
	upgrade := func(version, change string) {
		r.app.Updates.Own = append([]protocol.Release{release(version, now, change)}, r.app.Updates.Own...)
	}
	upgrade("0.9.0", "以前的变化")
	r.say("小明", "大家好", nil)
	r.tick()
	r.quiet() // 默认不发

	announce := func(on bool, change func(*chat.Room)) {
		t.Helper()
		v := chat.Room{ID: "r1", Announce: on}
		if change != nil {
			change(&v)
		}
		if _, err := r.app.Chat.SaveRoom(t.Context(), r.siteID, v); err != nil {
			t.Fatal(err)
		}
	}
	announce(true, nil)
	r.tick()
	r.tick()
	r.quiet() // 打开之前的不说

	// 网站自己更新时不说。
	r.publish(release("1.0.0", now, "多肉专区"))
	r.tick()
	r.quiet()

	// 连着更新的几个版本合成一条。
	upgrade("0.10.0", "乙")
	upgrade("0.11.0", "丙")
	r.tick()
	if m := r.next(); !strings.HasPrefix(m.Text, "更新好啦！\n\nMofuBot 0.11.0（和前面 1 个版本）\n新增\n· 丙\n· 乙") || strings.Contains(m.Text, "以前的变化") || strings.Contains(m.Text, "多肉专区") {
		t.Fatalf("应只说自己新的变化：%+v", m)
	}
	r.tick()
	// 回退到旧版本时不说。
	latest := r.app.Updates.Own
	r.app.Updates.Own = latest[1:]
	r.tick()
	r.quiet()
	r.app.Updates.Own = latest

	// 安静时留到恢复之后。
	announce(true, func(v *chat.Room) { v.PausedUntil = time.Now().Add(time.Hour) })
	upgrade("0.12.0", "丁")
	r.tick()
	r.quiet()
	announce(true, nil)
	r.tick()
	if m := r.next(); !strings.Contains(m.Text, "· 丁") {
		t.Fatalf("恢复后应补上：%+v", m)
	}

	// 关掉期间的更新不补说。
	announce(false, nil)
	upgrade("0.13.0", "戊")
	r.tick()
	announce(true, nil)
	r.tick()
	r.tick()
	r.quiet()

	var out struct {
		Rooms []chat.Room `json:"rooms"`
	}
	if code := r.admin("GET", "sites/"+r.siteID+"/rooms", nil, &out); code != http.StatusOK || len(out.Rooms) != 1 || !out.Rooms[0].Announce {
		t.Errorf("后台应显示开关：%d %+v", code, out)
	}
}

func TestVisitorsOnlySeeTheChangelogOfTheSite(t *testing.T) {
	r := newChatRoom(t)
	ask := func(replies ...reply) string {
		r.model.script(replies...)
		r.guest("a").say("", "最近更新了什么", nil)
		return r.model.lastMessages()
	}
	if strings.Contains(ask(reply{text: "你好"}), "mofu_changelog") {
		t.Error("网站没有登记版本时不应提供")
	}
	r.publish(release("1.0.0", time.Now(), "多肉专区"))
	if got := ask(reply{tools: []toolUse{{"mofu_changelog", `{}`}}}, reply{text: "多了多肉专区"}); !strings.Contains(got, "· 多肉专区") || strings.Contains(got, "MofuBot 0.") {
		t.Error("登记之后应能查到网站的，不带 MofuBot 的")
	}
}
