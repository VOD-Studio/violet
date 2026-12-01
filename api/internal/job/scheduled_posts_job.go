package job

import (
	"context"
	"time"

	"github.com/rs/zerolog/log"
)

type scheduledPostPublisher interface {
	PublishDue(context.Context, time.Time, int) (int, error)
}

// RunScheduledPosts 启动时立即补发；积压分批提交，无积压时每五秒检查一次。
func RunScheduledPosts(ctx context.Context, service scheduledPostPublisher) {
	const batch = 32
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for ctx.Err() == nil {
		count, err := service.PublishDue(ctx, time.Now().UTC(), batch)
		if err != nil {
			if ctx.Err() == nil {
				log.Error().Err(err).Msg("定时文章发布失败")
			}
		} else if count == batch {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
