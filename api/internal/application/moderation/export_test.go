package moderation

import (
	"context"
	"time"

	domain "violet-api/internal/domain/moderation"
)

// NewServiceWithRetryForTest 仅用于单元测试配置较短的订阅重试退避间隔。
func NewServiceWithRetryForTest(ctx context.Context, repo domain.Repository, notifier ReloadNotifier, retryInitial, retryMax time.Duration) *Service {
	return newService(ctx, repo, notifier, retryInitial, retryMax)
}
