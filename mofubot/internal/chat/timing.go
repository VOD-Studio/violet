package chat

import (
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
	// calledDelay 等对方把话说完再回复，最多等 calledLimit。
	calledDelay = 1500 * time.Millisecond
	calledLimit = 8 * time.Second
	// lullDelay 是旁听时等待聊天停顿的时间，最多等 lullLimit。
	lullDelay = 8 * time.Second
	lullLimit = 40 * time.Second
	// restDelay 是主动插话之后的休息时间，避免接连刷屏。
	restDelay = 45 * time.Second
)

// notice 判断一条消息是否需要考虑回复。结果只取决于消息和设置。
func notice(room Room, m protocol.ChatMessage, names []string, config settings.Chat, now time.Time) attention {
	switch {
	case !config.Enabled, m.Sender.Automated, m.Sender.Self, m.Deleted, now.Before(room.PausedUntil), blocked(m.Text, config.BlockedWords):
		return ignore
	case room.Direct, m.Mentioned:
		return called
	case !room.Listen:
		return ignore
	case named(m.Text, names):
		return called
	}
	return overheard
}

func blocked(text string, words []string) bool {
	text = strings.ToLower(text)
	for _, w := range words {
		if w = strings.ToLower(strings.TrimSpace(w)); w != "" && strings.Contains(text, w) {
			return true
		}
	}
	return false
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

// threshold 是旁听时考虑插话之前至少积累的新消息数，0 表示不插话。
//
// 连续几次决定不说话之后逐渐降低关注，有人再次叫它或它开口后恢复。
func threshold(frequency float64, silent int) int {
	if frequency <= 0 {
		return 0
	}
	return int(1/frequency+0.5) * (1 + min(silent, 8)/2)
}

var url = regexp.MustCompile(`https?://\S+`)
