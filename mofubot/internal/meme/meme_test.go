package meme

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestLibraryIsWellFormed(t *testing.T) {
	seen := map[string]string{}
	for i, line := range strings.Split(library, "\n") {
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.Split(line, " :: ")
		if len(parts) != 3 || strings.TrimSpace(parts[1]) == "" || strings.TrimSpace(parts[2]) == "" {
			t.Errorf("第 %d 行格式不对：%s", i+1, line)
			continue
		}
		if utf8.RuneCountInString(parts[1]+parts[2]) > 160 {
			t.Errorf("第 %d 行太长", i+1)
		}
		for name := range strings.SplitSeq(parts[0], "|") {
			key := squash(name)
			if key == "" && name != "🤡" {
				t.Errorf("第 %d 行有空的名字", i+1)
			}
			if first, ok := seen[key]; ok && first != parts[0] {
				t.Errorf("%s 同时写在两条里：%s、%s", name, first, parts[0])
			}
			seen[key] = parts[0]
			if utf8.RuneCountInString(key) == 1 && !strings.HasPrefix(name, "=") {
				t.Errorf("%s 只有一个字，要整句才算", name)
			}
		}
	}
	if len(entries()) < 300 {
		t.Fatalf("只读到 %d 条", len(entries()))
	}
}

func TestFind(t *testing.T) {
	for _, c := range []struct{ text, want string }{
		{"@小满 你只是怕了", "你只是怕了"},
		{"你说得对,但是原神是一款", "你说得对，但是"},
		{"这个 YYDS！", "yyds"},
		{"奇变偶不变", "奇变偶不变"},
		{"草", "草"},
		{"包的", "包的"},
		// 平常说话不算。
		{"割草机坏了", ""},
		{"红包的封面", ""},
		{"快递寄了吗", ""},
		{"analysis paralysis", ""},
		{"今天天气不错，出去走走", ""},
		{"帮我翻译翻译这段英文", ""},
	} {
		got := ""
		if found := Find(c.text); len(found) > 0 {
			got = found[0].Name
		}
		if got != c.want {
			t.Errorf("%q 认成了 %q，应为 %q", c.text, got, c.want)
		}
	}
	if n := len(Find("yyds awsl xswl nsdd zqsg gkd")); n != maxFound {
		t.Errorf("最多认出 %d 个，得到 %d", maxFound, n)
	}
}

func TestNamed(t *testing.T) {
	if m, ok := Named("「永远的神」"); !ok || m.Name != "yyds" {
		t.Errorf("别名没有找到：%v", m)
	}
	if _, ok := Named("没有这个梗"); ok {
		t.Error("不应找到")
	}
	if _, ok := Named("？"); ok {
		t.Error("只有标点时不应找到")
	}
}

func TestNote(t *testing.T) {
	if got := Note("你只是怕了"); !strings.Contains(got, "你只是怕了：") || !strings.Contains(got, "可以这样接：") {
		t.Errorf("说明不完整：%s", got)
	}
	if got := Note("今晚吃什么"); got != "" {
		t.Errorf("没有梗时不应说明：%s", got)
	}
}
