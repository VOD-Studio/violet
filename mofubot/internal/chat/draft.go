package chat

import (
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

const (
	// draftEvery 是两次更新之间的最短间隔。
	draftEvery = 800 * time.Millisecond
	// ponderAfter 是想了多久才先显示出来，更快说完的和回答一起显示。
	ponderAfter = 1500 * time.Millisecond
	// longReply 以上的回答边写边显示，短的写完再分成几条发。
	longReply = 80
)

// draft 是正在生成、已经显示在聊天室里的一条发言。被新消息打断后重新组织时继续用同一条。
type draft struct {
	send   func(protocol.ChatOutgoing) bool
	roomID string
	// replyTo 是在回应哪条消息，显示出来以后不再改变。
	replyTo string
	// clean 把已经写出的内容整理成能发的样子，返回空表示还不能给人看。
	clean func(string) string
	began time.Time

	mu    sync.Mutex
	id    string
	last  time.Time
	timer *time.Timer
	steps []protocol.Step
	text  string
	// streamed 表示已经显示过回答的一部分，剩下的也要写在同一条里。
	streamed, ended bool
}

// update 记下最新进展，值得显示时发出。
func (d *draft) update(config settings.Settings, steps []protocol.Step, text string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.ended {
		return
	}
	d.steps = steps
	d.text = ""
	if config.Stream && (d.streamed || utf8.RuneCountInString(text) >= longReply || strings.Contains(text, "```")) {
		if d.text = d.clean(text); d.text != "" {
			d.streamed = true
		}
	}
	used := slices.ContainsFunc(steps, func(s protocol.Step) bool { return s.Kind == protocol.StepTool })
	if d.id == "" && d.text == "" && !used && (len(steps) == 0 || time.Since(d.began) < ponderAfter) {
		return
	}
	if d.timer == nil {
		d.timer = time.AfterFunc(max(draftEvery-time.Since(d.last), 0), d.flush)
	}
}

func (d *draft) flush() {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.timer = nil
	if d.ended {
		return
	}
	state := protocol.ProcessWorking
	if d.text != "" {
		state = protocol.ProcessWriting
	}
	d.put(state, d.text)
}

// put 发出当前的内容。调用方持有 d.mu。
func (d *draft) put(state protocol.ProcessState, text string) bool {
	if d.id == "" {
		d.id = store.NewID("chat")
	}
	d.last = time.Now()
	return d.send(protocol.ChatOutgoing{ID: d.id, RoomID: d.roomID, ReplyTo: d.replyTo, Text: text, Process: &protocol.ChatProcess{State: state, Steps: d.steps}})
}

// shown 判断有没有显示出来，whole 表示回答也已经显示了一部分。
func (d *draft) shown() (shown, whole bool) {
	if d == nil {
		return false, false
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.id != "", d.streamed
}

// reveal 把写好的回答和想过的内容一起发出。没有可看的内容时返回 false，由调用方照常发送，之后不再显示过程。
func (d *draft) reveal(steps []protocol.Step, text, replyTo string) bool {
	if d == nil {
		return false
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.ended {
		return false
	}
	if d.timer != nil {
		d.timer.Stop()
	}
	d.ended = true
	if d.id == "" {
		if !slices.ContainsFunc(steps, func(s protocol.Step) bool { return s.Text != "" }) {
			return false
		}
		d.replyTo = replyTo
	}
	d.steps = steps
	return d.put(protocol.ProcessDone, text)
}

// finish 以最终内容结束，没有显示过时不发出任何东西。
func (d *draft) finish(state protocol.ProcessState, steps []protocol.Step, text string) bool {
	if d == nil {
		return false
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.ended {
		return false
	}
	d.ended = true
	if d.timer != nil {
		d.timer.Stop()
	}
	if d.id == "" {
		return false
	}
	if steps != nil {
		d.steps = steps
	}
	// 停在半路的步骤不会再有结果。
	d.steps = slices.Clone(d.steps)
	for i := range d.steps {
		if d.steps[i].Status == "running" {
			d.steps[i].Status = "stopped"
		}
	}
	return d.put(state, text)
}

// draftFor 准备这次发言的草稿，网站不支持或管理员关闭了展示时返回 nil。
func (s *Service) draftFor(siteID string, l *live, room Room, config settings.Settings, t transcript, target int) *draft {
	if config.Process == settings.ProcessOff && !config.Stream || room.Comments {
		return nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.draft == nil {
		l.draft = &draft{roomID: room.ID, began: time.Now(), send: func(out protocol.ChatOutgoing) bool { return s.send(siteID, out) }}
		if !room.Direct {
			l.draft.replyTo = t.messages[target-1].ID
		}
	}
	d := l.draft
	d.mu.Lock()
	defer d.mu.Unlock()
	d.clean = func(text string) string {
		if settings.Blocked(text, config.Chat.BlockedWords) || strings.HasPrefix(silence, strings.TrimSpace(text)) {
			return ""
		}
		// 还没写完的 @ 先不显示。
		if i := strings.LastIndex(text, "<@"); i >= 0 && !strings.Contains(text[i:], ">") {
			text = text[:i]
		}
		parts := t.express(strings.ReplaceAll(text, voiceOnly, ""), false)
		if len(parts) == 0 {
			return ""
		}
		return parts[0].text
	}
	return d
}
