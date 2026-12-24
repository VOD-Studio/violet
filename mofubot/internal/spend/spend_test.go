package spend

import (
	"testing"

	"github.com/VOD-Studio/mofubot/internal/assistant"
)

func TestOthersAreToldItIsUnknown(t *testing.T) {
	s := &Service{}
	for text, want := range map[string]bool{
		"还剩多少积分": true, "你余额多少": true, "这个月花了多少钱": true, "用了多少 token": true, "How many credits are left": true,
		"今天天气怎么样": false, "怎么赚积分": false,
	} {
		if got := s.Context(t.Context(), assistant.Scope{Text: text}) != ""; got != want {
			t.Errorf("%q：%v", text, got)
		}
		if s.Context(t.Context(), assistant.Scope{Text: text, Admin: true}) != "" {
			t.Errorf("%q：管理员有工具可用，不用提醒", text)
		}
	}
}
