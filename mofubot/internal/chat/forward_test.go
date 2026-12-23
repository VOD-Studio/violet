package chat

import (
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/protocol"
)

func TestWithForward(t *testing.T) {
	one := withForward(protocol.ChatMessage{Text: "你看", Forward: []protocol.ForwardedMessage{{Name: "小\n红", Text: "明天停水"}}})
	if one.Text != "［转发自 小 红］明天停水\n你看" {
		t.Errorf("单条转发：%q", one.Text)
	}
	wrap := func(inner ...protocol.ForwardedMessage) protocol.ForwardedMessage {
		return protocol.ForwardedMessage{Name: "丙", Forward: append(inner, protocol.ForwardedMessage{Name: "乙", Text: "哈"})}
	}
	deep := wrap(wrap(wrap(protocol.ForwardedMessage{Name: "丁", Text: "太深了"})))
	many := withForward(protocol.ChatMessage{Images: []string{"a"}, Forward: []protocol.ForwardedMessage{deep, {Name: "乙", Text: "哈"}, {Text: "一\n二", Images: []string{"b"}}}})
	if !strings.HasPrefix(many.Text, "［转发的聊天记录，共 3 条］\n· 丙：\n  ［转发的聊天记录，共 2 条］") || !strings.Contains(many.Text, "· 某人：一\n  二［图片 1 张］") || strings.Contains(many.Text, "太深了") || strings.Join(many.Images, "") != "ab" {
		t.Errorf("聊天记录：%s %v", many.Text, many.Images)
	}
	long := withForward(protocol.ChatMessage{Text: "尾", Forward: []protocol.ForwardedMessage{{Text: strings.Repeat("长", maxText)}}})
	if n := len([]rune(long.Text)); n > maxText || !strings.HasSuffix(long.Text, "…\n尾") {
		t.Errorf("应截短转发的内容并保留自己的话：%d", n)
	}
	own := strings.Repeat("话", maxText)
	if full := withForward(protocol.ChatMessage{Text: own, Forward: long.Forward}); !strings.HasSuffix(full.Text, own) {
		t.Error("自己的话写满时也应保留")
	}
}
