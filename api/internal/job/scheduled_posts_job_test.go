package job_test

import (
	"context"
	"testing"
	"testing/synctest"
	"time"

	"violet-api/internal/job"
	"github.com/stretchr/testify/require"
)

type dueBacklog struct {
	remaining int
	batches   []int
}

func (b *dueBacklog) PublishDue(_ context.Context, _ time.Time, limit int) (int, error) {
	n := min(b.remaining, limit)
	b.remaining -= n
	b.batches = append(b.batches, n)
	return n, nil
}

func TestScheduledPostsDrainBacklogOnStartupThenPollUntilCanceled(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		backlog := &dueBacklog{remaining: 250}
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		done := make(chan struct{})
		go func() {
			defer close(done)
			job.RunScheduledPosts(ctx, backlog)
		}()
		synctest.Wait()
		require.Zero(t, backlog.remaining, "启动补扫不等待首个周期")
		require.Greater(t, len(backlog.batches), 1, "积压不能放进单个无界事务")

		backlog.remaining = 1
		time.Sleep(5 * time.Second)
		synctest.Wait()
		require.Zero(t, backlog.remaining, "运行期间出现的到期文章也要发布")
		cancel()
		<-done
		backlog.remaining = 1
		time.Sleep(5 * time.Second)
		require.Equal(t, 1, backlog.remaining)
	})
}
