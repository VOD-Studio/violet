package models

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/store"
)

// 正在进行的任务还没有用量记录，也要占用当天的名额。
func TestReserveCountsWorkInProgress(t *testing.T) {
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	box, err := secret.NewBox(make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	q := &Quota{Models: NewService(db, box)}
	reserve := func(site, task string, want bool) func() {
		t.Helper()
		release, ok, err := q.Reserve(t.Context(), site, task, 1, time.Now())
		if err != nil || ok != want {
			t.Fatalf("得到 %v %v，应为 %v", ok, err, want)
		}
		return release
	}
	release := reserve("a", TaskImage, true)
	reserve("a", TaskImage, false)
	reserve("a", TaskSpeech, true)
	reserve("b", TaskImage, true)
	release()
	reserve("a", TaskImage, true)
}
