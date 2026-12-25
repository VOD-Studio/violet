package assistant

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/protocol"
)

const (
	maxShown       = 30
	maxStepSources = 10
	// maxThought 是一次回答里展示的思考内容的总字数。
	maxThought = 8000
)

// process 记录展示给对方看的回答过程，只在 run.mu 内访问。
type process struct {
	steps   []protocol.Step
	started map[string]time.Time
	thought int
	// asked 是最近一次请求模型的时间。思考从这时算起：有的模型想完才一次给出摘要。
	asked time.Time
	// text 是已经写出的回答。
	text string
}

// show 在回答有进展时通知窗口或聊天室。change 在锁内修改过程，返回有变化的步骤。
func (r *run) show(change func(p *process) *protocol.Step) {
	r.mu.Lock()
	step := change(&r.process)
	steps, text := slices.Clone(r.process.steps), r.process.text
	if step != nil {
		copied := *step
		step = &copied
	}
	r.mu.Unlock()
	if r.settings.Process == settings.ProcessOff {
		steps, step = nil, nil
	}
	if step != nil {
		r.turn.emit(Event{Type: EventStep, Step: step})
	}
	if r.watch != nil {
		r.watch(steps, text)
	}
}

// put 新增或替换一步。
func (p *process) put(step protocol.Step) *protocol.Step {
	i := slices.IndexFunc(p.steps, func(s protocol.Step) bool { return s.ID == step.ID })
	if i < 0 {
		if len(p.steps) >= maxShown {
			return nil
		}
		if p.started == nil {
			p.started = map[string]time.Time{}
		}
		p.started[step.ID] = time.Now()
		if step.Kind == protocol.StepThink && !p.asked.IsZero() {
			p.started[step.ID] = p.asked
		}
		p.steps = append(p.steps, step)
		return &p.steps[len(p.steps)-1]
	}
	if step.Status != "running" {
		step.MS = max(time.Since(p.started[step.ID]).Milliseconds(), 1)
	}
	p.steps[i] = step
	return &p.steps[i]
}

// pondering 返回正在进行的思考，没有时为 nil。
func (p *process) pondering() *protocol.Step {
	if n := len(p.steps); n > 0 && p.steps[n-1].Kind == protocol.StepThink && p.steps[n-1].Status == "running" {
		return &p.steps[n-1]
	}
	return nil
}

// think 记下一段思考。
func (r *run) think(text string) {
	r.mu.Lock()
	begun := r.process.pondering() != nil
	r.mu.Unlock()
	if !begun {
		r.show(func(p *process) *protocol.Step {
			return p.put(protocol.Step{ID: newID(), Kind: protocol.StepThink, Status: "running"})
		})
	}
	if r.settings.Process != settings.ProcessFull {
		return
	}
	shown := ""
	r.show(func(p *process) *protocol.Step {
		left := maxThought - p.thought
		step := p.pondering()
		if step == nil || left <= 0 {
			return nil
		}
		if n := utf8.RuneCountInString(text); n <= left {
			shown = text
		} else {
			shown = string([]rune(text)[:left]) + "…"
		}
		p.thought += utf8.RuneCountInString(text)
		step.Text += shown
		return nil
	})
	if shown != "" {
		r.turn.emit(Event{Type: EventThinking, Text: shown})
	}
}

// ponder 记下一段没有给出内容的思考，took 是用时。
func (r *run) ponder(took time.Duration) {
	r.show(func(p *process) *protocol.Step {
		return p.put(protocol.Step{ID: newID(), Kind: protocol.StepThink, Status: "ok", MS: max(took.Milliseconds(), 1)})
	})
}

// settle 结束正在进行的思考。
func (r *run) settle() {
	r.show(func(p *process) *protocol.Step {
		step := p.pondering()
		if step == nil {
			return nil
		}
		done := *step
		done.Text, done.Status = strings.TrimSpace(done.Text), "ok"
		return p.put(done)
	})
}

// write 更新已经写出的回答。
func (r *run) write(text string) {
	r.show(func(p *process) *protocol.Step {
		p.text = text
		return nil
	})
}

// Found 记下工具找到或读过的内容，展示在回答过程里。
func Found(ctx context.Context, sources ...Source) {
	a, ok := ctx.Value(activeKey{}).(active)
	if !ok {
		return
	}
	if a.run.Met != nil {
		a.run.Met(ctx, sources...)
	}
	a.run.show(func(p *process) *protocol.Step {
		i := slices.IndexFunc(p.steps, func(s protocol.Step) bool { return s.ID == a.id })
		if i < 0 {
			return nil
		}
		// 已经发出的步骤还在被读取，不能改它的底层数组。
		list := slices.Clone(p.steps[i].Sources)
		for _, s := range sources {
			if s.URL != "" && len(list) < maxStepSources && !slices.ContainsFunc(list, func(v Source) bool { return v.URL == s.URL }) {
				list = append(list, Source{Title: clip(strings.TrimSpace(s.Title), 200), URL: s.URL})
			}
		}
		p.steps[i].Sources = list
		return nil
	})
}

// subject 从参数里取出这一步的对象。
func (t *Tool) subject(args json.RawMessage) string {
	if t.Subject == "" {
		return ""
	}
	var in map[string]any
	if json.Unmarshal(args, &in) != nil {
		return ""
	}
	text, _ := in[t.Subject].(string)
	return clip(strings.TrimSpace(text), 200)
}
