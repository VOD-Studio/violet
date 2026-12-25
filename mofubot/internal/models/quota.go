package models

import (
	"context"
	"sync"
	"time"
)

// Quota 限制每个网站每天完成某类任务的次数。
type Quota struct {
	Models *Service

	mu sync.Mutex
	// running 是正在进行的次数，它们还没有写入用量记录。
	running map[string]int
}

// Reserve 在每日上限内占用一个名额，release 在用量写入后归还。limit 为 0 时不限制。
func (q *Quota) Reserve(ctx context.Context, siteID, task string, limit int, since time.Time) (release func(), ok bool, err error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	key := siteID + "|" + task
	if limit > 0 {
		count := func() (int, error) { return q.Models.CountSince(ctx, siteID, task, since) }
		if task == TaskSong {
			count = func() (int, error) { return q.Models.SongsSince(ctx, siteID, since) }
		}
		n, err := count()
		if err != nil {
			return nil, false, err
		}
		if n+q.running[key] >= limit {
			return nil, false, nil
		}
	}
	if q.running == nil {
		q.running = map[string]int{}
	}
	q.running[key]++
	return func() {
		q.mu.Lock()
		defer q.mu.Unlock()
		q.running[key]--
	}, true, nil
}
