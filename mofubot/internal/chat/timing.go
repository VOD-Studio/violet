package chat

import (
	"math"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/protocol"
)

// attention 是一条消息引起的注意程度。
type attention int

const (
	// ignore 只作为上下文，不考虑回复。
	ignore attention = iota
	// overheard 可以考虑插话。
	overheard
	// called 必须回复。
	called
)

const (
	// calledDelay 等对方把话说完再回复，最多等 calledLimit。想的时候又补充了会重新想，所以不用等久。
	calledDelay = 800 * time.Millisecond
	calledLimit = 8 * time.Second
	// lullDelay 是旁听时等待聊天停顿的时间，最多等 lullLimit。
	lullDelay = 8 * time.Second
	lullLimit = 40 * time.Second
	// engagedFor 是开口之后继续参与的时间。这期间对方接话不用再点名，等待也更短。
	engagedFor   = 3 * time.Minute
	engagedDelay = 2 * time.Second
	// idleDelay 之后仍没有新消息时，再看一次还没看过的内容。
	idleDelay = 4 * time.Minute
	// waitDelay 是决定先等等之后再看一次的时间，对方这时应该说完了。
	waitDelay = 20 * time.Second
	// maxDistraction 是在别的群聊得正热时，这里最多被忽略的比例。
	maxDistraction = 0.6
	// maxChain 是没有被 @ 时与同一个人连续对话的次数，之后休息 chainRest。
	// 其他网站的自动账号可能没有标记，靠它避免两个机器人互相聊个不停。
	maxChain  = 8
	chainRest = 30 * time.Minute
)

// notice 判断一条消息是否需要考虑回复。结果只取决于消息和设置，toSelf 表示它回复了 MofuBot 的消息。
func notice(room Room, m protocol.ChatMessage, toSelf bool, names []string, config settings.Chat, now time.Time) attention {
	switch {
	case !config.Enabled, m.Sender.Automated, m.Sender.Self, m.Deleted, now.Before(room.PausedUntil), settings.Blocked(m.Text, config.BlockedWords):
		return ignore
	case room.Direct, m.Mentioned, toSelf:
		return called
	case !room.Listen:
		return ignore
	case named(m.Text, names):
		return called
	}
	return overheard
}

// named 判断文本是否提到了某个名字。拉丁字母的名字要求是完整的单词。
func named(text string, names []string) bool {
	text = strings.ToLower(text)
	for _, name := range names {
		name = strings.ToLower(strings.TrimSpace(name))
		if name == "" {
			continue
		}
		for rest := text; ; {
			i := strings.Index(rest, name)
			if i < 0 {
				break
			}
			before, after := lastRune(rest[:i]), firstRune(rest[i+len(name):])
			if !latin(firstRune(name)) || (!latin(before) && !latin(after)) {
				return true
			}
			rest = rest[i+len(name):]
		}
	}
	return false
}

func latin(r rune) bool { return r < unicode.MaxLatin1 && (unicode.IsLetter(r) || unicode.IsDigit(r)) }

func firstRune(s string) rune {
	for _, r := range s {
		return r
	}
	return 0
}

func lastRune(s string) (last rune) {
	for _, r := range s {
		last = r
	}
	return last
}

// chance 是看一眼聊天的概率。没看过的消息越多越可能去看，连续几次决定不说话之后逐渐降低。
//
// 看过之后是否开口由模型判断，所以这不是回复的概率。
func chance(frequency float64, unseen, silent int) float64 {
	f := frequency / (1 + float64(min(silent, 4))/2)
	return 1 - math.Pow(1-f, float64(unseen))
}

// focus 是开口之后留在这段聊天上的注意力，从 1 逐渐降到 0。它决定要不要接着看，
// 也让正热闹的群分走其他群的注意力。
func focus(since, span time.Duration, silent int) float64 {
	if silent >= 2 || span <= 0 {
		return 0
	}
	// 前三分之一的时间完全投入。
	return min(max(1.5*(1-float64(since)/float64(span)), 0), 1)
}

// interest 是看一眼聊天的概率。here 是留在这里的注意力，elsewhere 是别的群分走的注意力。
func interest(chance, here, elsewhere float64) float64 {
	return max(chance*(1-maxDistraction*elsewhere), here)
}

var url = regexp.MustCompile(`https?://\S+`)
