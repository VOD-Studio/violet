package app

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/journal"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/protocol"
)

func TestDiary(t *testing.T) {
	h := newHarness(t)
	p := h.withPublisher()
	config := settings.Default()
	config.Chat.BlockedWords = []string{"禁词"}
	if err := h.app.Assistant.Settings.Save(t.Context(), h.siteID, config); err != nil {
		t.Fatal(err)
	}
	day := time.Date(2026, 5, 1, 22, 0, 0, 0, config.Location())
	now := day
	h.app.Journal.Now = func() time.Time { return now }
	tick := func() {
		t.Helper()
		if err := h.app.Journal.Tick(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	status := func(want string) {
		t.Helper()
		list, err := h.app.Journal.Entries(t.Context(), h.siteID, 1)
		if err != nil || len(list) == 0 || list[0].Status != want {
			t.Fatalf("状态应为 %s：%+v %v", want, list, err)
		}
	}
	note := func(text string) reply { return reply{tools: []toolUse{{"post_note", `{"content":"` + text + `"}`}}} }

	tick()
	if h.model.count() != 0 {
		t.Fatal("没到时间不应写")
	}
	// 含有屏蔽词的内容不会发布，过一会儿再试。
	now = day.Add(31 * time.Minute)
	h.model.script(note("禁词"), reply{text: "算了"})
	tick()
	status("failed")
	tick()
	if len(p.list()) != 0 || h.model.count() != 2 {
		t.Fatalf("不应立即重试：%v", p.list())
	}
	// 网站拒绝后可以改过再发，成功后不会发第二篇。
	now = now.Add(11 * time.Minute)
	p.fail = &protocol.Error{Code: "invalid", Message: "太长了"}
	h.model.script(note("太长"), note("今天下雨"), note("又一篇"), reply{text: "好了"})
	tick()
	status("done")
	tick()
	if got := p.list(); len(got) != 1 || got[0] != `post_note{"content":"今天下雨"}` {
		t.Fatalf("应只发布一篇日记：%v", got)
	}
	// 第二天能看到写过的内容，超过补写时间后不再写。
	now = day.Add(24*time.Hour + 40*time.Minute)
	h.model.script(reply{text: "[不写]"})
	tick()
	status("skipped")
	if !strings.Contains(h.model.lastMessages(), "今天下雨") {
		t.Fatal("应看到之前写过的内容")
	}
	now = day.Add(52 * time.Hour)
	h.model.script()
	tick()
	if h.model.count() != 0 {
		t.Fatal("错过太久不应补写")
	}

	// 动态按数量分布在白天，默认不发。
	config.Journal.Diary, config.Journal.Moments = false, 2
	if err := h.app.Assistant.Settings.Save(t.Context(), h.siteID, config); err != nil {
		t.Fatal(err)
	}
	moment := reply{tools: []toolUse{{"post_moment", `{"content":"喝水"}`}}}
	h.model.script(moment, reply{text: "好了"}, moment, reply{text: "好了"})
	for now = day.AddDate(0, 0, 5).Truncate(24 * time.Hour); now.Before(day.AddDate(0, 0, 6)); now = now.Add(30 * time.Minute) {
		if now.In(config.Location()).Day() == 6 {
			tick()
		}
	}
	if got := p.list(); len(got) != 3 || !strings.HasPrefix(got[2], "post_moment") {
		t.Fatalf("应发两条动态：%v", got)
	}

	h.model.script(note("手动"), reply{text: "好了"})
	if err := h.app.Journal.WriteNow(t.Context(), h.siteID, journal.Diary); err != nil {
		t.Fatal(err)
	}
	h.eventually("手动写一篇", func() bool { return len(p.list()) == 4 })
	h.eventually("保存记录", func() bool {
		list, _ := h.app.Journal.Entries(t.Context(), h.siteID, 1)
		return len(list) == 1 && list[0].Status == "done"
	})

	// 指定的功能停用后不发布，也不换成别的功能。
	config.Journal.DiaryFunction, config.DisabledFunctions = "post_note", []string{"post_note"}
	if err := h.app.Assistant.Settings.Save(t.Context(), h.siteID, config); err != nil {
		t.Fatal(err)
	}
	if err := h.app.Journal.WriteNow(t.Context(), h.siteID, journal.Diary); !errors.Is(err, journal.ErrUnavailable) {
		t.Fatalf("应拒绝：%v", err)
	}
}
