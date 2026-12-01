package stats

import "context"

// OverviewScope 来自会话的权限；未授权的资源不参与统计查询。
type OverviewScope struct {
	// Comments 允许读取评论创建事件（包括未审核评论）。
	Comments bool
	// Posts 允许读取文章管理状态与按标题归属的浏览量。
	Posts bool
}

// OverviewStats 是同一快照中的后台概览；时间标签采用数据库的自然日。
type OverviewStats struct {
	// Today 是 Days 最后一天，格式 YYYY-MM-DD，不取决于查看者时区。
	Today string `json:"today"`
	// Days 连续覆盖含今天在内的 60 个自然日，按日期升序排列。
	Days []OverviewDay `json:"days"`
	// TotalViews 是未删除的已发布文章累计 view_count，与 Top 同口径。
	TotalViews int64 `json:"total_views"`
	// ViewGoal 仅在设置了正整数里程碑时提供。
	ViewGoal *int64 `json:"view_goal,omitempty"`
	// Posts 无文章管理查看权限时省略。
	Posts *OverviewPosts `json:"posts,omitempty"`
}

// OverviewDay 区分无权查看的计数与零事件的自然日。
type OverviewDay struct {
	// Date 是 YYYY-MM-DD 自然日标签。
	Date string `json:"date"`
	// Views 统计当日全部文章浏览事件（非独立访客）。
	Views int64 `json:"views"`
	// Comments 统计当日创建的评论；无权查看时省略。
	Comments *int64 `json:"comments,omitempty"`
	// Published 是当天仍在公开发布物流中的条目总数，不受标题条数限制。
	Published int64 `json:"published"`
	// Titles 是当日最近至多三项的「类型 · 公开标题」，空日返回空数组。
	Titles []string `json:"titles"`
}

// OverviewPosts 描述文章管理状态；各状态互斥。
type OverviewPosts struct {
	// Total 包含未删除文章的所有状态，包括归档文章。
	Total int64 `json:"total"`
	// Draft 仅指草稿，不包含已定时文章。
	Draft int64 `json:"draft"`
	// Scheduled 是尚未发布的定时文章数。
	Scheduled int64 `json:"scheduled"`
	// Published 是当前已发布文章数，不包含已归档文章。
	Published int64 `json:"published"`
	// MonthNew 按创建时间而非发布时间计算本自然月新增。
	MonthNew int64 `json:"month_new"`
	// Top 只包含累计浏览大于零的已发布文章，按浏览量倒序取前三。
	Top []OverviewTopPost `json:"top"`
}

// OverviewTopPost 是图例进入公开文章所需的最小摘要。
type OverviewTopPost struct {
	// ID 是文章的稳定标识。
	ID string `json:"id"`
	// Slug 指向公开文章，不要求编辑权限。
	Slug string `json:"slug"`
	// Title 是公开文章标题。
	Title string `json:"title"`
	// Views 与 OverviewStats.TotalViews 使用相同的累计浏览字段。
	Views int64 `json:"views"`
}

// OverviewReader 在同一快照聚合已获授权的指标；读失败时不返回部分零值。
type OverviewReader interface {
	ReadOverview(context.Context, OverviewScope) (OverviewStats, error)
}
