package mofubot

import (
	"context"
	"sync"
	"sync/atomic"
)

// lanes 按聊天室排队：同一个聊天室按顺序执行，不同的互不等待。零值不可用，见 newLanes。
type lanes struct {
	// slots 限制同时执行的数量。
	slots chan struct{}
	limit int64
	total atomic.Int64
	// failed 处理任务的错误，停止之后的不再处理。
	failed func(key string, err error)

	mu sync.Mutex
	// waiting 的键存在时表示该聊天室正在执行，值是排在后面的任务。
	waiting map[string][]func(context.Context) error
	// ctx 与 workers 由 start 设置，之前加入的任务先排着。
	ctx     context.Context
	workers *sync.WaitGroup
	stopped bool
}

func newLanes(slots int, limit int64, failed func(key string, err error)) *lanes {
	return &lanes{failed: failed, slots: make(chan struct{}, slots), limit: limit, waiting: map[string][]func(context.Context) error{}}
}

// start 开始执行。ctx 结束后剩下的任务不再执行，之后先调用 stop 再等待 workers。
func (l *lanes) start(ctx context.Context, workers *sync.WaitGroup) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.ctx, l.workers = ctx, workers
	for key := range l.waiting {
		l.work(key)
	}
}

// stop 不再开始新的任务，之后 workers 的数量只减不增。
func (l *lanes) stop() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.stopped = true
}

// add 加入一个任务，积压过多时返回 false。
func (l *lanes) add(key string, task func(context.Context) error) bool {
	if l.total.Add(1) > l.limit {
		l.total.Add(-1)
		return false
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	queue, busy := l.waiting[key]
	l.waiting[key] = append(queue, task)
	if !busy && l.ctx != nil && !l.stopped {
		l.work(key)
	}
	return true
}

// work 依次执行一个聊天室的任务。调用方持有 l.mu。
func (l *lanes) work(key string) {
	l.workers.Go(func() {
		for {
			l.mu.Lock()
			queue := l.waiting[key]
			if len(queue) == 0 || l.ctx.Err() != nil {
				delete(l.waiting, key)
				l.mu.Unlock()
				l.total.Add(-int64(len(queue)))
				return
			}
			l.waiting[key] = queue[1:]
			l.mu.Unlock()
			select {
			case l.slots <- struct{}{}:
				l.do(key, queue[0])
				<-l.slots
			case <-l.ctx.Done():
			}
			l.total.Add(-1)
		}
	})
}

func (l *lanes) do(key string, task func(context.Context) error) {
	ctx, cancel := context.WithTimeout(l.ctx, roomTimeout)
	defer cancel()
	if err := task(ctx); err != nil && l.ctx.Err() == nil {
		l.failed(key, err)
	}
}
