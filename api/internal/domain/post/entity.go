// Package post 定义文章聚合的领域模型。
//
// 文章含状态机（draft/scheduled/published/archived）、slug 唯一性、
// 与 Tag 的多对多关联。文章是博客系统的核心聚合。
package post

import (
	"time"

	"violet-api/internal/domain/shared"
)

// 文章状态
const (
	StatusDraft     = "draft"
	StatusScheduled = "scheduled"
	StatusPublished = "published"
	StatusArchived  = "archived"
)

// PostScheduled 首次排期或改期；相同计划不产生重复事件。
type PostScheduled struct {
	shared.BaseEvent
	// Title 文章标题快照。
	Title string
	// ScheduledAt 此次确定的发布时间。
	ScheduledAt time.Time
	// PreviousScheduledAt 改期前的计划，首次排期为空。
	PreviousScheduledAt *time.Time
}

// PostPublished 文章已发布事件
//
// 订阅者：审计服务（记录发布操作）。Title 为文章标题快照。
type PostPublished struct {
	shared.BaseEvent
	// Title 文章标题快照
	Title string
	// PreviousScheduledAt 发布前的计划，普通发布为空。
	PreviousScheduledAt *time.Time
	// Automatic 是否由到期任务补发，而非操作者立即发布。
	Automatic bool
}

// NewPostPublished 构造文章发布事件
func NewPostPublished(postID shared.ID, title string) PostPublished {
	return PostPublished{
		BaseEvent: shared.NewBaseEvent("post.published", postID),
		Title:     title,
	}
}

// PostArchived 文章已归档事件
type PostArchived struct {
	shared.BaseEvent
	// Title 文章标题快照
	Title string
}

// NewPostArchived 构造文章归档事件
func NewPostArchived(postID shared.ID, title string) PostArchived {
	return PostArchived{
		BaseEvent: shared.NewBaseEvent("post.archived", postID),
		Title:     title,
	}
}

// PostRevertedToDraft 文章回退草稿事件（取消发布）
type PostRevertedToDraft struct {
	shared.BaseEvent
	// Title 文章标题快照
	Title string
	// PreviousScheduledAt 被取消的计划，从其他状态回退时为空。
	PreviousScheduledAt *time.Time
}

// NewPostRevertedToDraft 构造文章回退草稿事件
func NewPostRevertedToDraft(postID shared.ID, title string) PostRevertedToDraft {
	return PostRevertedToDraft{
		BaseEvent: shared.NewBaseEvent("post.reverted_to_draft", postID),
		Title:     title,
	}
}

// IsValidStatus 状态合法性
func IsValidStatus(s string) bool {
	switch s {
	case StatusDraft, StatusScheduled, StatusPublished, StatusArchived:
		return true
	}
	return false
}

// IsValidSlug slug 格式校验
func IsValidSlug(s string) bool {
	return shared.IsValidSlug(s)
}

// Post 文章聚合根
type Post struct {
	shared.AggregateRoot

	// id 文章唯一标识
	id shared.ID
	// title 标题（用户可读，可含任意字符；不作为唯一键）
	title string
	// slug URL 友好标识，全局唯一；由 GenerateSlug 从标题生成，需满足 [a-z0-9-] 格式
	slug string
	// contentMD 正文 Markdown 源文本（编辑态，由前端渲染或转 HTML 存档）
	contentMD string
	// contentHTML 由 contentMD 预渲染的 HTML，发布态直接返回以避免运行时渲染
	contentHTML string
	// excerpt 摘要，用于列表与 SEO；为空时由调用方按规则截取正文生成
	excerpt string
	// coverImage 封面图 URL（可为空）
	coverImage string
	// status 文章当前状态（见 Status* 常量）。
	status string
	// authorID 作者用户 ID（文章归属，创建后不变）
	authorID shared.ID
	// viewCount 累计浏览次数（每次 IncrementView 自增）
	viewCount int
	// isFeatured 是否精选文章（前端首页 / 精选位展示）
	isFeatured bool
	// showSignature 是否在文章正文末尾展示作者签名
	showSignature bool
	// allowComments 是否允许对该文章发表自由评论（受站点评论总开关约束）
	allowComments bool
	// allowAnnotations 是否允许对该文章发表划线批注（受站点评论总开关约束）
	allowAnnotations bool
	// seoTitle SEO 专用标题，为空时回退到 title
	seoTitle string
	// seoDescription SEO 专用描述，为空时回退到 excerpt
	seoDescription string
	// publishedAt 发布时间；仅 status=published 时有意义，发布前为 nil
	publishedAt *time.Time
	// scheduledAt 计划发布时间；仅定时状态有值，不作为公开发布时间。
	scheduledAt *time.Time
	// canonicalURL 转载/分发源 URL；nil = 原创，非 nil = 转载（指向原始出处）
	canonicalURL *string
	// tags 关联的标签名列表（存 tag name 而非 ID，是多对多关联的快照）
	tags []string
	// timestamps 创建/更新时间戳（嵌入值对象，见 shared.Timestamps）
	timestamps shared.Timestamps
}

// NewPost 创建新文章（草稿状态）
func NewPost(id, authorID shared.ID, title, slug string) (*Post, error) {
	if title == "" {
		return nil, shared.BadRequest("标题不能为空")
	}
	if !IsValidSlug(slug) {
		return nil, shared.BadRequest("slug 格式无效")
	}
	return &Post{
		id: id, authorID: authorID, title: title, slug: slug,
		status: StatusDraft, viewCount: 0,
		allowComments: true, allowAnnotations: true,
		tags: []string{},
	}, nil
}

// ReconstructPost 从持久化数据重建
func ReconstructPost(id, authorID shared.ID, title, slug, contentMD, contentHTML, excerpt, coverImage, status string, viewCount int, isFeatured, showSignature, allowComments, allowAnnotations bool, seoTitle, seoDescription string, publishedAt, scheduledAt *time.Time, canonicalURL *string, tags []string, createdAt, updatedAt time.Time) *Post {
	if tags == nil {
		tags = []string{}
	}
	return &Post{
		id: id, authorID: authorID, title: title, slug: slug,
		contentMD: contentMD, contentHTML: contentHTML, excerpt: excerpt,
		coverImage: coverImage, status: status, viewCount: viewCount,
		isFeatured: isFeatured, showSignature: showSignature,
		allowComments: allowComments, allowAnnotations: allowAnnotations,
		seoTitle: seoTitle, seoDescription: seoDescription,
		publishedAt: publishedAt, scheduledAt: scheduledAt, canonicalURL: canonicalURL, tags: tags,
		timestamps: shared.Timestamps{CreatedAt: createdAt, UpdatedAt: updatedAt},
	}
}

// CeilScheduleTime 计划及半开窗口边界均向上对齐到可存储的微秒；
// 截断会导致提前发布或将边界另一侧的文章计入查询。
func CeilScheduleTime(at time.Time) time.Time {
	if ns := at.Nanosecond() % 1000; ns != 0 {
		return at.Add(time.Duration(1000 - ns))
	}
	return at
}

// Schedule 仅草稿与定时稿能排期，计划必须严格晚于操作时间。
func (p *Post) Schedule(at, now time.Time) error {
	if p.status != StatusDraft && p.status != StatusScheduled {
		return shared.BadRequest("只有草稿或定时文章可以排期")
	}
	if !at.After(now) {
		return shared.BadRequest("计划发布时间必须在未来")
	}
	at = CeilScheduleTime(at)
	if p.scheduledAt != nil && p.scheduledAt.Equal(at) {
		return nil
	}
	p.RecordEvent(PostScheduled{
		BaseEvent: shared.NewBaseEvent("post.scheduled", p.id), Title: p.title,
		ScheduledAt: at, PreviousScheduledAt: p.scheduledAt,
	})
	p.status = StatusScheduled
	p.scheduledAt = &at
	p.publishedAt = nil
	return nil
}

// Publish 手动发布取操作时间，不沿用计划时间。
func (p *Post) Publish() {
	if p.status != StatusPublished {
		p.publishAt(time.Now(), false)
	}
}

// PublishIfDue 到点后按计划时间发布；重启补发不改变公开时间。
func (p *Post) PublishIfDue(now time.Time) bool {
	if p.status != StatusScheduled || p.scheduledAt == nil || p.scheduledAt.After(now) {
		return false
	}
	p.publishAt(*p.scheduledAt, true)
	return true
}

func (p *Post) publishAt(at time.Time, automatic bool) {
	e := NewPostPublished(p.id, p.title)
	e.PreviousScheduledAt, e.Automatic = p.scheduledAt, automatic
	p.status = StatusPublished
	p.publishedAt, p.scheduledAt = &at, nil
	p.RecordEvent(e)
}

// Archive 归档
func (p *Post) Archive() {
	if p.status == StatusArchived {
		return
	}
	p.status = StatusArchived
	p.scheduledAt = nil
	p.RecordEvent(NewPostArchived(p.id, p.title))
}

// RevertToDraft 回退到草稿
func (p *Post) RevertToDraft() {
	if p.status == StatusDraft {
		return
	}
	p.status = StatusDraft
	e := NewPostRevertedToDraft(p.id, p.title)
	e.PreviousScheduledAt = p.scheduledAt
	p.publishedAt, p.scheduledAt = nil, nil
	p.RecordEvent(e)
}

// IncrementView 浏览量 +1
func (p *Post) IncrementView() { p.viewCount++ }

// SetFeatured 设置精选
func (p *Post) SetFeatured(featured bool) { p.isFeatured = featured }

// SetShowSignature 设置文章末尾作者签名的展示偏好。
func (p *Post) SetShowSignature(show bool) { p.showSignature = show }

// SetAllowComments 设置是否允许对该文章发表自由评论。
func (p *Post) SetAllowComments(allow bool) { p.allowComments = allow }

// SetAllowAnnotations 设置是否允许对该文章发表划线批注。
func (p *Post) SetAllowAnnotations(allow bool) { p.allowAnnotations = allow }

// UpdateContent 更新内容
func (p *Post) UpdateContent(title, contentMD, contentHTML, excerpt, coverImage string) error {
	if title == "" {
		return shared.BadRequest("标题不能为空")
	}
	p.title = title
	p.contentMD = contentMD
	p.contentHTML = contentHTML
	p.excerpt = excerpt
	p.coverImage = coverImage
	return nil
}

// UpdateSlug 更新 slug
func (p *Post) UpdateSlug(slug string) error {
	if !IsValidSlug(slug) {
		return shared.BadRequest("slug 格式无效")
	}
	p.slug = slug
	return nil
}

// UpdateSEO 更新 SEO 字段
func (p *Post) UpdateSEO(title, description string) {
	p.seoTitle = title
	p.seoDescription = description
}

// SetCanonicalURL 设置转载源 URL。传 nil 表示原创，非 nil 表示转载/分发。
func (p *Post) SetCanonicalURL(url *string) {
	p.canonicalURL = url
}

// SetTags 设置标签
func (p *Post) SetTags(tags []string) {
	if tags == nil {
		tags = []string{}
	}
	p.tags = tags
}

// IsPublished 是否已发布
func (p *Post) IsPublished() bool { return p.status == StatusPublished }

// 访问器
func (p *Post) ID() shared.ID           { return p.id }
func (p *Post) Title() string           { return p.title }
func (p *Post) Slug() string            { return p.slug }
func (p *Post) ContentMD() string       { return p.contentMD }
func (p *Post) ContentHTML() string     { return p.contentHTML }
func (p *Post) Excerpt() string         { return p.excerpt }
func (p *Post) CoverImage() string      { return p.coverImage }
func (p *Post) Status() string          { return p.status }
func (p *Post) AuthorID() shared.ID     { return p.authorID }
func (p *Post) ViewCount() int          { return p.viewCount }
func (p *Post) IsFeatured() bool        { return p.isFeatured }
func (p *Post) ShowSignature() bool     { return p.showSignature }
func (p *Post) AllowComments() bool     { return p.allowComments }
func (p *Post) AllowAnnotations() bool  { return p.allowAnnotations }
func (p *Post) SEOTitle() string        { return p.seoTitle }
func (p *Post) SEODescription() string  { return p.seoDescription }
func (p *Post) PublishedAt() *time.Time { return p.publishedAt }
func (p *Post) ScheduledAt() *time.Time { return p.scheduledAt }
func (p *Post) CanonicalURL() *string   { return p.canonicalURL }
func (p *Post) Tags() []string          { return p.tags }
func (p *Post) CreatedAt() time.Time    { return p.timestamps.CreatedAt }
func (p *Post) UpdatedAt() time.Time    { return p.timestamps.UpdatedAt }

// MarkPersisted 写回仓储保存的时间戳，供同一实例的下一次条件更新使用。
func (p *Post) MarkPersisted(createdAt, updatedAt time.Time) {
	p.timestamps = shared.Timestamps{CreatedAt: createdAt, UpdatedAt: updatedAt}
}
