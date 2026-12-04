// Package eventbus 提供事件总线的具体实现。
//
// 当前提供进程内同步实现（InMemory），P3 阶段可扩展 Redis Stream
// 或 MQ 异步实现而无需改动应用层代码。
package eventbus

import (
	"context"
	"sync"

	"github.com/rs/zerolog/log"

	appshared "violet-api/internal/application/shared"
	"violet-api/internal/domain/shared"
)

// InMemory 进程内同步事件总线
//
// 实现：发布时遍历订阅者并同步调用 handler。
// 适用场景：单进程应用、事件处理快速且无跨服务依赖。
//
// 容错策略：单 handler 失败仅记录日志，不影响其他 handler（容错隔离）。
// 但所有 handler 串行执行，慢 handler 会阻塞后续——若需异步可改用 goroutine 池。
type InMemory struct {
	mu       sync.RWMutex
	handlers map[string][]appshared.EventHandler // eventName -> handlers
}

func NewInMemory() *InMemory {
	return &InMemory{
		handlers: make(map[string][]appshared.EventHandler),
	}
}

// Subscribe 订阅指定类型的事件
//
// eventName 为空表示订阅所有事件（通配）。
func (b *InMemory) Subscribe(eventName string, handler appshared.EventHandler) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.handlers[eventName] = append(b.handlers[eventName], handler)
}

// Publish 同步发布事件给所有匹配的订阅者。
//
// 锁内只做 handler 快照复制，handler 在锁外调用——
// 避免 handler 内部再调 Subscribe（写锁）时与 Publish 的读锁死锁。
func (b *InMemory) Publish(ctx context.Context, events []shared.DomainEvent) error {
	b.mu.RLock()
	snapshot := make(map[string][]appshared.EventHandler, len(b.handlers))
	for name, hs := range b.handlers {
		snapshot[name] = hs
	}
	b.mu.RUnlock()

	for _, event := range events {
		b.dispatch(ctx, snapshot, event.EventName(), event)
		b.dispatch(ctx, snapshot, "", event)
	}
	return nil
}

// dispatch 调用单个 eventName 下的所有 handler（容错隔离）
func (b *InMemory) dispatch(ctx context.Context, snapshot map[string][]appshared.EventHandler, eventName string, event shared.DomainEvent) {
	handlers, ok := snapshot[eventName]
	if !ok {
		return
	}
	for _, h := range handlers {
		if err := h(ctx, event); err != nil {
			// 单个 handler 失败不影响其他 handler
			log.Error().
				Err(err).
				Str("event", event.EventName()).
				Str("event_id", event.EventID().String()).
				Str("aggregate_id", event.AggregateID().String()).
				Msg("事件处理失败")
		}
	}
}

// 编译期断言：InMemory 实现应用层 EventBus 端口（含 Publish + Subscribe）
var _ appshared.EventBus = (*InMemory)(nil)
