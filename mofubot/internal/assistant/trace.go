package assistant

import (
	"context"
	"database/sql"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/store"
)

const (
	traceDays = 7
	traceText = 4000
)

// Trace 是一次回答的完整过程，供管理员排查。只在站点开启记录时保存。
type Trace struct {
	ID        string    `json:"id"`
	CreatedAt time.Time `json:"created_at"`
	Owner     string    `json:"owner"`
	Question  string    `json:"question"`
	Reply     string    `json:"reply"`
	Error     string    `json:"error,omitempty"`
	MS        int64     `json:"ms"`
	Tokens    int       `json:"tokens"`
	Cost      float64   `json:"cost"`
	// System 与 Prompt 是交给模型的说明与最后一条消息。
	System string `json:"system,omitempty"`
	Prompt string `json:"prompt,omitempty"`
	Steps  []Step `json:"steps,omitempty"`
}

// Step 是过程中的一次模型调用或工具调用。
type Step struct {
	// Kind 是 model 或 tool。
	Kind   string `json:"kind"`
	Name   string `json:"name"`
	Status string `json:"status"`
	Input  string `json:"input,omitempty"`
	Output string `json:"output,omitempty"`
	MS     int64  `json:"ms"`
	// Tokens 与 Cost 只对模型调用有意义。
	Tokens llm.Usage `json:"tokens"`
	Cost   float64   `json:"cost,omitempty"`
}

// step 记录过程。没有开启记录时什么也不做。
func (r *run) step(s Step) {
	if !r.settings.Trace {
		return
	}
	s.Input, s.Output = clip(s.Input, traceText), clip(s.Output, traceText)
	r.mu.Lock()
	r.trace.Steps = append(r.trace.Steps, s)
	r.trace.Tokens += s.Tokens.Input + s.Tokens.Output
	r.trace.Cost += s.Cost
	r.mu.Unlock()
}

func (r *run) attempt(a models.Attempt) {
	s := Step{Kind: "model", Name: a.Model, Status: "ok", MS: a.Duration.Milliseconds(), Tokens: a.Usage, Cost: a.Cost}
	if a.Err != nil {
		s.Status, s.Output = "error", a.Err.Error()
	}
	r.step(s)
}

// saveTrace 保存过程。失败只影响排查，不影响回答。
func (r *run) saveTrace(ctx context.Context, started time.Time, reply string, failure error) {
	if !r.settings.Trace {
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	r.mu.Lock()
	t := r.trace
	r.mu.Unlock()
	t.Owner, t.Question, t.Reply, t.MS = r.req.Owner, clip(r.req.Text, traceText), clip(reply, traceText), time.Since(started).Milliseconds()
	if failure != nil {
		t.Error = failure.Error()
	}
	raw, err := json.Marshal(t)
	if err == nil {
		_, err = r.DB.Write.ExecContext(ctx, `INSERT INTO traces (id, site_id, conversation_id, data, created_at) VALUES (?, ?, NULLIF(?, ''), ?, ?)`,
			store.NewID("trace"), r.req.Site.ID, r.scope.ConversationID, string(raw), started.Unix())
	}
	if err != nil {
		slog.Warn("保存回答过程失败", "error", err)
	}
}

func scanTrace(r *sql.Rows) (t Trace, err error) {
	var id, data string
	var created int64
	if err = r.Scan(&id, &data, &created); err == nil {
		err = json.Unmarshal([]byte(data), &t)
	}
	t.ID, t.CreatedAt = id, time.Unix(created, 0).UTC()
	return t, err
}

// Traces 列出站点最近的回答，不含具体步骤。
func (a *Assistant) Traces(ctx context.Context, siteID string) ([]Trace, error) {
	return store.Query(ctx, a.DB.Read, scanTrace, `SELECT id, json_remove(data, '$.steps', '$.system', '$.prompt'), created_at FROM traces WHERE site_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100`, siteID)
}

// Trace 读取一次回答的完整过程。
func (a *Assistant) Trace(ctx context.Context, siteID, id string) (*Trace, error) {
	list, err := store.Query(ctx, a.DB.Read, scanTrace, `SELECT id, data, created_at FROM traces WHERE site_id = ? AND id = ?`, siteID, id)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, store.ErrNotFound
	}
	return &list[0], nil
}
