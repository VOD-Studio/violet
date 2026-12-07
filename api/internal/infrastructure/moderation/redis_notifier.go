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

// Subscribe 持续监听规则刷新广播并在收到消息时触发回调，直至 ctx 取消或连接关闭。
func (n *RedisReloadNotifier) Subscribe(ctx context.Context, onReload func()) {
	pubsub := n.rdb.Subscribe(ctx, n.channel)
	defer func() { _ = pubsub.Close() }()
	ch := pubsub.Channel()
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
}
