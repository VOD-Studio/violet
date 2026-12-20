package project

import (
	"context"

	"violet-api/internal/domain/shared"
)

// ProjectRepository 项目仓储接口
type ProjectRepository interface {
	FindByID(ctx context.Context, id shared.ID) (*Project, error)
	FindBySlug(ctx context.Context, slug string) (*Project, error)
	FindAll(ctx context.Context) ([]*Project, error)
	// FindPage 分页查找项目（按 sort_order ASC, created_at DESC），可按维护状态过滤
	FindPage(ctx context.Context, filter ListFilter, q shared.PageQuery) (shared.PageResult[*Project], error)
	Save(ctx context.Context, p *Project) error
	Delete(ctx context.Context, id shared.ID) error
}

// ListFilter 管理列表筛选；零值表示不过滤。
type ListFilter struct {
	// Status 维护状态（active/stable/archived），由编辑者维护，不由发版或进度推断。
	Status Status
}

var (
	ErrNotFound     = shared.NotFound("项目")
	ErrSlugConflict = shared.Conflict("项目 slug 已被占用")
)
