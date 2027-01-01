package post

import (
	"context"
	"time"

	"violet-api/internal/domain/shared"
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
	// 默认不加载 content_md 与 content_html，仅 ListFilter.IncludeContent 为 true 时加载 content_md。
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
	// FindArchiveMonths 返回含已发布文章的月份与篇数（倒序），供公开归档页生成年月索引。
	FindArchiveMonths(ctx context.Context, filter BrowseFilter) ([]ArchiveMonth, error)
	// FindPublishedByYear 返回指定年份的全部已发布文章（按 published_at 倒序，不含 content_md/content_html）。
	// 供公开归档页按年懒加载，结果在应用层/前端再按月分组。
	FindPublishedByYear(ctx context.Context, year int, filter BrowseFilter) ([]*Post, error)
	// FindPublishedTagCounts 按来源统计公开文章标签；同一文章对同一标签只计一次。
	FindPublishedTagCounts(ctx context.Context, source string) ([]TagCount, error)

	// --- 历史版本控制 ---
	SaveVersion(ctx context.Context, version *PostVersion) error
	// FindVersionsByPostID 返回文章全部历史版本元数据（created_at 倒序，不含 content_md/content_html）。
	FindVersionsByPostID(ctx context.Context, postID shared.ID) ([]*PostVersion, error)
	// FindVersionsAfter 返回 postID 在 after 之后创建的全部版本元数据（created_at 倒序，不含 content_md/content_html）。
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

// AdminReadRepository 后台文章清单的聚合投影读取端口。
// 独立接口避免非后台场景的仓储桩实现无关方法；由 GORM PostRepository 一并实现。
type AdminReadRepository interface {
	// CountByStatus 按文章状态汇总计数（All 排除回收站，Trashed 单独计软删除行）。
	CountByStatus(ctx context.Context) (StatusCounts, error)
	// FindCommentCountsByPostIDs 批量统计多篇文章的已通过评论数（含自由评论与批注）。
	FindCommentCountsByPostIDs(ctx context.Context, postIDs []shared.ID) (map[string]int64, error)
	// FindSeriesByPostIDs 批量返回多篇文章的所属系列及全书连续章序。
	FindSeriesByPostIDs(ctx context.Context, postIDs []shared.ID) (map[string]PostSeriesMeta, error)
}

// StatusCounts 后台文章各状态数量汇总。
type StatusCounts struct {
	// All 未软删除的全部文章数。
	All int64
	// Published 已发布文章数。
	Published int64
	// Draft 草稿文章数。
	Draft int64
	// Scheduled 定时发布文章数。
	Scheduled int64
	// Archived 已归档文章数。
	Archived int64
	// Trashed 回收站（软删除）文章数。
	Trashed int64
}

// PostSeriesMeta 文章所属系列的摘要与连续章序。
type PostSeriesMeta struct {
	// ID 所属系列 ID。
	ID shared.ID
	// Slug 所属系列 slug。
	Slug string
	// Title 所属系列标题。
	Title string
	// ChapterNo 该文章在系列管理视角下的连续章序（1 起；软删文章不在目录中时为 0）。
	ChapterNo int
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
	// SeriesID 限定所属系列 ID；nil 不按系列过滤（与 WithoutSeries 互斥）。
	SeriesID *shared.ID
	// WithoutSeries 为 true 时仅匹配未归属任何系列的文章。
	WithoutSeries bool
	// Keyword 关键词检索（空格分词多关键词 AND，命中 title/excerpt/content_md 三列，大小写不敏感），空串 = 不过滤
	Keyword string
	// MatchSlug 后台清单额外在 slug 中匹配每个关键词；正文检索不启用。
	MatchSlug bool
	// AuthorID 限定作者（检索自己的文章），nil = 不限作者
	AuthorID *shared.ID
	// Sort 非定时列表的排序键，见 SortXxx 常量；空串 = SortCreatedAt。
	Sort string
	// Order 排序方向："asc" / "desc"；仅对 SortUpdated/SortViews/SortComments 生效，空串按降序。
	Order string
	// IncludeContent 为 true 时在分页结果中加载 content_md（用于检索生成摘要与提取元素）；
	// 默认 false，列表页跳过 content_md 与 content_html 两个大字段。content_html 在分页查询中始终不加载。
	IncludeContent bool
}

// 列表排序键（ListFilter.Sort；各场景排序语义不同，显式指定而非按筛选推导）。
const (
	// SortPublished 前台发布列表：置顶优先，再按持久化顺序。
	SortPublished = "published"
	// SortLatest 按发布时间倒序，不看置顶和手动顺序；系列按最近一章的发布时间。
	SortLatest = "latest"
	// SortManual 后台管理列表与公开列表共享手动顺序。
	SortManual = "manual"
	// SortCreatedAt 创建时间倒序。
	SortCreatedAt = "created_at"
	// SortUpdated 更新时间排序（默认倒序，可切换升序）。
	SortUpdated = "updated_at"
	// SortViews 浏览量排序（默认倒序，可切换升序）。
	SortViews = "view_count"
	// SortComments 已通过评论数排序（默认倒序，可切换升序）。
	SortComments = "comment_count"
)

// ArchiveMonth 某个月已发布的文章数。
type ArchiveMonth struct {
	Year  int
	Month int // 1–12
	Count int
}

// BrowseFilter 公开文章与系列章节的浏览条件。
type BrowseFilter struct {
	// Tag 单个标签 slug；空串不限制标签。
	Tag string
	// Source 空串/all 不过滤；original 匹配 NULL/空 canonical_url，repost 匹配非空值。
	Source string
	// Sort 空串用各列表的默认顺序，SortLatest 按发布时间；归档固定按时间，不看它。
	Sort string
}

func (f BrowseFilter) Validate() error {
	if f.Sort != "" && f.Sort != SortLatest {
		return shared.BadRequest("无效的排序")
	}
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
