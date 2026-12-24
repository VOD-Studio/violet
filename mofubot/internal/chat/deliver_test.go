package chat

import (
	"testing"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/settings"
)

// 没有连上任何平台时，什么都送不出去。
func TestDeliverReportsUnsentAttachments(t *testing.T) {
	for name, said := range map[string]assistant.Spoken{
		"文字": {Text: "你好"},
		"图片": {Pictures: []string{"data:image/png;base64,AA=="}},
		"表情": {Sticker: "data:image/png;base64,AA=="},
	} {
		got, err := (&Service{}).deliver(t.Context(), "s", Room{ID: ExternalPrefix + "r"}, settings.Chat{}, transcript{}, said, called, 0, 0, nil)
		if err != nil || got != away {
			t.Errorf("%s 没有送出时应算作没说成：%v %v", name, got, err)
		}
	}
}
