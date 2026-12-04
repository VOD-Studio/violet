package post

import (
	"context"
	"time"

	domain "violet-api/internal/domain/post"
	"violet-api/internal/domain/shared"
)

// PublishDue 在同一事务内领取一批到期文章并更新公开投影。只有提交成功的批次才发送事件。
func (s *Service) PublishDue(ctx context.Context, now time.Time, limit int) (int, error) {
	if limit < 1 || limit > 100 {
		return 0, shared.BadRequest("定时发布批次须在 1–100 篇之间")
	}
	var published []*domain.Post
	err := s.publicationUOW.Do(ctx, func(tx PublicationTransaction) error {
		posts, err := tx.LockDuePosts(ctx, now, limit)
		if err != nil {
			return err
		}
		published = posts[:0]
		for _, p := range posts {
			if !p.PublishIfDue(now) {
				continue
			}
			if err := saveStatusWithPublication(ctx, tx, p); err != nil {
				return err
			}
			published = append(published, p)
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	for _, p := range published {
		s.publishEvents(ctx, p)
	}
	return len(published), nil
}
