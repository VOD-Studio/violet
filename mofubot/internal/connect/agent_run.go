package connect

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"time"

	"github.com/VOD-Studio/mofubot/internal/store"
)

// 外部智能体执行任务的状态。
const (
	RunRunning = "running"
	RunDone    = "done"
	RunFailed  = "failed"
	RunStopped = "stopped"
)

const keptRuns = 200

// Run 是外部智能体的一次任务。
type Run struct {
	ID     string `json:"id"`
	Agent  string `json:"agent"`
	SiteID string `json:"site_id"`
	// Owner 是交代任务的人。
	Owner  string    `json:"owner"`
	Task   string    `json:"task"`
	Status string    `json:"status"`
	Steps  []RunStep `json:"steps"`
	// Result 是它的结论，失败时是原因。
	Result    string     `json:"result"`
	StartedAt time.Time  `json:"started_at"`
	EndedAt   *time.Time `json:"ended_at"`
}

// RunStep 是任务中的一个动作。
type RunStep struct {
	Title  string `json:"title"`
	Kind   string `json:"kind"`
	Status string `json:"status"`
}

// Runs 返回最近的任务，新的在前。
func (s *Service) Runs(ctx context.Context) ([]Run, error) {
	return store.Query(ctx, s.db.Read, func(r *sql.Rows) (v Run, err error) {
		var steps string
		var started int64
		var ended sql.NullInt64
		if err = r.Scan(&v.ID, &v.Agent, &v.SiteID, &v.Owner, &v.Task, &v.Status, &steps, &v.Result, &started, &ended); err != nil {
			return v, err
		}
		v.StartedAt = time.Unix(started, 0)
		if ended.Valid {
			at := time.Unix(ended.Int64, 0)
			v.EndedAt = &at
		}
		return v, json.Unmarshal([]byte(steps), &v.Steps)
	}, `SELECT id, agent, site_id, owner, task, status, steps, result, started_at, ended_at FROM agent_runs ORDER BY rowid DESC LIMIT 50`)
}

func (s *Service) startRun(ctx context.Context, r *Run) error {
	r.ID, r.StartedAt = store.NewID("run"), time.Now()
	_, err := s.db.Write.ExecContext(ctx, `INSERT INTO agent_runs (id, agent, site_id, owner, task, status, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		r.ID, r.Agent, r.SiteID, r.Owner, r.Task, r.Status, r.StartedAt.Unix())
	_, cleanErr := s.db.Write.ExecContext(ctx, `DELETE FROM agent_runs WHERE id NOT IN (SELECT id FROM agent_runs ORDER BY rowid DESC LIMIT ?)`, keptRuns)
	return errors.Join(err, cleanErr)
}

func (s *Service) finishRun(ctx context.Context, r *Run) error {
	steps, err := json.Marshal(r.Steps)
	if err != nil {
		return err
	}
	_, err = s.db.Write.ExecContext(ctx, `UPDATE agent_runs SET status = ?, steps = ?, result = ?, ended_at = ? WHERE id = ?`, r.Status, string(steps), r.Result, time.Now().Unix(), r.ID)
	return err
}

// abandonRuns 把服务上次停止时没有做完的任务记为中断。
func (s *Service) abandonRuns(ctx context.Context) error {
	_, err := s.db.Write.ExecContext(ctx, `UPDATE agent_runs SET status = ?, result = '服务重启，任务中断了', ended_at = ? WHERE status = ?`, RunStopped, time.Now().Unix(), RunRunning)
	return err
}

func sortedKeys(m map[string]any) []string { return slices.Sorted(maps.Keys(m)) }
