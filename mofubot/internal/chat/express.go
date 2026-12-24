package chat

import (
	"fmt"
	mathrand "math/rand/v2"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// transcript 是交给模型的聊天记录。消息用序号代替编号，模型引用起来更可靠。
type transcript struct {
	messages []Message
	text     string
}

// newTranscript 写出聊天记录。since 是换成现在这个人设的时间，它在那之前说的话会注明。
func newTranscript(messages []Message, loc *time.Location, since time.Time) transcript {
	index := map[string]int{}
	var b strings.Builder
	for i, m := range messages {
		index[m.ID] = i + 1
		who := m.Sender.Name
		switch {
		case m.Sender.Self:
			who = "你"
			if m.SentAt.Before(since) {
				who += "（换人设之前）"
			}
		case m.Sender.Automated:
			who += "（自动账号）"
		}
		fmt.Fprintf(&b, "[%d] %s %s", i+1, m.SentAt.In(loc).Format("01-02 15:04"), who)
		if n := index[m.ReplyTo]; n > 0 {
			fmt.Fprintf(&b, "（回复 %d）", n)
		} else if m.Quote != "" {
			b.WriteString("（引用 " + clip(m.Quote, lineLimit) + "）")
		}
		limit := lineLimit
		if strings.HasPrefix(m.Text, forwardedMark) {
			limit = forwardLimit
		}
		b.WriteString("：" + clip(m.Text, limit))
		if m.Images != "" {
			b.WriteString("［图片：" + m.Images + "］")
		}
		b.WriteByte('\n')
	}
	return transcript{messages, b.String()}
}

func clip(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}

// segment 是要发出的一条消息。
type segment struct {
	text    string
	replyTo string
}

const maxSegments = 4

var quote = regexp.MustCompile(`^\s*[\[［【]回复\s*(\d+)[\]］】]\s*`)

// quoteMark 匹配写在句子中间的引用标记，这些不会变成引用，只能去掉。
var quoteMark = regexp.MustCompile(`\s*[\[［【]回复\s*\d+[\]］】]\s*`)

// silence 是模型决定不说话时的输出。
const silence = "[沉默]"

// voiceOnly 是模型发语音之后没有别的要说时的输出。
const voiceOnly = "[语音]"

// acted 匹配聊天记录里代替媒体的说明。模型会照着写，写了也发不出任何东西，只能去掉。
var acted = regexp.MustCompile(`\s*[（(](发送?了|分享了)(一?[张段条个])?(语音|图片|视频|文件|歌曲|推文)[^（()）]{0,60}[）)]`)

// express 把模型写的内容变成要发出的消息：解析引用与 @，并按说话习惯分段。
func (t transcript) express(text string, split bool) []segment {
	text = strings.TrimSpace(text)
	if text == "" || strings.Contains(text, silence) {
		return nil
	}
	replyTo := ""
	if m := quote.FindStringSubmatch(text); m != nil {
		if n, _ := strconv.Atoi(m[1]); n >= 1 && n <= len(t.messages) {
			replyTo = t.messages[n-1].ID
		}
		text = text[len(m[0]):]
	}
	text = acted.ReplaceAllString(text, "")
	parts := []string{text}
	if split {
		parts = splitText(text)
	}
	var out []segment
	for _, part := range parts {
		if part = strings.TrimSpace(quoteMark.ReplaceAllString(part, " ")); part != "" {
			out = append(out, segment{text: t.mention(part)})
		}
	}
	if fresh := slices.DeleteFunc(slices.Clone(out), func(v segment) bool { return t.repeated(v.text) }); len(fresh) > 0 {
		out = fresh
	}
	if len(out) > 0 {
		out[0].replyTo = replyTo
	}
	return out
}

// repeatedAfter 以上的话原样再说一遍才算重复，“好的”这样的短句不算。
const repeatedAfter = 6

// repeated 判断是不是它在这段聊天里说过的原话。
func (t transcript) repeated(text string) bool {
	return utf8.RuneCountInString(text) >= repeatedAfter && slices.ContainsFunc(t.messages, func(m Message) bool {
		return m.Sender.Self && strings.Contains(m.Text, text)
	})
}

// mention 把“@名字”换成协议中的写法，只识别聊天记录里出现过的人。
func (t transcript) mention(text string) string {
	names := map[string]string{}
	for _, m := range t.messages {
		if !m.Sender.Self && m.Sender.Name != "" {
			names[m.Sender.Name] = m.Sender.ID
		}
	}
	list := make([]string, 0, len(names))
	for name := range names {
		list = append(list, name)
	}
	// 长的名字优先，避免“小明明”被当成“小明”。
	slices.SortFunc(list, func(a, b string) int { return len(b) - len(a) })
	for _, name := range list {
		text = strings.ReplaceAll(text, "@"+name, "<@"+names[name]+">")
	}
	return text
}

// splitText 先按换行分段；短段落再按句子分开，更像随口说的话。
// 代码块、括号和颜文字内部不会断开。
func splitText(text string) []string {
	var paragraphs []string
	if strings.Contains(text, "```") {
		paragraphs = []string{text}
	} else {
		for _, line := range strings.Split(text, "\n") {
			if strings.TrimSpace(line) != "" {
				paragraphs = append(paragraphs, line)
			}
		}
	}
	if len(paragraphs) == 1 && utf8.RuneCountInString(text) <= 90 && !strings.Contains(text, "```") {
		paragraphs = sentences(text)
	}
	if len(paragraphs) > maxSegments {
		paragraphs = append(paragraphs[:maxSegments-1:maxSegments-1], strings.Join(paragraphs[maxSegments-1:], "\n"))
	}
	for i, p := range paragraphs {
		// 句末的句号在聊天里显得生硬，其他标点保留。
		if !strings.HasSuffix(p, "。。") {
			paragraphs[i] = strings.TrimSuffix(strings.TrimSpace(p), "。")
		}
	}
	return paragraphs
}

const minSentence = 5

func sentences(text string) []string {
	var out []string
	runes := []rune(text)
	depth, start := 0, 0
	for i, r := range runes {
		switch {
		case strings.ContainsRune("([{（［【「『《“", r):
			depth++
		case strings.ContainsRune(")]}）］】」』》”", r):
			depth = max(depth-1, 0)
		case depth == 0 && strings.ContainsRune("。！？!?", r) && i+1 < len(runes):
			next := runes[i+1]
			if strings.ContainsRune("。！？!?…~～)）”」』", next) || i+1-start < minSentence || len(runes)-i-1 < minSentence {
				continue
			}
			out = append(out, string(runes[start:i+1]))
			start = i + 1
		}
	}
	return append(out, string(runes[start:]))
}

// homophones 是常见的同音或近音字，每组可以互相写错。
var homophones = []string{"的得地", "在再", "那哪", "做作坐", "象像", "他她", "以已", "带戴", "吗嘛", "吧把", "进近", "工公", "是事", "有又", "知之", "真珍", "心新", "过果", "说硕", "等灯", "清轻", "完玩", "向像", "话画", "机级"}

// typo 把一个字换成同音字，并返回原来的字。没有可换的字时原样返回。
func typo(text string) (string, string) {
	if strings.Contains(text, "`") || strings.Contains(text, "<@") || url.MatchString(text) {
		return text, ""
	}
	runes := []rune(text)
	type swap struct {
		at  int
		set []rune
	}
	var options []swap
	bracket := false
	for i, r := range runes {
		// 改动表情的名字会让它显示不出来。
		switch r {
		case '[':
			bracket = true
		case ']':
			bracket = false
		}
		if bracket {
			continue
		}
		for _, set := range homophones {
			if strings.ContainsRune(set, r) {
				options = append(options, swap{i, []rune(strings.ReplaceAll(set, string(r), ""))})
			}
		}
	}
	if len(options) == 0 {
		return text, ""
	}
	pick := options[mathrand.IntN(len(options))]
	right := string(runes[pick.at])
	runes[pick.at] = pick.set[mathrand.IntN(len(pick.set))]
	return string(runes), right
}

// typingTime 按字数估计打字时间。
func typingTime(text string) time.Duration {
	return min(400*time.Millisecond+time.Duration(utf8.RuneCountInString(text))*110*time.Millisecond, 6*time.Second)
}
