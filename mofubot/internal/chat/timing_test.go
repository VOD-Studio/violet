package chat

import (
	"math"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/protocol"
)

// 固定的群聊片段，逐条对照该不该回应。修改时机规则时先看这里哪些结果变了。
func TestNotice(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	config := settings.Default().Chat
	config.BlockedWords = []string{"抽奖"}
	names := []string{"Mofu", "毛茸茸"}
	person := protocol.ChatSender{ID: "1", Name: "小明"}
	for _, c := range []struct {
		name          string
		quiet, listen attention
		message       protocol.ChatMessage
	}{
		{"被 @", called, called, protocol.ChatMessage{Sender: person, Text: "@Mofu 在吗", Mentioned: true}},
		{"闲聊", ignore, overheard, protocol.ChatMessage{Sender: person, Text: "今天好冷"}},
		{"提到名字", ignore, called, protocol.ChatMessage{Sender: person, Text: "mofu 知道吗"}},
		{"提到中文别名", ignore, called, protocol.ChatMessage{Sender: person, Text: "问问毛茸茸吧"}},
		{"名字只是单词的一部分", ignore, overheard, protocol.ChatMessage{Sender: person, Text: "mofumofu2 是什么"}},
		{"自动账号 @ 它", ignore, ignore, protocol.ChatMessage{Sender: protocol.ChatSender{ID: "2", Automated: true}, Text: "@Mofu 你好", Mentioned: true}},
		{"自己的发言", ignore, ignore, protocol.ChatMessage{Sender: protocol.ChatSender{ID: "3", Self: true}, Text: "我是 Mofu"}},
		{"含屏蔽词", ignore, ignore, protocol.ChatMessage{Sender: person, Text: "@Mofu 帮我抽奖", Mentioned: true}},
	} {
		t.Run(c.name, func(t *testing.T) {
			if got := notice(Room{}, c.message, false, names, config, now); got != c.quiet {
				t.Errorf("未旁听时为 %d，应为 %d", got, c.quiet)
			}
			if got := notice(Room{Listen: true}, c.message, false, names, config, now); got != c.listen {
				t.Errorf("旁听时为 %d，应为 %d", got, c.listen)
			}
			if got := notice(Room{Listen: true, PausedUntil: now.Add(time.Minute)}, c.message, true, names, config, now); got != ignore {
				t.Errorf("暂停时不应回应：%d", got)
			}
		})
	}
	if got := notice(Room{Direct: true}, protocol.ChatMessage{Sender: person, Text: "你好"}, false, names, config, now); got != called {
		t.Errorf("私聊总要回应：%d", got)
	}
}

func TestChance(t *testing.T) {
	for _, c := range []struct {
		frequency      float64
		unseen, silent int
		want           float64
	}{{0, 9, 0, 0}, {1, 1, 0, 1}, {0.5, 1, 0, 0.5}, {0.5, 2, 0, 0.75}, {0.6, 1, 4, 0.2}, {0.6, 1, 100, 0.2}} {
		if got := chance(c.frequency, c.unseen, c.silent); math.Abs(got-c.want) > 1e-9 {
			t.Errorf("chance(%v, %d, %d) = %v，应为 %v", c.frequency, c.unseen, c.silent, got, c.want)
		}
	}
	night := settings.Chat{Periods: []settings.Period{{From: "23:00", To: "07:00", Factor: 0}, {From: "20:00", To: "23:00", Factor: 2}}}
	for clock, want := range map[string]float64{"02:00": 0, "23:30": 0, "07:00": 0.3, "21:00": 0.6} {
		at, _ := time.Parse("15:04", clock)
		if got := night.FrequencyAt(0.3, at); got != want {
			t.Errorf("%s 的积极程度为 %v，应为 %v", clock, got, want)
		}
	}
}

func TestFocus(t *testing.T) {
	for _, c := range []struct {
		since  time.Duration
		silent int
		want   float64
	}{{0, 0, 1}, {time.Minute, 0, 1}, {2 * time.Minute, 0, 0.5}, {3 * time.Minute, 0, 0}, {time.Hour, 0, 0}, {0, 2, 0}} {
		if got := focus(c.since, engagedFor, c.silent); math.Abs(got-c.want) > 1e-9 {
			t.Errorf("开口 %s 后的注意力为 %v，应为 %v", c.since, got, c.want)
		}
	}
	for _, c := range []struct{ chance, here, elsewhere, want float64 }{{0.5, 0, 0, 0.5}, {0.5, 1, 1, 1}, {0.5, 0, 1, 0.2}, {0, 0, 1, 0}} {
		if got := interest(c.chance, c.here, c.elsewhere); math.Abs(got-c.want) > 1e-9 {
			t.Errorf("interest(%v, %v, %v) = %v，应为 %v", c.chance, c.here, c.elsewhere, got, c.want)
		}
	}
}

func TestExpress(t *testing.T) {
	tr := newTranscript([]Message{
		{ID: "a", Sender: protocol.ChatSender{ID: "u1", Name: "小明"}, Text: "吃什么"},
		{ID: "b", Sender: protocol.ChatSender{ID: "u2", Name: "小明明"}, Text: "火锅", ReplyTo: "a"},
	}, time.UTC, time.Time{})
	if !strings.Contains(tr.text, "小明明（回复 1）：火锅") {
		t.Errorf("聊天记录没有标出引用：%s", tr.text)
	}
	for _, c := range []struct {
		name, in string
		want     []segment
	}{
		{"沉默", silence, nil},
		{"引用与分段", "［回复 2］火锅好啊\n\n算我一个", []segment{{"火锅好啊", "b"}, {"算我一个", ""}}},
		{"引用不存在的消息", "[回复 9] 好", []segment{{"好", ""}}},
		{"@ 较长的名字", "@小明明 走", []segment{{"<@u2> 走", ""}}},
		{"按句子分开", "这个我知道呀！在归档页里能找到。", []segment{{"这个我知道呀！", ""}, {"在归档页里能找到", ""}}},
		{"括号里不分开", "好耶好耶好耶（＾。＾）我们走吧", []segment{{"好耶好耶好耶（＾。＾）我们走吧", ""}}},
		{"代码不分开", "```\na\nb\n```", []segment{{"```\na\nb\n```", ""}}},
		{"过多的段落合并", "一一\n二二\n三三\n四四\n五五", []segment{{"一一", ""}, {"二二", ""}, {"三三", ""}, {"四四\n五五", ""}}},
	} {
		if got := tr.express(c.in, true); !slices.Equal(got, c.want) {
			t.Errorf("%s：得到 %q，应为 %q", c.name, got, c.want)
		}
	}
	if got := tr.express("一句。两句\n三句", false); len(got) != 1 {
		t.Errorf("关闭分段后应只有一条：%q", got)
	}
	if changed, right := typo("我在家"); changed != "我再家" || right != "在" {
		t.Errorf("错字为 %q（%q）", changed, right)
	}
	if changed, _ := typo("看 https://a.example/在"); changed != "看 https://a.example/在" {
		t.Errorf("不能改动链接：%q", changed)
	}
}
