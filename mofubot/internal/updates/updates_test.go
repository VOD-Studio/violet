package updates

import (
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot"
	"github.com/VOD-Studio/mofubot/protocol"
)

func TestOwnChangelog(t *testing.T) {
	list := Parse(mofubot.Changelog)
	if len(list) == 0 {
		t.Fatal("没有读出任何版本")
	}
	for i, r := range list {
		if err := r.Validate(); err != nil {
			t.Errorf("CHANGELOG.md 的 %q 格式不正确：%v", r.Version, err)
		}
		if i > 0 && !after(list[i-1].Version, r.Version) {
			t.Errorf("CHANGELOG.md 的 %s 应比后面的 %s 新", list[i-1].Version, r.Version)
		}
	}
}

func TestVersionComesFromTheChangelog(t *testing.T) {
	if got, want := mofubot.Version(), Parse(mofubot.Changelog)[0].Version; got == "" || got != want {
		t.Errorf("版本号是 %q，更新日志最上面的是 %q", got, want)
	}
}

func TestAfter(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{{"0.1.10", "0.1.9", true}, {"0.2.0", "0.1.9", true}, {"v1.0.0", "0.9.9", true}, {"0.1.3", "0.1.3", false}, {"0.1.2", "0.1.3", false}, {"0.1.3", "0", true}} {
		if after(c.a, c.b) != c.want {
			t.Errorf("after(%q, %q) 应为 %v", c.a, c.b, c.want)
		}
	}
}

func TestDescribe(t *testing.T) {
	list := []protocol.Release{
		{Version: "1.2.0", Sections: []protocol.ReleaseSection{{Title: "新增", Changes: []string{"甲", "乙"}}}},
		{Version: "1.1.0", Sections: []protocol.ReleaseSection{{Title: "修复", Changes: []string{"丙"}}, {Title: "新增", Changes: []string{"乙", "丁"}}}},
	}
	want := "花店 1.2.0（和前面 1 个版本）\n新增\n· 甲\n· 乙\n· 还有 1 项\n修复\n· 丙\n详细：https://a.example/log"
	if got := describe("花店", list, 2, 10, "https://a.example/log"); got != want {
		t.Errorf("得到：\n%s", got)
	}
	want = "花店 1.2.0（和前面 1 个版本）\n新增\n· 甲\n· 乙\n· 还有 1 项\n其他变化还有 1 项"
	if got := describe("花店", list, 5, 2, ""); got != want {
		t.Errorf("超出总数时得到：\n%s", got)
	}
	long := []protocol.Release{{Version: "1", Sections: []protocol.ReleaseSection{{Title: "新增", Changes: []string{strings.Repeat("长", 300)}}}}}
	if got := describe("花店", long, 2, 10, ""); !strings.HasSuffix(got, "长…") {
		t.Errorf("过长的一条应截短：%s", got)
	}
}
