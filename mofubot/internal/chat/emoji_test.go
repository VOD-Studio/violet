package chat

import "testing"

func TestDropUnknownEmojis(t *testing.T) {
	emojis := []string{"[doge]", "[笑哭]", "[默认_端详]"}
	for in, want := range map[string]string{
		"好耶[doge][大笑]":                  "好耶[doge]",
		"[回复 2][笑哭]真的假的":                "[回复 2][笑哭]真的假的",
		"看[这篇](https://a.example/)[狗头]": "看[这篇](https://a.example/)",
		"[沉默]":          "[沉默]",
		"［默认_端详］没有六十输出": "[默认_端详]没有六十输出",
		"【笑哭】［doge]":    "[笑哭][doge]",
		"［图片］【公告】照旧":    "［图片］【公告】照旧",
		"用 `a[0]` 取值":   "用 `a[0]` 取值",
	} {
		if got := dropUnknownEmojis(in, emojis); got != want {
			t.Errorf("%q 得到 %q，应为 %q", in, got, want)
		}
	}
	for _, none := range [][]string{nil, {":doge:"}} {
		if got := dropUnknownEmojis("[大笑]", none); got != "[大笑]" {
			t.Errorf("网站不用这种写法时不应改动：%q", got)
		}
	}
}
