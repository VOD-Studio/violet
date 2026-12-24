package models

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

func TestUsage(t *testing.T) {
	s := newService(t)
	now := time.Now()
	call := func(id, name string, at time.Time, err error) {
		s.record(Call{Task: TaskChat}, Model{ID: id, Name: name}, llm.Usage{Input: 10}, at, err)
	}
	broken := errors.New("模型服务返回 404：没有这个模型")
	call("x", "旧名字", now, broken)
	call("x", "旧名字", now, broken)
	call("x", "旧名字", now, nil)
	call("x", "旧名字", now, context.Canceled)
	call("gone", "删掉的", now, broken)
	if _, err := s.db.Write.ExecContext(t.Context(), `INSERT INTO providers (id, kind, name, created_at) VALUES ('p', 'openai', 'p', 0)`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Write.ExecContext(t.Context(), `INSERT INTO models (id, provider_id, name, model, created_at) VALUES ('x', 'p', '新名字', 'm', 0)`); err != nil {
		t.Fatal(err)
	}

	rows, failures, err := s.Usage(t.Context(), 1, 0)
	if err != nil || len(rows) != 2 {
		t.Fatalf("应按现在的名称合并：%+v %v", rows, err)
	}
	for _, r := range rows {
		if r.Model == "新名字" && (r.Calls != 4 || r.Errors != 2 || r.Stopped != 1 || r.Input != 40) {
			t.Errorf("取消的调用不应算失败：%+v", r)
		}
	}
	if len(failures) != 2 || failures[0].Model != "新名字" || failures[0].Count != 2 || !failures[0].Recovered || failures[1].Model != "删掉的" || failures[1].Recovered {
		t.Errorf("失败原因不符：%+v", failures)
	}
}

func TestUsageDaysFollowTimezone(t *testing.T) {
	s := newService(t)
	offset := 8 * time.Hour
	local := time.Now().UTC().Add(offset)
	midnight := local.Truncate(24 * time.Hour).Add(-offset)
	for _, at := range []time.Time{midnight, midnight.Add(-time.Second)} {
		s.record(Call{Task: TaskChat}, Model{Name: "m"}, llm.Usage{}, at, nil)
	}
	rows, _, err := s.Usage(t.Context(), 1, offset)
	if err != nil || len(rows) != 1 || rows[0].Calls != 1 || rows[0].Day != local.Format(time.DateOnly) {
		t.Errorf("只应有当地今天的调用：%+v %v", rows, err)
	}
	if rows, _, err = s.Usage(t.Context(), 2, offset); err != nil || len(rows) != 2 {
		t.Errorf("应分成两天：%+v %v", rows, err)
	}
}
