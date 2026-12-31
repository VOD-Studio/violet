package diary

import (
	"context"

	"violet-api/internal/domain/shared"
)

// Repository 莫芙日记持久化端口。
type Repository interface {
	// Create 持久化新日记记录。
	Create(ctx context.Context, d *Diary) error
	// FindByID 按唯一标识读取日记；不存在时返回 ErrNotFound。
	FindByID(ctx context.Context, id shared.ID) (*Diary, error)
	// FindPublicPage 按 (diary_date DESC, created_at DESC, id DESC) 游标分页读取公开日记。
	FindPublicPage(ctx context.Context, cursor *Cursor, filter ListFilter, limit int) ([]*Diary, error)
	// Delete 物理删除指定日记；不存在时返回 ErrNotFound。
	Delete(ctx context.Context, id shared.ID) error
}
