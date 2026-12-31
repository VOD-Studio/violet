package note

import (
	"context"
	"time"

	"violet-api/internal/domain/shared"
)

// BrowseFilter 公开流筛选条件；零值表示不过滤。
type BrowseFilter struct {
	// TagSlug 只读挂该标签（按 slug）的笔记；空串表示全部。
	TagSlug string
	// Type 空串表示不过滤；TypeQuick 匹配随记及历史未分类/想法/摘录。
	Type Type
	// ProjectID 非 nil 时只读仍关联到该公开项目的笔记。
	ProjectID *shared.ID
	// NotebookID 非 nil 时只读归属该笔记本的笔记。
	NotebookID *shared.ID
	// Keyword 按标题或正文包含该词筛选（不区分大小写）；空串表示不筛。
	Keyword string
}

// ListFilter 管理列表筛选条件；零值表示不过滤。
type ListFilter struct {
	// AuthorID 只读该作者的笔记；nil 表示全部作者。
	AuthorID *shared.ID
	// Status 取 StatusDraft 或 StatusPublished；空串表示全部状态。
	Status string
	// Type 只读该类型的笔记；空串表示全部类型。
	Type Type
	// NotebookID 非 nil 时只读该笔记本下的笔记。
	NotebookID *shared.ID
	// Keyword 按标题或正文包含该词筛选（不区分大小写）；空串表示不筛。计数不受它影响。
	Keyword string
	// TodayStart 站点时区今天零点；计数时据此统计今天新记的条数，零值时不统计。
	TodayStart time.Time
}

// TypeCounts 管理列表按手写类型计数；遵循作者与状态筛选，不受类型筛选影响。
// 仓库进展不是手写类型，不在此计数。
type TypeCounts struct {
	All          int64 `json:"all"`
	Quick        int64 `json:"quick"`
	Topic        int64 `json:"topic"`
	Unclassified int64 `json:"unclassified"`
	Pitfall      int64 `json:"pitfall"`
	Idea         int64 `json:"idea"`
	Excerpt      int64 `json:"excerpt"`
	// Today 今天（站点时区）新记的手写笔记条数，不分类型。
	Today int64 `json:"today"`
}

// Repository 笔记聚合持久化接口。
type Repository interface {
	// Create 保存新笔记（含标签关联，事务内）。
	Create(ctx context.Context, n *Note) error
	// FindByID 查询笔记（含草稿）及标签快照。
	FindByID(ctx context.Context, id shared.ID) (*Note, error)
	// Save 全量保存编辑结果（含标签关联替换，事务内）。
	Save(ctx context.Context, n *Note) error
	// Delete 物理删除笔记（note_tags 级联）。
	Delete(ctx context.Context, id shared.ID) error
	// FindPage 按筛选条件分页读取管理列表，created_at、id 倒序。
	FindPage(ctx context.Context, filter ListFilter, q shared.PageQuery) (shared.PageResult[*Note], error)
	// CountByType 按手写类型计数，忽略 filter.Type。
	CountByType(ctx context.Context, filter ListFilter) (TypeCounts, error)
	// FindPublishedPage 按 published_at、id 倒序读取公开笔记。
	FindPublishedPage(ctx context.Context, cursor *PublishedCursor, filter BrowseFilter, limit int) ([]PublishedNote, error)
	// FindPublishedByID 只返回该 ID 的已发布笔记；草稿按不存在处理。
	FindPublishedByID(ctx context.Context, id shared.ID) (PublishedNote, error)
	// FindPublishedByNotebook 按 notebook_order ASC, published_at ASC, id ASC 读取指定笔记本内的全部已发布笔记。
	FindPublishedByNotebook(ctx context.Context, notebookID shared.ID) ([]PublishedNote, error)
	// SidebarSummary 聚合公开笔记页左侧筛选栏的类型计数、笔记本列表与标签计数。
	SidebarSummary(ctx context.Context) (SidebarSummary, error)
}
