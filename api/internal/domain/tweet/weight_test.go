package tweet

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestWeightedLength(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  int
	}{
		{"空串与空白", "   \n\t  ", 0},
		{"纯 ASCII", "hello world", 11},
		{"纯中文按 2 计重", "你好世界", 8},
		{"中英混排", "Hello 世界", 10},
		{"首尾空白先 trim", "  abc  ", 3},
		{"短链接固定计 23", "https://rua.plus/", 23},
		{"超长链接依然固定计 23", "https://example.com/" + strings.Repeat("a", 200) + "?q=1&foo=bar", 23},
		{"文字加链接", "看这个 https://example.com/" + strings.Repeat("x", 120), 6 + 1 + 23},
		{"自定义表情占位符计 2", "哈哈 [大笑:550e8400-e29b-41d4-a716-446655440000]!", 4 + 1 + 2 + 1},
		{"多个自定义表情不虚占字数", "[a:550e8400-e29b-41d4-a716-446655440000][b:550e8400-e29b-41d4-a716-446655440001]", 4},
		{"ZWJ 复合 Emoji 计 2", "👨‍👩‍👧‍👦", 2},
		{"带肤色与医疗符号的 ZWJ Emoji 计 2", "👩🏽‍⚕️", 2},
		{"英格兰旗帜标签序列计 2", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", 2},
		{"普通拉丁文本中的 ZWJ 不折叠", "a\u200db", 3},
		{"普通中文文本中的 ZWJ 不折叠", "中\u200d文", 5},
		{"Emoji 后接 ZWJ 与普通字符不折叠", "😀\u200da", 4},
		{"独立变体选择符计入权重", "\ufe0f\ufe0f\ufe0f", 6},
		{"独立肤色修饰符计入权重", "🏽🏽", 4},
		{"独立标签字符计入权重", "\U000e0067\U000e0062", 4},
		{"Emoji 后重复变体选择符仅免计首个", "❤️\ufe0f\ufe0f", 6},
		{"普通字符后变体选择符计入权重", "a\ufe0f", 3},
		{"肤色 Emoji 计 2", "👍🏽", 2},
		{"国旗双码点计 2", "🇯🇵", 2},
		{"带变体选择符的爱心计 2", "❤️", 2},
		{"140 个汉字恰好等于标准 280", strings.Repeat("推", 140), StandardWeightedLength},
		{"280 个 ASCII 恰好等于标准 280", strings.Repeat("a", 280), StandardWeightedLength},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			assert.Equal(t, c.want, WeightedLength(c.input))
		})
	}
}
