package draw

import "testing"

func TestAsk(t *testing.T) {
	for text, want := range map[string]bool{
		"画出你的样子发在群里": true, "赶紧画，你画图了吗": true, "再画一只": true, "帮我画只猫": true, "生成一张图": true,
		"这画真好看": false, "谁画的": false, "昨天去看了画展": false,
	} {
		if got := ask.MatchString(text); got != want {
			t.Errorf("%s：得到 %v", text, got)
		}
	}
}
