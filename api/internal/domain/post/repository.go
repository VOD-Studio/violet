package post

import (
	"context"
	"time"

	"blog-api/internal/domain/shared"
)

// PostRepository 文章仓储接口
type PostRepository interface {
	FindByID(ctx context.Context, id shared.ID) (*Post, error)
	// FindActiveByID 按 ID 查活跃文章（自动排除软删除）；与 FindBySlug 同过滤语义。
	// 公开只读/MCP 写路径用此方法；FindByID 为 Unscoped（含回收站）。
	FindActiveByID(ctx context.Context, id shared.ID) (*Post, error)
	FindBySlug(ctx context.Context, slug string) (*Post, error)
	// FindPage 分页列出文章（统一入口，筛选与排序语义见 ListFilter 字段注释）。
	// 定时队列按计划时间升序；其他场景通过 Sort 选择列表顺序。
	FindPage(ctx context.Context, filter ListFilter, q shared.PageQuery) (shared.PageResult[*Post], error)
	ExistsBySlug(ctx context.Context, slug string) (bool, error)
	// Save 创建新文章，或保存从仓储读取的活跃版本；陈旧版本不能覆盖后续编辑。
	Save(ctx context.Context, p *Post) error
	Delete(ctx context.Context, id shared.ID) error
	Restore(ctx context.Context, id shared.ID) error
	HardDelete(ctx context.Context, id shared.ID) error
	// IncrementViewAtomic 原子地浏览量+1 并记录浏览事件（单事务，保证一致性）。
	// 在 DB 内用 UPDATE ... SET view_count = view_count + 1，避免读-改-写竞态；
	// 同时写入 post_views 事件行，两者在同一事务内提交。
	IncrementViewAtomic(ctx context.Context, postID shared.ID, ipAddress, userAgent string) error
	// FindArchiveYears 返回所有含已发布文章的年份（倒序、去重）。
	// 供公开归档页生成年份索引。
	FindArchiveYears(ctx context.Context, filter BrowseFilter) ([]int, error)
	// FindPublishedByYear 返回指定年份的全部已发布文章（按 published_at 倒序）。
	// 供公开归档页按年懒加载，结果在应用层/前端再按月分组。
	FindPublishedByYear(ctx context.Context, year int, filter BrowseFilter) ([]*Post, error)
	// FindPublishedTagCounts 按来源统计公开文章标签；同一文章对同一标签只计一次。
	FindPublishedTagCounts(ctx context.Context, source string) ([]TagCount, error)

	// --- 历史版本控制 ---
	SaveVersion(ctx context.Context, version *PostVersion) error
	FindVersionsByPostID(ctx context.Context, postID shared.ID) ([]*PostVersion, error)
	// FindVersionsAfter 返回 postID 在 after 之后创建的全部版本快照（created_at 倒序）。
	// 供详情页判定「发布后是否编辑过」与编辑次数（edited_at / edited_version_count）。
	FindVersionsAfter(ctx context.Context, postID shared.ID, after time.Time) ([]*PostVersion, error)
	GetVersionByID(ctx context.Context, versionID shared.ID) (*PostVersion, error)
	// FindCollaboratorIDsByPostID 返回该文章的协同者 ID（按首次编辑时间升序、去重、排除 owner）。
	// 协同者 = 在 post_versions.editor_id 出现过且不等于 posts.author_id 的用户。
	// 从版本历史去重衍生，无独立关联表。
	FindCollaboratorIDsByPostID(ctx context.Context, postID shared.ID) ([]shared.ID, error)
	// FindCollaboratorIDsByPostIDs 批量返回多篇文章的协同者 ID。
	// 返回 map[postID][]collaboratorID，每个 post 内的 ID 按首次编辑时间升序、去重、排除 owner。
	FindCollaboratorIDsByPostIDs(ctx context.Context, postIDs []shared.ID) (map[string][]shared.ID, error)
}

// 领域错误
var (
	ErrNotFound     = shared.NotFound("文章")
	ErrSlugConflict = shared.Conflict("slug 已被占用")
)

// ListFilter 文章列表筛选条件（FindPage 入参，维度正交组合）。
//
// 由调用方按场景组装：前台发布列表传 Status=published + SortPublished（可带
// Tags 单标签）；后台管理传 Status（trashed 取回收站）+ Keyword/Tags +
// SortManual；检索场景传 Keyword + AuthorID + SortUpdated。
type ListFilter struct {
	// Status 状态过滤：draft/scheduled/published/archived 按 status 列过滤；空串或 "all" 不过滤；
	// "trashed" 切 Unscoped 取软删除行（回收站视图）
	Status string
	// ScheduledFrom 定时列表的计划时间下界（含）；nil 不限下界。
	ScheduledFrom *time.Time
	// ScheduledBefore 定时列表的计划时间上界（不含）；nil 不限上界。
	ScheduledBefore *time.Time
	// Tags 标签 slug 列表（AND 关系，文章须同时关联全部标签）；前台单标签浏览传单元素
	Tags []string
	// Source 来源：空串/all 不过滤，original 为原创，repost 为转载。
	Source string
	// Keyword 关键词检索（空格分词多关键词 AND，命中 title/excerpt/content_md 三列，大小写不敏感），空串 = 不过滤
	Keyword string
	// AuthorID 限定作者（检索自己的文章），nil = 不限作者
	AuthorID *shared.ID
	// Sort 非定时列表的排序键，见 SortXxx 常量；空串 = SortCreatedAt。
	Sort string
}

// 列表排序键（ListFilter.Sort；各场景排序语义不同，显式指定而非按筛选推导）。
const (
	// SortPublished 前台发布列表：置顶优先，再按持久化顺序。
	SortPublished = "published"
	// SortManual 后台管理列表与公开列表共享手动顺序。
	SortManual = "manual"
	// SortCreatedAt 创建时间倒序。
	SortCreatedAt = "created_at"
	// SortUpdated 检索场景：更新时间倒序（最近改过的最相关，与后台的 created_at 区分）
	SortUpdated = "updated_at"
)

// BrowseFilter 公开文章与系列章节的浏览条件。
type BrowseFilter struct {
	// Tag 单个标签 slug；空串不限制标签。
	Tag string
	// Source 空串/all 不过滤；original 匹配 NULL/空 canonical_url，repost 匹配非空值。
	Source string
}

func (f BrowseFilter) Validate() error {
	switch f.Source {
	case "", "all", "original", "repost":
		return nil
	default:
		return shared.BadRequest("无效的文章来源")
	}
}

// TagCount 的计数仅包含已发布且未软删除的文章。
type TagCount struct {
	// Slug 标签的稳定标识。
	Slug string
	// Name 标签显示名称。
	Name string
	// Count 去重后的公开文章数。
	Count int64
}
