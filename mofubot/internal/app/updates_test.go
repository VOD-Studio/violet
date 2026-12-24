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
	r.app.Updates.Own = []protocol.Release{release("0.9.0", now, "会查更新日志")}
	r.publish(release("1.0.0", now.Add(-time.Hour), "旧的"), release("1.1.0", now, "多肉专区"))

	id := r.say("小明", "/changelog", nil)
	if m := r.next(); m.ReplyTo != id || !strings.Contains(m.Text, "1.1.0\n新增\n· 多肉专区\n详细：http") || !strings.Contains(m.Text, "/changelog") || !strings.Contains(m.Text, "MofuBot 0.9.0") || strings.Contains(m.Text, "旧的") {
		t.Fatalf("应列出两边的最新版本：%+v", m)
	}
	r.say("小明", "/changelog v1.0.0", nil)
	if m := r.next(); !strings.Contains(m.Text, "旧的") || strings.Contains(m.Text, "多肉专区") {
		t.Fatalf("应只说指定的版本：%+v", m)
	}
	r.say("小明", "/changelog 9.9.9", nil)
	if m := r.next(); m.Text != "没有找到这个版本" {
		t.Fatalf("应说明没有：%+v", m)
	}

	r.model.script(reply{tools: []toolUse{{"mofu_changelog", `{}`}}}, reply{text: "多了多肉专区"})
	r.say("小明", "@Mofu 最近更新了什么", mention)
	if m := r.next(); m.Text != "多了多肉专区" || !strings.Contains(r.model.lastMessages(), "旧的") {
		t.Fatalf("应看过最近的版本再回答：%+v", m)
	}
	r.model.script(reply{tools: []toolUse{{"mofu_changelog", `{"send":true}`}}}, reply{text: "发啦"})
	r.say("小明", "@Mofu 把更新日志发出来", mention)
	if m := r.next(); !strings.Contains(m.Text, "· 多肉专区") {
		t.Fatalf("应原样发出更新日志：%+v", m)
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
	r.app.Updates.Settle = time.Nanosecond
	base := time.Now().Add(-time.Hour)
	r.app.Updates.Own = []protocol.Release{release("0.9.0", base, "以前的变化")}
	r.publish(release("1.0.0", base, "旧的"))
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

	// 两个版本和 MofuBot 自己的更新合成一条。
	r.app.Updates.Own = append([]protocol.Release{release("0.10.0", base, "新本领")}, r.app.Updates.Own...)
	r.publish(release("1.2.0", base.Add(2*time.Minute), "丙"), release("1.1.0", base.Add(time.Minute), "乙"), release("1.0.0", base, "旧的"))
	r.tick()
	if m := r.next(); !strings.HasPrefix(m.Text, "更新好啦！") || !strings.Contains(m.Text, "1.2.0（和前面 1 个版本）\n新增\n· 丙\n· 乙\n") || !strings.Contains(m.Text, "MofuBot 0.10.0\n新增\n· 新本领") || strings.Contains(m.Text, "旧的") || strings.Contains(m.Text, "以前的变化") {
		t.Fatalf("应只说新的：%+v", m)
	}
	r.tick()
	// 回退到旧版本时不说。
	r.publish(release("1.1.0", base.Add(time.Minute), "乙"), release("1.0.0", base, "旧的"))
	r.tick()
	r.quiet()

	// 安静时留到恢复之后。
	announce(true, func(v *chat.Room) { v.PausedUntil = time.Now().Add(time.Hour) })
	r.publish(release("1.3.0", base.Add(3*time.Minute), "丁"))
	r.tick()
	r.quiet()
	announce(true, nil)
	r.tick()
	if m := r.next(); !strings.Contains(m.Text, "· 丁") {
		t.Fatalf("恢复后应补上：%+v", m)
	}

	// 关掉期间的更新不补说。
	announce(false, nil)
	r.publish(release("1.4.0", base.Add(4*time.Minute), "戊"))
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
	names := func() string {
		r.model.script(reply{text: "你好"})
		r.guest("a").say("", "最近更新了什么", nil)
		return r.model.lastMessages()
	}
	if strings.Contains(names(), "mofu_changelog") {
		t.Error("网站没有登记版本时不应提供")
	}
	r.publish(release("1.0.0", time.Now(), "多肉专区"))
	if !strings.Contains(names(), "mofu_changelog") {
		t.Error("登记之后应提供")
	}
}
