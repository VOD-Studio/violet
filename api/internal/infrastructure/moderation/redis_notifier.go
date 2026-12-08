// Package moderation 提供内容风控模块的基础设施适配器。
package moderation

import (
	"context"

	"github.com/redis/go-redis/v9"
)

const defaultReloadChannel = "violet:moderation:reload"

// RedisReloadNotifier 基于 Redis Pub/Sub 实现跨实例内容风控快照刷新通知。
type RedisReloadNotifier struct {
	rdb     *redis.Client
	channel string
}

// NewRedisReloadNotifier 构造 Redis 规则刷新通知适配器。
func NewRedisReloadNotifier(rdb *redis.Client) *RedisReloadNotifier {
	return &RedisReloadNotifier{
		rdb:     rdb,
		channel: defaultReloadChannel,
	}
}

// Publish 广播一次规则变更信号，通知其他实例刷新内存快照。
func (n *RedisReloadNotifier) Publish(ctx context.Context) error {
	return n.rdb.Publish(ctx, n.channel, "1").Err()
}

// Subscribe 同步等待 Redis 订阅确认就绪后再启动后台消费循环，避免启动窗口漏收广播。
func (n *RedisReloadNotifier) Subscribe(ctx context.Context, onReload func()) error {
	pubsub := n.rdb.Subscribe(ctx, n.channel)
	if _, err := pubsub.Receive(ctx); err != nil {
		_ = pubsub.Close()
		return err
	}
	ch := pubsub.Channel()
	go func() {
		defer func() { _ = pubsub.Close() }()
		for {
			select {
			case <-ctx.Done():
				return
			case _, ok := <-ch:
				if !ok {
					return
				}
				onReload()
			}
		}
	}()
	return nil
}
