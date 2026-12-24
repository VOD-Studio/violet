package voice

import "testing"

func TestAsk(t *testing.T) {
	for text, want := range map[string]bool{
		"唱首歌": true, "发语音，唱首歌": true, "唱一首抖音最近最火的": true, "你来唱首 来杯好茶摇一摇": true, "快唱": true, "读这段给我听": true, "想听听你的声音": true,
		"这首歌谁唱的": false, "唱得真好": false, "语音通话怎么开": false, "（发了语音）": false, "今天听了演唱会": false,
	} {
		if got := ask.MatchString(text); got != want {
			t.Errorf("%s：得到 %v", text, got)
		}
	}
}
