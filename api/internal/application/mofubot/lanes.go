package mofubot

import (
	"context"
	"sync"
	"sync/atomic"
)

type laneTask struct {
	run func(context.Context) error
	// drain 表示已经领取的调用或卡片答复，停服时仍要按顺序处理完。
	drain bool
}

// lanes 按聊天室排队：同一个聊天室按顺序执行，不同的互不等待。零值不可用，见 newLanes。
type lanes struct {
	// slots 限制同时执行的数量。
	slots  chan struct{}
	limit  int64
	total  atomic.Int64
	failed func(key string, err error)

	mu sync.Mutex
	// waiting 的键存在时表示该聊天室正在执行，值是排在后面的任务。
	waiting map[string][]laneTask
	// ctx 与 workers 由 start 设置，之前加入的任务先排着。
	ctx     context.Context
	workers *sync.WaitGroup
	stopped bool
}

func newLanes(slots int, limit int64, failed func(key string, err error)) *lanes {
	return &lanes{failed: failed, slots: make(chan struct{}, slots), limit: limit, waiting: map[string][]laneTask{}}
}

// start 开始执行。ctx 结束后跳过剩余的普通消息，先调用 stop 再等待 workers。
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

func (l *lanes) add(key string, task func(context.Context) error) bool {
	return l.push(key, laneTask{run: task})
}

// push 积压过多或已经停止时返回 false，交给调用方回绝。
func (l *lanes) push(key string, task laneTask) bool {
	if l.total.Add(1) > l.limit {
		l.total.Add(-1)
		return false
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.stopped {
		l.total.Add(-1)
		return false
	}
	queue, busy := l.waiting[key]
	l.waiting[key] = append(queue, task)
	if !busy && l.ctx != nil {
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
			if len(queue) == 0 {
				delete(l.waiting, key)
				l.mu.Unlock()
				return
			}
			task := queue[0]
			l.waiting[key] = queue[1:]
			l.mu.Unlock()
			if task.drain || l.ctx.Err() == nil {
				l.slots <- struct{}{}
				l.do(key, task)
				<-l.slots
			}
			l.total.Add(-1)
		}
	})
}

func (l *lanes) do(key string, task laneTask) {
	parent := l.ctx
	if task.drain {
		parent = context.WithoutCancel(parent)
	} else if parent.Err() != nil {
		return // 等执行名额时已经停服
	}
	ctx, cancel := context.WithTimeout(parent, roomTimeout)
	defer cancel()
	if err := task.run(ctx); err != nil && parent.Err() == nil {
		l.failed(key, err)
	}
}
