package announcement

import (
	"context"
	"time"

	"violet-api/internal/domain/shared"
)

// AnnouncementRepository 公告仓储接口
type AnnouncementRepository interface {
	FindByID(ctx context.Context, id int32) (*Announcement, error)
	FindAll(ctx context.Context) ([]*Announcement, error)
	FindActive(ctx context.Context) ([]*Announcement, error)
	// FindFilteredPage 按排期状态与关键字分页查找（sort_order ASC, created_at DESC, id ASC）
	FindFilteredPage(ctx context.Context, filter ListFilter, q shared.PageQuery) (shared.PageResult[*Announcement], error)
	// CountByState 按关键字统计各排期状态的公告数
	CountByState(ctx context.Context, keyword string, now time.Time) (StateCounts, error)
	Save(ctx context.Context, a *Announcement) (int32, error)
	Delete(ctx context.Context, id int32) error
}

var (
	ErrNotFound = shared.NotFound("公告")
)
