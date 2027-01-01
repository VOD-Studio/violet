// Package post 提供 application 层用例。
package post

import (
	"bytes"
	"cmp"
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	readability "codeberg.org/readeck/go-readability/v2"
	"github.com/rs/zerolog/log"
	"golang.org/x/net/html"

	"violet-api/internal/application/markdown"
	appshared "violet-api/internal/application/shared"
	"violet-api/internal/brand"
	"violet-api/internal/domain/permission"
	domain "violet-api/internal/domain/post"
	domainpublication "violet-api/internal/domain/publication"
	domainsettings "violet-api/internal/domain/settings"
	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	userdomain "violet-api/internal/domain/user"
	"violet-api/internal/infrastructure/ssrf"
	"violet-api/internal/middleware"
)

// PostPermissionChecker 权限检查端口（避免直接依赖 service 包）
type PostPermissionChecker interface {
	HasPermission(role string, isRoot bool, codes ...string) bool
}

// PublicationTransaction 暴露同一事务中的文章与发布物 adapter。
type PublicationTransaction interface {
	// 锁持有至事务结束；活跃行排除回收站，到期批次跳过其他事务已锁的行。
	LockActivePost(context.Context, shared.ID) (*domain.Post, error)
	LockDuePosts(context.Context, time.Time, int) ([]*domain.Post, error)
	SavePostStatus(context.Context, *domain.Post) error
	Posts() domain.PostRepository
	Publications() domainpublication.Writer
}

// PublicationUnitOfWork 保证文章状态与发布物投影原子提交。
type PublicationUnitOfWork interface {
	Do(ctx context.Context, fn func(PublicationTransaction) error) error
}

// PostDTO 文章读模型
type PostDTO struct {
	ID               string         `json:"id"`
	Title            string         `json:"title"`
	Slug             string         `json:"slug"`
	ContentMD        string         `json:"content_md"`
	ContentHTML      string         `json:"content_html"`
	Excerpt          string         `json:"excerpt"`
	CoverImage       string         `json:"cover_image"`
	Status           string         `json:"status"`
	AuthorID         string         `json:"author_id"`
	Author           *AuthorDTO     `json:"author,omitempty"`        // 文章所有者（Owner）
	Collaborators    []*AuthorDTO   `json:"collaborators,omitempty"` // 协同者列表（编辑过但非所有者），按首次编辑时间排序
	ViewCount        int            `json:"view_count"`
	IsFeatured       bool           `json:"is_featured"`
	ShowSignature    bool           `json:"show_signature"`
	AllowComments    bool           `json:"allow_comments"`
	AllowAnnotations bool           `json:"allow_annotations"`
	SEOTitle         string         `json:"seo_title"`
	SEODescription   string         `json:"seo_description"`
	PublishedAt      string         `json:"published_at,omitempty"`
	ScheduledAt      string         `json:"scheduled_at,omitempty"` // 仅定时状态返回（RFC3339）。
	Series           *PostSeriesDTO `json:"series,omitempty"`       // 仅后台详情返回所属系列及全书章序。
	// EditedAt 发布后最近一次版本快照时间（RFC3339）；空串=发布后未编辑过。
	// 判据是 post_versions 而非 posts.updated_at：后者会被精选、标签等元数据操作刷新，误报编辑。
	EditedAt           string   `json:"edited_at,omitempty"`
	EditedVersionCount int      `json:"edited_version_count,omitempty"`
	// ReadingMinutes 按正文字数估算的阅读分钟数，至少为 1。
	ReadingMinutes     int      `json:"reading_minutes"`
	CanonicalURL       *string  `json:"canonical_url,omitempty"` // 转载源 URL；nil/缺省 = 原创，非空 = 转载
	Tags               []string `json:"tags"`
	CreatedAt          string   `json:"created_at"`
	UpdatedAt          string   `json:"updated_at"`
}

// PostVersionDTO 文章版本 DTO
type PostVersionDTO struct {
	ID        string     `json:"id"`
	PostID    string     `json:"post_id"`
	Title     string     `json:"title"`
	ContentMD string     `json:"content_md,omitempty"` // 列表时不返回长文本
	Tags      []string   `json:"tags"`
	EditorID  string     `json:"editor_id"`        // 编辑这一版的操作人 ID
	Editor    *AuthorDTO `json:"editor,omitempty"` // 编辑者信息（用户名+头像），按 editor_id 批量填充
	Summary   string     `json:"summary"`
	CreatedAt string     `json:"created_at"`
}

// AuthorDTO 文章作者信息，列表与详情按 author_id 批量/单个填充
type AuthorDTO struct {
	Username  string `json:"username"`
	AvatarURL string `json:"avatar_url"`
}

// PostSeriesDTO 文章所属系列的摘要与连续章序。
type PostSeriesDTO struct {
	ID        string `json:"id"`
	Slug      string `json:"slug"`
	Title     string `json:"title"`
	ChapterNo int    `json:"chapter_no,omitempty"` // 1 起连续章序；软删除文章不在目录中时省略
}

// PostStatusCountsDTO 后台文章按状态聚合计数。
type PostStatusCountsDTO struct {
	All       int64 `json:"all"`
	Published int64 `json:"published"`
	Draft     int64 `json:"draft"`
	Scheduled int64 `json:"scheduled"`
	Archived  int64 `json:"archived"`
	Trashed   int64 `json:"trashed"`
}

// PostListItemDTO 文章列表项，不含正文，避免响应过大。
// ListPublished 与 ListAll 共用；详情接口仍返回完整 PostDTO。
type PostListItemDTO struct {
	ID           string `json:"id"`
	Slug         string `json:"slug"`
	Title        string `json:"title"`
	Excerpt      string `json:"excerpt"`
	CoverImage   string `json:"cover_image"`
	Status       string `json:"status"`
	IsFeatured   bool   `json:"is_featured"`
	ViewCount    int    `json:"view_count"`
	CommentCount int64  `json:"comment_count"`

	// ReadingMinutes 按正文字数估算的阅读分钟数。
	ReadingMinutes int `json:"reading_minutes"`

	PublishedAt   string         `json:"published_at,omitempty"`
	ScheduledAt   string         `json:"scheduled_at,omitempty"`
	UpdatedAt     string         `json:"updated_at,omitempty"`
	CanonicalURL  *string        `json:"canonical_url,omitempty"` // nil/缺省/空串为原创，非空为转载来源
	Series        *PostSeriesDTO `json:"series,omitempty"`        // 仅后台列表返回所属系列及全书章序。
	Tags          []string       `json:"tags"`
	AuthorID      string         `json:"author_id"` // 文章作者 ID（前端判断所有权，控制操作按钮）
	Author        *AuthorDTO     `json:"author,omitempty"`
	Collaborators []*AuthorDTO   `json:"collaborators,omitempty"` // 协同者列表（编辑过但非所有者），按首次编辑时间排序
}

// ArchiveItemDTO 归档文章项（精简字段，不含正文，避免响应过大）。
// 归档页一次拉取某年全部文章，故仅携带展示所需字段。
type ArchiveItemDTO struct {
	ID          string   `json:"id"`           // 文章 ID
	Slug        string   `json:"slug"`         // URL slug（用于跳转详情）
	Title       string   `json:"title"`        // 标题
	Excerpt     string   `json:"excerpt"`      // 摘要
	CoverImage  string   `json:"cover_image"`  // 封面图 URL
	Tags        []string `json:"tags"`         // 标签名列表
	PublishedAt string   `json:"published_at"` // 发布时间（RFC3339）
}

// ArchiveMonthDTO 某个月的已发布文章数。
type ArchiveMonthDTO struct {
	Year  int `json:"year"`
	Month int `json:"month"` // 1–12
	Count int `json:"count"`
}

// ArchiveIndexDTO 归档索引：哪些年、哪些月有文章，不含文章本身。
type ArchiveIndexDTO struct {
	Years  []int             `json:"years"`  // 有文章的年份（倒序）
	Months []ArchiveMonthDTO `json:"months"` // 有文章的月份及篇数（倒序）
}

// ArchiveYearDTO 某年的归档数据。
// Items 为该年全部已发布文章的扁平倒序列表，月份分组由前端完成。
type ArchiveYearDTO struct {
	Year  int              `json:"year"`  // 年份
	Count int              `json:"count"` // 该年文章数
	Items []ArchiveItemDTO `json:"items"` // 该年全部文章（倒序）
}

// Service 文章用例服务
type Service struct {
	repo           domain.PostRepository
	userRepo       userdomain.UserRepository
	perm           PostPermissionChecker
	settingsStore  domainsettings.SettingsStore
	bus            appshared.EventBus
	publicationUOW PublicationUnitOfWork
	mediaRefs      domainupload.ReferenceSyncer
}

// WithMediaRefs 注入权威素材引用同步器，维护文章封面、正文及可恢复历史版本的素材引用。
func (s *Service) WithMediaRefs(syncer domainupload.ReferenceSyncer) *Service {
	s.mediaRefs = syncer
	return s
}

type txContextProvider interface {
	TxContext(ctx context.Context) context.Context
}

func txCtxOf(ctx context.Context, tx PublicationTransaction) context.Context {
	if p, ok := tx.(txContextProvider); ok {
		return p.TxContext(ctx)
	}
	return ctx
}

type postRefSnapshot struct {
	id        string
	title     string
	cover     string
	contentMD string
	contentHL string
	published bool
	deleted   bool
}

func snapshotPostRefs(p *domain.Post, deleted bool) postRefSnapshot {
	return postRefSnapshot{
		id:        p.ID().String(),
		title:     p.Title(),
		cover:     p.CoverImage(),
		contentMD: p.ContentMD(),
		contentHL: p.ContentHTML(),
		published: p.IsPublished(),
		deleted:   deleted,
	}
}

func (s *Service) syncPostRefSnapshot(ctx context.Context, snap postRefSnapshot, derefReason string) error {
	if s.mediaRefs == nil || snap.id == "" {
		return nil
	}
	prot := domainupload.RefProtectionPublished
	title := snap.title
	switch {
	case snap.deleted:
		prot = domainupload.RefProtectionHistory
		title += "（回收站）"
	case !snap.published:
		prot = domainupload.RefProtectionDraft
	}
	href := "/admin/posts/" + snap.id + "/edit"
	if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerPost,
		OwnerID:    snap.id,
		Field:      "cover_image",
		Protection: prot,
		OwnerTitle: title,
		OwnerHref:  href,
	}, domainupload.ReferenceTarget{URLs: []string{snap.cover}}, derefReason); err != nil {
		return err
	}
	return s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerPost,
		OwnerID:    snap.id,
		Field:      "content",
		Protection: prot,
		OwnerTitle: title,
		OwnerHref:  href,
	}, domainupload.ReferenceTarget{Texts: []string{snap.contentMD, snap.contentHL}}, derefReason)
}

func (s *Service) syncPostRefs(ctx context.Context, p *domain.Post, deleted bool, derefReason string) error {
	if s.mediaRefs == nil || p == nil {
		return nil
	}
	return s.syncPostRefSnapshot(ctx, snapshotPostRefs(p, deleted), derefReason)
}

func (s *Service) syncPostVersionRef(ctx context.Context, v *domain.PostVersion) {
	if s.mediaRefs == nil || v == nil {
		return
	}
	_ = s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerPostVersion,
		OwnerID:    v.ID().String(),
		Field:      "revision",
		Protection: domainupload.RefProtectionHistory,
		OwnerTitle: v.Title() + " · 历史版本",
		OwnerHref:  "/admin/posts/" + v.PostID().String() + "/edit",
	}, domainupload.ReferenceTarget{
		URLs:  []string{v.CoverImage()},
		Texts: []string{v.ContentMD(), v.ContentHTML()},
	}, "")
}

// NewService 构造文章用例服务
//
// userRepo 用于按 author_id 填充 PostDTO.Author，nil 时跳过填充。
// perm 用于所有权鉴权：操作他人文章需对应权限码，操作自己的靠所有权放行。
// settingsStore 用于 import-url 的「AI 还原公式」读取 llm_* 配置，nil 时禁用 AI 还原。
// publicationUOW 负责文章公开状态与发布物投影的原子写入。
func NewService(repo domain.PostRepository, userRepo userdomain.UserRepository, perm PostPermissionChecker, settingsStore domainsettings.SettingsStore, bus appshared.EventBus, publicationUOW PublicationUnitOfWork) *Service {
	return &Service{
		repo: repo, userRepo: userRepo, perm: perm, settingsStore: settingsStore,
		bus: bus, publicationUOW: publicationUOW,
	}
}

// canModify 判断操作者是否有权修改指定文章
//
// 放行规则（任一满足）：
//   - 内置超管（通配短路）
//   - 操作者是文章作者（所有权放行）
//   - 操作者拥有指定权限码
func (s *Service) canModify(ctx context.Context, p *domain.Post, code string) bool {
	opID := middleware.GetUserID(ctx)
	return (opID != "" && opID == p.AuthorID().String()) || s.hasPermission(ctx, code)
}

func (s *Service) hasPermission(ctx context.Context, code string) bool {
	isRoot := middleware.GetUserIsRoot(ctx)
	return isRoot || (s.perm != nil && s.perm.HasPermission(middleware.GetUserRole(ctx), isRoot, code))
}

// GetPublishedBySlug 是公开详情的唯一读取入口；未发布、已删除与不存在不可区分。
func (s *Service) GetPublishedBySlug(ctx context.Context, slug string) (PostDTO, error) {
	p, err := s.repo.FindBySlug(ctx, slug)
	if err != nil {
		return PostDTO{}, err
	}
	if !p.IsPublished() {
		return PostDTO{}, domain.ErrNotFound
	}
	return s.detailDTO(ctx, p), nil
}

// GetBySlugForAuthor 按 slug 获取当前操作者（PAT 持有人）自己的文章（任意状态）。
// 用于 MCP polish_draft prompt：读自己的草稿做润色编排。非持有人/不存在统一
// 返回 ErrNotFound（不区分，防所有权枚举）。所有权校验依赖 ctx 的 operator
// （middleware.UserIDKey，由 MCP tool 的 ctxWithOperator 注入）。
func (s *Service) GetBySlugForAuthor(ctx context.Context, slug string) (PostDTO, error) {
	p, err := s.repo.FindBySlug(ctx, slug)
	if err != nil {
		return PostDTO{}, err
	}
	if !s.canModify(ctx, p, "") {
		return PostDTO{}, domain.ErrNotFound
	}
	return s.detailDTO(ctx, p), nil
}

// GetPublishedByID 按 ID 获取已发布文章；draft/archived/软删除/不存在统一 ErrNotFound（与 GetPublishedBySlug 同语义）。
func (s *Service) GetPublishedByID(ctx context.Context, id string) (PostDTO, error) {
	pid, err := shared.ParseID(id)
	if err != nil {
		return PostDTO{}, domain.ErrNotFound
	}
	// FindActiveByID（非 Unscoped）排除回收站行；FindByID 会把软删除已发布文仍当 published。
	p, err := s.repo.FindActiveByID(ctx, pid)
	if err != nil {
		return PostDTO{}, err
	}
	if !p.IsPublished() {
		return PostDTO{}, domain.ErrNotFound
	}
	return s.detailDTO(ctx, p), nil
}

func (s *Service) GetByID(ctx context.Context, id string) (PostDTO, error) {
	pid, err := shared.ParseID(id)
	if err != nil {
		return PostDTO{}, err
	}
	p, err := s.repo.FindByID(ctx, pid)
	if err != nil {
		return PostDTO{}, err
	}
	dto := s.detailDTO(ctx, p)
	if adminRepo, ok := s.repo.(domain.AdminReadRepository); ok {
		if seriesMap, err := adminRepo.FindSeriesByPostIDs(ctx, []shared.ID{p.ID()}); err == nil {
			if meta, ok := seriesMap[dto.ID]; ok {
				dto.Series = toPostSeriesDTO(meta)
			}
		}
	}
	return dto, nil
}

func (s *Service) detailDTO(ctx context.Context, p *domain.Post) PostDTO {
	dtos := []PostDTO{toDTO(p)}
	s.fillAuthor(ctx, dtos)
	s.fillCollaborators(ctx, &dtos[0])
	dto := dtos[0]
	// 编辑标记只看发布后的版本快照；查询失败降级为「未编辑」，不阻塞详情返回。
	if published := p.PublishedAt(); published != nil {
		if versions, err := s.repo.FindVersionsAfter(ctx, p.ID(), *published); err == nil && len(versions) > 0 {
			dto.EditedAt = versions[0].CreatedAt().Format(time.RFC3339)
			dto.EditedVersionCount = len(versions)
		}
	}
	return dto
}

// ListPublished 分页列出已发布文章（前台），返回不含正文的列表项，避免响应过大。
// 默认精选（置顶）优先，再按持久化手动顺序；filter.Sort 可改为按发布时间。
func (s *Service) ListPublished(ctx context.Context, filter domain.BrowseFilter, q shared.PageQuery) (shared.PageResult[PostListItemDTO], error) {
	if err := filter.Validate(); err != nil {
		return shared.PageResult[PostListItemDTO]{}, err
	}
	var tags []string
	if filter.Tag != "" {
		tags = []string{filter.Tag}
	}
	return s.listPage(ctx, domain.ListFilter{
		Status: domain.StatusPublished, Tags: tags, Source: filter.Source, Sort: cmp.Or(filter.Sort, domain.SortPublished),
	}, q, false)
}

type PublishedTagDTO struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
	// Count 当前来源下已发布且未软删除的文章数，同一文章只计一次。
	Count int64 `json:"count"`
}

func (s *Service) ListPublishedTags(ctx context.Context, source string) ([]PublishedTagDTO, error) {
	if err := (domain.BrowseFilter{Source: source}).Validate(); err != nil {
		return nil, err
	}
	counts, err := s.repo.FindPublishedTagCounts(ctx, source)
	if err != nil {
		return nil, err
	}
	dtos := make([]PublishedTagDTO, 0, len(counts))
	for _, count := range counts {
		dtos = append(dtos, PublishedTagDTO{Slug: count.Slug, Name: count.Name, Count: count.Count})
	}
	return dtos, nil
}

// ListAll 分页列出所有文章（后台，含回收站视图），返回不含正文的列表项。
// keyword 标题+slug+正文搜索（空格分词 AND）；tags 为标签 slug 列表（AND 关系）；
// 支持 source（original/repost）、series_id 过滤及 manual/updated_at/view_count/comment_count 排序。
func (s *Service) ListAll(ctx context.Context, filter domain.ListFilter, q shared.PageQuery) (shared.PageResult[PostListItemDTO], error) {
	if err := (domain.BrowseFilter{Source: filter.Source}).Validate(); err != nil {
		return shared.PageResult[PostListItemDTO]{}, err
	}
	if filter.ScheduledFrom != nil || filter.ScheduledBefore != nil {
		if filter.Status != domain.StatusScheduled || filter.ScheduledFrom == nil || filter.ScheduledBefore == nil ||
			!filter.ScheduledFrom.Before(*filter.ScheduledBefore) {
			return shared.PageResult[PostListItemDTO]{}, shared.BadRequest("定时窗口须在定时状态下同时指定起止时间，且起点早于终点")
		}
	}
	switch filter.Sort {
	case "", domain.SortManual:
		filter.Sort = domain.SortManual
	case domain.SortUpdated, domain.SortViews, domain.SortComments:
	default:
		return shared.PageResult[PostListItemDTO]{}, shared.BadRequest("无效的排序字段")
	}
	switch strings.ToLower(filter.Order) {
	case "", "asc", "desc":
	default:
		return shared.PageResult[PostListItemDTO]{}, shared.BadRequest("无效的排序方向")
	}
	filter.MatchSlug = true
	return s.listPage(ctx, filter, q, true)
}

// CountByStatus 返回后台各状态文章数量（回收站单独计软删除行）。
func (s *Service) CountByStatus(ctx context.Context) (PostStatusCountsDTO, error) {
	adminRepo, ok := s.repo.(domain.AdminReadRepository)
	if !ok {
		return PostStatusCountsDTO{}, nil
	}
	counts, err := adminRepo.CountByStatus(ctx)
	if err != nil {
		return PostStatusCountsDTO{}, err
	}
	return PostStatusCountsDTO{
		All:       counts.All,
		Published: counts.Published,
		Draft:     counts.Draft,
		Scheduled: counts.Scheduled,
		Archived:  counts.Archived,
		Trashed:   counts.Trashed,
	}, nil
}

// listPage 共享文章与评论数投影；全状态系列与章序仅为后台清单加载。
func (s *Service) listPage(ctx context.Context, filter domain.ListFilter, q shared.PageQuery, includeAdminSeries bool) (shared.PageResult[PostListItemDTO], error) {
	result, err := s.repo.FindPage(ctx, filter, q)
	if err != nil {
		return shared.PageResult[PostListItemDTO]{}, err
	}
	dtos := toListItemDTOs(result.Items)
	s.fillListItemAuthor(ctx, dtos)
	s.fillListItemCollaborators(ctx, dtos)
	s.fillListItemMeta(ctx, result.Items, dtos, includeAdminSeries)
	return shared.NewPageResult(shared.PageQuery{Page: result.Page, Limit: result.Limit}, dtos, result.Total), nil
}

// CreateInput 创建文章入参
type CreateInput struct {
	AuthorID         string
	Title            string
	Slug             string
	ContentMD        string
	ContentHTML      string
	Excerpt          string
	CoverImage       string
	SEOTitle         string
	SEODescription   string
	CanonicalURL     *string // 转载源 URL；nil = 原创，非 nil = 转载
	Tags             []string
	IsFeatured       bool
	ShowSignature    bool
	AllowComments    *bool // nil 时默认允许评论
	AllowAnnotations *bool // nil 时默认允许批注
}

// Create 创建文章
func (s *Service) Create(ctx context.Context, in CreateInput) (PostDTO, error) {
	authorID, err := shared.ParseID(in.AuthorID)
	if err != nil {
		return PostDTO{}, err
	}
	if in.CanonicalURL != nil && !validImportURL(*in.CanonicalURL, "") {
		return PostDTO{}, shared.BadRequest("转载原文地址须为有效的 http(s) URL")
	}
	// slug 冲突时自动追加 -2/-3/… 直到不冲突(上限 99),不再直接报错
	// 让用户手改。多篇文章同标题(如多篇「随笔」)能各自拿到可用 slug。
	// 空 slug（订阅导入等调用方）按标题自动生成，兑现 GenerateSlug 兜底契约。
	slug := in.Slug
	if slug == "" {
		slug = domain.GenerateSlug(in.Title)
	}
	slug, err = resolveSlugConflict(ctx, s.repo, slug)
	if err != nil {
		return PostDTO{}, err
	}
	p, err := domain.NewPost(shared.NewID(), authorID, in.Title, slug)
	if err != nil {
		return PostDTO{}, err
	}
	markdown.EnsureHTML(&in.ContentHTML, in.ContentMD)
	if err := p.UpdateContent(in.Title, in.ContentMD, in.ContentHTML, in.Excerpt, in.CoverImage); err != nil {
		return PostDTO{}, err
	}
	p.UpdateSEO(in.SEOTitle, in.SEODescription)
	p.SetCanonicalURL(in.CanonicalURL)
	p.SetTags(in.Tags)
	p.SetFeatured(in.IsFeatured)
	p.SetShowSignature(in.ShowSignature)
	if in.AllowComments != nil {
		p.SetAllowComments(*in.AllowComments)
	}
	if in.AllowAnnotations != nil {
		p.SetAllowAnnotations(*in.AllowAnnotations)
	}
	if err := s.repo.Save(ctx, p); err != nil {
		return PostDTO{}, err
	}
	if err := s.syncPostRefs(ctx, p, false, ""); err != nil {
		_ = s.repo.HardDelete(ctx, p.ID())
		if s.mediaRefs != nil {
			_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerPost, p.ID().String(), "文章创建引用同步失败回滚")
		}
		return PostDTO{}, err
	}
	// 创建初始版本快照
	v := domain.NewPostVersion(p, authorID, "初始版本")
	if err := s.repo.SaveVersion(ctx, v); err == nil {
		s.syncPostVersionRef(ctx, v)
	}
	return toDTO(p), nil
}

const reservedSeriesSlug = "series"

// resolveSlugConflict 对已占用的 slug 和系列目录保留名追加 -2/-3/-4… 直到不冲突。
// 上限 99(避免极端情况死循环);超过仍冲突则返回 ErrSlugConflict。
//
// 注意:ExistsBySlug 不排除当前编辑文章自身,调用方需在 slug 未变时
// 短路(Update 的 in.Slug != p.Slug() 判断),避免误判自身冲突。
func resolveSlugConflict(ctx context.Context, repo domain.PostRepository, slug string) (string, error) {
	if slug != reservedSeriesSlug {
		exists, err := repo.ExistsBySlug(ctx, slug)
		if err != nil {
			return "", err
		}
		if !exists {
			return slug, nil
		}
	}
	for i := 2; i <= 99; i++ {
		candidate := fmt.Sprintf("%s-%d", slug, i)
		exists, err := repo.ExistsBySlug(ctx, candidate)
		if err != nil {
			return "", err
		}
		if !exists {
			return candidate, nil
		}
	}
	return "", domain.ErrSlugConflict
}

// UpdateInput 更新文章入参
type UpdateInput struct {
	ID                   string
	Title                string
	Slug                 string
	ContentMD            string
	ContentHTML          string
	Excerpt              string
	CoverImage           string
	SEOTitle             string
	SEODescription       string
	CanonicalURL         *string // 转载源 URL；nil = 原创，非 nil = 转载
	PreserveCanonicalURL bool    // 请求未携带 canonical_url 时保持原值；显式传 null/空串才切回原创。
	Tags                 []string
	IsFeatured           bool
	ShowSignature        bool
	AllowComments        *bool // nil 时保持原值
	AllowAnnotations     *bool // nil 时保持原值
}

// Update 更新文章
func (s *Service) Update(ctx context.Context, in UpdateInput, operatorID string) error {
	pid, err := shared.ParseID(in.ID)
	if err != nil {
		return err
	}
	opID, err := shared.ParseID(operatorID)
	if err != nil {
		return err
	}
	if !in.PreserveCanonicalURL && in.CanonicalURL != nil && !validImportURL(*in.CanonicalURL, "") {
		return shared.BadRequest("转载原文地址须为有效的 http(s) URL")
	}
	markdown.EnsureHTML(&in.ContentHTML, in.ContentMD)
	var snapshot *domain.PostVersion
	var prevRefs *postRefSnapshot
	refsTouched := false
	updatedPost, err := s.mutateActive(ctx, pid, func(tx PublicationTransaction, p *domain.Post) error {
		if !s.canModify(ctx, p, "post:update") {
			return shared.Forbidden("无权编辑他人文章")
		}
		orig := snapshotPostRefs(p, false)
		prevRefs = &orig
		if in.Slug != "" && in.Slug != p.Slug() {
			slug, err := resolveSlugConflict(ctx, tx.Posts(), in.Slug)
			if err != nil {
				return err
			}
			if err := p.UpdateSlug(slug); err != nil {
				return err
			}
		}
		newVersion := p.ContentMD() != in.ContentMD || p.Title() != in.Title
		if err := p.UpdateContent(in.Title, in.ContentMD, in.ContentHTML, in.Excerpt, in.CoverImage); err != nil {
			return err
		}
		p.UpdateSEO(in.SEOTitle, in.SEODescription)
		if !in.PreserveCanonicalURL {
			p.SetCanonicalURL(in.CanonicalURL)
		}
		p.SetTags(in.Tags)
		p.SetFeatured(in.IsFeatured)
		p.SetShowSignature(in.ShowSignature)
		if in.AllowComments != nil {
			p.SetAllowComments(*in.AllowComments)
		}
		if in.AllowAnnotations != nil {
			p.SetAllowAnnotations(*in.AllowAnnotations)
		}
		refsTouched = true
		txCtx := txCtxOf(ctx, tx)
		if err := s.syncPostRefs(txCtx, p, false, "文章内容更新"); err != nil {
			return err
		}
		if err := saveWithPublication(ctx, tx, p); err != nil {
			return err
		}
		if newVersion {
			snapshot = domain.NewPostVersion(p, opID, "自动保存")
		}
		return nil
	})
	if err != nil {
		// 非事务性测试桩场景回退补偿；真实 GORM UoW 下 syncPostRefs 已随同一 PostgreSQL 事务原子回滚。
		if refsTouched && prevRefs != nil {
			_ = s.syncPostRefSnapshot(ctx, *prevRefs, "文章更新失败回滚")
		}
		return err
	}
	if snapshot != nil {
		if verr := s.repo.SaveVersion(ctx, snapshot); verr == nil {
			s.syncPostVersionRef(ctx, snapshot)
		}
	}
	_ = updatedPost
	return nil
}

// SetFeatured 设置文章精选标记（后台）
func (s *Service) SetFeatured(ctx context.Context, id string, featured bool) (PostDTO, error) {
	pid, err := shared.ParseID(id)
	if err != nil {
		return PostDTO{}, err
	}
	p, err := s.setFeatured(ctx, pid, featured)
	if err != nil {
		return PostDTO{}, err
	}
	return toDTO(p), nil
}

func (s *Service) setFeatured(ctx context.Context, id shared.ID, featured bool) (*domain.Post, error) {
	// 加精是运营动作，仅权限码控制，不放行所有权。
	if !s.hasPermission(ctx, permission.PostPublish.String()) {
		return nil, shared.Forbidden("无权设置精选")
	}
	return s.mutateActive(ctx, id, func(tx PublicationTransaction, p *domain.Post) error {
		p.SetFeatured(featured)
		return saveWithPublication(ctx, tx, p)
	})
}

// Publish 发布文章
func (s *Service) Publish(ctx context.Context, id string) error {
	pid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	_, err = s.changeStatus(ctx, pid, domain.StatusPublished, nil)
	return err
}

// UpdateStatus 发布权限也用于新增、调整和取消定时；目标时间必须是绝对时间。
func (s *Service) UpdateStatus(ctx context.Context, id, status string, at *time.Time) (PostDTO, error) {
	pid, err := shared.ParseID(id)
	if err != nil {
		return PostDTO{}, err
	}
	p, err := s.changeStatus(ctx, pid, status, at)
	if err != nil {
		return PostDTO{}, err
	}
	return toDTO(p), nil
}

func (s *Service) changeStatus(ctx context.Context, id shared.ID, status string, at *time.Time) (*domain.Post, error) {
	if !domain.IsValidStatus(status) || (status == domain.StatusScheduled) != (at != nil) {
		return nil, shared.BadRequest("仅定时状态需要计划发布时间")
	}
	return s.mutateActive(ctx, id, func(tx PublicationTransaction, p *domain.Post) error {
		if !s.canModify(ctx, p, "post:publish") {
			return shared.Forbidden("无权修改他人文章状态")
		}
		switch status {
		case domain.StatusPublished:
			p.Publish()
		case domain.StatusArchived:
			p.Archive()
		case domain.StatusDraft:
			p.RevertToDraft()
		case domain.StatusScheduled:
			if err := p.Schedule(*at, time.Now()); err != nil {
				return err
			}
		}
		if err := saveStatusWithPublication(ctx, tx, p); err != nil {
			return err
		}
		_ = s.syncPostRefs(txCtxOf(ctx, tx), p, false, "文章状态变更")
		return nil
	})
}

// IncrementView 浏览量 +1（含浏览事件记录，供 admin 趋势统计）
// 通过 IncrementViewAtomic 在 DB 内原子自增并记录事件（单事务），保证一致性与并发安全。
func (s *Service) IncrementView(ctx context.Context, id, ipAddress, userAgent string) error {
	pid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	return s.repo.IncrementViewAtomic(ctx, pid, ipAddress, userAgent)
}

// Delete 删除文章 (软删除)
func (s *Service) Delete(ctx context.Context, id string) error {
	pid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	return s.deletePost(ctx, pid)
}

// Restore 恢复已删除的文章
func (s *Service) Restore(ctx context.Context, id string) error {
	pid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	return s.restorePost(ctx, pid)
}

// HardDelete 彻底删除文章
func (s *Service) HardDelete(ctx context.Context, id string) error {
	pid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	return s.hardDeletePost(ctx, pid, false)
}

// DiscardDraft 由作者本人物理删除刚建的草稿，供其他模块在后续步骤失败时回滚。
func (s *Service) DiscardDraft(ctx context.Context, id string) error {
	pid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	return s.hardDeletePost(ctx, pid, true)
}

func (s *Service) hardDeletePost(ctx context.Context, id shared.ID, allowOwner bool) error {
	var versionIDs []string
	if s.mediaRefs != nil {
		if versions, verr := s.repo.FindVersionsByPostID(ctx, id); verr == nil {
			for _, v := range versions {
				versionIDs = append(versionIDs, v.ID().String())
			}
		}
	}
	if err := s.publicationUOW.Do(ctx, func(tx PublicationTransaction) error {
		p, err := tx.Posts().FindByID(ctx, id) // 包含回收站；仅取不可变的所有权，不回写快照。
		if err != nil {
			return err
		}
		// 单篇不可恢复删除严格要求权限，批量沿用既有逐篇所有权放行。
		canDeleteAsOwner := allowOwner && p.AuthorID().String() == middleware.GetUserID(ctx)
		if !canDeleteAsOwner && !s.hasPermission(ctx, "post:delete") {
			return shared.Forbidden("无权彻底删除文章")
		}
		if err := tx.Posts().HardDelete(ctx, id); err != nil {
			return err
		}
		return tx.Publications().Delete(ctx, domainpublication.KindArticle, id)
	}); err != nil {
		return err
	}
	if s.mediaRefs != nil {
		_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerPost, id.String(), "文章彻底删除")
		for _, vid := range versionIDs {
			_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerPostVersion, vid, "文章彻底删除")
		}
	}
	return nil
}

// BatchActionInput 批量操作入参。
// Action 取值：delete|hard_delete|publish|archive|restore|feature|unfeature。
type BatchActionInput struct {
	IDs    []string
	Action string
}

// deletedAuthorName 已注销作者在文章作者位的占位名
// （与评论/推文域占位同值；本地定义避免跨 feature 依赖）。
const deletedAuthorName = "已注销用户"

// BatchAction 对多篇文章执行同一操作，返回成功操作数。
//
// 先验证整批入参。逐篇复用单篇命令，在持锁的新状态上判断权限并执行；
// 无权、不存在或变更失败只跳过该篇。
func (s *Service) BatchAction(ctx context.Context, in BatchActionInput) (int, error) {
	switch in.Action {
	case "delete", "hard_delete", "restore", "publish", "archive", "feature", "unfeature":
	default:
		return 0, shared.BadRequest("无效的批量操作类型")
	}
	if len(in.IDs) == 0 {
		return 0, shared.BadRequest("文章 ID 列表不能为空")
	}
	if in.Action == "feature" || in.Action == "unfeature" {
		if !s.hasPermission(ctx, permission.PostPublish.String()) {
			return 0, shared.Forbidden("无权设置精选")
		}
	}
	ids := make([]shared.ID, 0, len(in.IDs))
	for _, idStr := range in.IDs {
		id, err := shared.ParseID(idStr)
		if err != nil {
			return 0, err
		}
		ids = append(ids, id)
	}
	affected := 0
	for _, id := range ids {
		var err error
		switch in.Action {
		case "delete":
			err = s.deletePost(ctx, id)
		case "hard_delete":
			err = s.hardDeletePost(ctx, id, true)
		case "restore":
			err = s.restorePost(ctx, id)
		case "publish":
			_, err = s.changeStatus(ctx, id, domain.StatusPublished, nil)
		case "archive":
			_, err = s.changeStatus(ctx, id, domain.StatusArchived, nil)
		case "feature", "unfeature":
			_, err = s.setFeatured(ctx, id, in.Action == "feature")
		}
		if err == nil {
			affected++
		}
	}
	return affected, nil
}

func (s *Service) deletePost(ctx context.Context, id shared.ID) error {
	p, err := s.mutateActive(ctx, id, func(tx PublicationTransaction, p *domain.Post) error {
		if !s.canModify(ctx, p, "post:delete") {
			return shared.Forbidden("无权删除他人文章")
		}
		if err := tx.Posts().Delete(ctx, id); err != nil {
			return err
		}
		return tx.Publications().Delete(ctx, domainpublication.KindArticle, id)
	})
	if err == nil {
		// 软删进回收站保留 history 保护，防止误删仍可恢复文章的素材
		_ = s.syncPostRefs(ctx, p, true, "")
	}
	return err
}

func (s *Service) restorePost(ctx context.Context, id shared.ID) error {
	var restored *domain.Post
	if err := s.publicationUOW.Do(ctx, func(tx PublicationTransaction) error {
		// 恢复 UPDATE 先取得行锁；从当前行建投影，不能使用恢复前读到的快照。
		if err := tx.Posts().Restore(ctx, id); err != nil {
			return err
		}
		p, err := tx.LockActivePost(ctx, id)
		if err != nil {
			return err
		}
		if !s.canModify(ctx, p, "post:delete") {
			return shared.Forbidden("无权恢复他人文章")
		}
		restored = p
		return syncPostPublication(ctx, tx.Publications(), p)
	}); err != nil {
		return err
	}
	_ = s.syncPostRefs(ctx, restored, false, "")
	return nil
}

func (s *Service) mutateActive(ctx context.Context, id shared.ID, change func(PublicationTransaction, *domain.Post) error) (*domain.Post, error) {
	var saved *domain.Post
	err := s.publicationUOW.Do(ctx, func(tx PublicationTransaction) error {
		p, err := tx.LockActivePost(ctx, id)
		if err != nil {
			return err
		}
		saved = p
		return change(tx, p)
	})
	if err != nil {
		return nil, err
	}
	s.publishEvents(ctx, saved)
	return saved, nil
}

func saveWithPublication(ctx context.Context, tx PublicationTransaction, p *domain.Post) error {
	if err := tx.Posts().Save(ctx, p); err != nil {
		return err
	}
	return syncPostPublication(ctx, tx.Publications(), p)
}

func saveStatusWithPublication(ctx context.Context, tx PublicationTransaction, p *domain.Post) error {
	if err := tx.SavePostStatus(ctx, p); err != nil {
		return err
	}
	return syncPostPublication(ctx, tx.Publications(), p)
}

func syncPostPublication(ctx context.Context, publications domainpublication.Writer, p *domain.Post) error {
	if p.Status() != domain.StatusPublished || p.PublishedAt() == nil {
		return publications.Delete(ctx, domainpublication.KindArticle, p.ID())
	}
	return publications.Upsert(ctx, domainpublication.Entry{
		Kind: domainpublication.KindArticle, SourceID: p.ID(), RouteKey: p.Slug(),
		Title: p.Title(), PublishedAt: *p.PublishedAt(), Featured: p.IsFeatured(),
	})
}

// ListVersions 列出文章的历史版本（不含正文）
func (s *Service) ListVersions(ctx context.Context, postID string) ([]PostVersionDTO, error) {
	pid, err := shared.ParseID(postID)
	if err != nil {
		return nil, err
	}
	versions, err := s.repo.FindVersionsByPostID(ctx, pid)
	if err != nil {
		return nil, err
	}
	dtos := make([]PostVersionDTO, 0, len(versions))
	for _, v := range versions {
		dtos = append(dtos, toVersionDTO(v, false))
	}
	s.fillVersionEditor(ctx, dtos)
	return dtos, nil
}

// GetVersion 获取指定历史版本的详情
func (s *Service) GetVersion(ctx context.Context, versionID string) (PostVersionDTO, error) {
	vid, err := shared.ParseID(versionID)
	if err != nil {
		return PostVersionDTO{}, err
	}
	v, err := s.repo.GetVersionByID(ctx, vid)
	if err != nil {
		return PostVersionDTO{}, err
	}
	dto := toVersionDTO(v, true)
	s.fillVersionEditor(ctx, []PostVersionDTO{dto})
	return dto, nil
}

// RestoreVersion 回滚文章到指定版本
func (s *Service) RestoreVersion(ctx context.Context, postID, versionID, operatorID string) error {
	pid, err := shared.ParseID(postID)
	if err != nil {
		return err
	}
	vid, err := shared.ParseID(versionID)
	if err != nil {
		return err
	}
	opID, err := shared.ParseID(operatorID)
	if err != nil {
		return err
	}

	var snapshot *domain.PostVersion
	_, err = s.mutateActive(ctx, pid, func(tx PublicationTransaction, p *domain.Post) error {
		if !s.canModify(ctx, p, "post:update") {
			return shared.Forbidden("无权恢复他人文章版本")
		}
		v, err := tx.Posts().GetVersionByID(ctx, vid)
		if err != nil {
			return err
		}
		if v.PostID() != p.ID() {
			return shared.BadRequest("历史版本不属于该文章")
		}
		if err := p.UpdateContent(v.Title(), v.ContentMD(), v.ContentHTML(), v.Excerpt(), v.CoverImage()); err != nil {
			return err
		}
		p.SetTags(v.Tags())
		if err := s.syncPostRefs(txCtxOf(ctx, tx), p, false, "文章回滚版本"); err != nil {
			return err
		}
		if err := saveWithPublication(ctx, tx, p); err != nil {
			return err
		}
		snapshot = domain.NewPostVersion(p, opID, "回滚至历史版本 "+v.CreatedAt().Format(time.RFC3339))
		return nil
	})
	if err == nil {
		if verr := s.repo.SaveVersion(ctx, snapshot); verr == nil {
			s.syncPostVersionRef(ctx, snapshot)
		}
	}
	return err
}

// ImportResult 远程文档解析结果
type ImportResult struct {
	Title          string   `json:"title"`           // 文章正文标题
	HTML           string   `json:"html"`            // 正文 HTML
	Markdown       string   `json:"markdown"`        // 正文 Markdown（由 HTML 转换，公式还原为 $..$ / $$..$$，供 MCP scrape_url 使用）
	Excerpt        string   `json:"excerpt"`         // 摘要
	SeoTitle       string   `json:"seo_title"`       // SEO 标题（社交分享用，可与正文不同）
	SeoDescription string   `json:"seo_description"` // SEO 描述
	CanonicalURL   string   `json:"canonical_url"`   // 文章源 canonical URL（og:url > <link rel=canonical> > 输入 url），转载归属
	CoverImage     string   `json:"cover_image"`     // 封面图 URL（og:image > twitter:image）
	Warnings       []string `json:"warnings"`        // 非致命提示（如 AI 还原失败的公式数）
}

// ImportURLOpts import-url 的可选行为开关。
type ImportURLOpts struct {
	// AIRestoreFormula 为 true 时，对识别出的空占位公式调用 LLM 反推 LaTeX 源码。
	// 需要管理员在站点设置里配置 llm_*；未配置或调用失败时降级为空占位（不阻塞导入）。
	AIRestoreFormula bool
}

// ImportURL 抓取远程网页并提取正文 HTML，供编辑器「导入链接」使用。
// 限定 http/https、15s 超时；接口仅管理员可调，SSRF 风险可控。
//
// 自行 fetch 而非用 readability.FromURL：后者内部用默认 Parser 会剥离所有 class，
// 导致代码块 language-*、公式 katex 等语义 class 全丢，前端无法识别语言与公式。
// 开启 KeepClasses 保留全部 class（多余装饰 class 不进 prosemirror schema，不影响存储）。
func (s *Service) ImportURL(ctx context.Context, rawURL string, opts ImportURLOpts) (ImportResult, error) {
	parsed, err := url.ParseRequestURI(rawURL)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return ImportResult{}, shared.BadRequest("无效的 URL")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return ImportResult{}, shared.BadRequest("仅支持 http/https 链接")
	}

	resp, err := fetchHTML(rawURL, 15*time.Second)
	if err != nil {
		return ImportResult{}, shared.BadRequest("抓取远程文档失败：" + err.Error())
	}
	defer resp.Body.Close()

	doc, err := html.Parse(resp.Body)
	if err != nil {
		return ImportResult{}, shared.BadRequest("解析远程文档 HTML 失败：" + err.Error())
	}

	// 元信息提取必须在 readability 处理前：article.Title() 经常返回站点名，
	// readability 还会把 H1 降级删除，故自行从原始 doc 提取真实标题。
	title := extractArticleTitle(doc)
	seoTitle := extractSeoTitle(doc)
	seoDescription := extractSeoDescription(doc)
	canonicalURL := extractCanonicalURL(doc)
	coverImage := extractCoverImage(doc)

	// MathJax 源码藏在 <script type="math/tex"> 里，readability 的 removeScripts 会删。
	// 必须在 ParseDocument 之前替换成占位 span，否则源码和位置一起丢失。
	preserveMathJaxScripts(doc)
	// KaTeX 公式（块级 .katex-display 与行内 .katex）的渲染 DOM 在 readability 处理时
	// 会丢失结构（块级整体被删、行内被压平）。在 ParseDocument 之前统一替换成带文本快照的
	// 占位 span，保留位置、块级标识、KaTeX DOM 文本（供 LLM 反推）。
	markBlockKaTeX(doc)
	markInlineKaTeX(doc)

	parser := readability.NewParser()
	parser.KeepClasses = true
	article, err := parser.ParseDocument(doc, parsed)
	if err != nil {
		return ImportResult{}, shared.BadRequest("解析远程文档失败：" + err.Error())
	}

	// readability 处理后，把公式占位还原成 LaTeX。两条路径：
	//   - 启用 AI 还原：收集占位 → 调 LLM 反推无源码占位 → 注入结果 → 统一 finalize
	//   - 未启用：直接 restoreMathNodes（有源码还原真实 LaTeX，无源码留空占位）
	var warnings []string
	if article.Node != nil {
		if opts.AIRestoreFormula {
			warnings = s.restoreFormulasWithAI(ctx, article.Node)
		} else {
			restoreMathNodes(article.Node)
		}
	}

	// 摘要优先用 SEO description（用户视角更准确），其次回退 readability 的 Excerpt
	// （它已走了 meta description → og:description → 正文首段的回退链）。
	excerpt := seoDescription
	if excerpt == "" {
		excerpt = article.Excerpt()
	}

	var buf bytes.Buffer
	if err := article.RenderHTML(&buf); err != nil {
		return ImportResult{}, shared.BadRequest("未能从该链接提取到正文")
	}
	if strings.TrimSpace(buf.String()) == "" {
		return ImportResult{}, shared.BadRequest("未能从该链接提取到正文")
	}
	// HTML→Markdown：失败非致命，记 warning 不阻塞 HTML 路径（admin ImportURL 仍主要返回 HTML）
	markdownText, mdErr := htmlToMarkdown(buf.String())
	if mdErr != nil {
		if warnings == nil {
			warnings = []string{}
		}
		warnings = append(warnings, "Markdown 转换失败："+mdErr.Error())
	}
	return ImportResult{
		Title:          title,
		HTML:           buf.String(),
		Markdown:       markdownText,
		Excerpt:        excerpt,
		SeoTitle:       seoTitle,
		SeoDescription: seoDescription,
		CanonicalURL:   canonicalURL,
		CoverImage:     coverImage,
		Warnings:       warnings,
	}, nil
}

// fetchHTML 抓取远程 HTML 文档，校验 Content-Type 必须为 text/html。
// UA 伪装为桌面浏览器避免被某些站点拦截。
//
// SSRF 防护三件套：发起前 ValidateURL（协议/host 预检）+ 出站走 SafeTransport
// （DNS 解析后拨号前校验 IP，防 DNS 重绑定）+ resp.Body 包 LimitBody（防超大响应 OOM）。
func fetchHTML(rawURL string, timeout time.Duration) (*http.Response, error) {
	if _, err := ssrf.ValidateURL(rawURL); err != nil {
		return nil, err
	}
	client := &http.Client{
		Timeout:   timeout,
		Transport: ssrf.NewSafeTransport(),
	}
	req, err := http.NewRequest("GET", rawURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", brand.ImporterUA)
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	if ct := resp.Header.Get("Content-Type"); !strings.Contains(ct, "text/html") {
		resp.Body.Close()
		return nil, fmt.Errorf("目标链接不是 HTML 文档（Content-Type: %s）", ct)
	}
	// 包装有界 reader 防止恶意/巨型响应打爆内存；调用方读 resp.Body 超限会收到错误
	resp.Body = ssrf.LimitBody(resp.Body, ssrf.MaxBodyBytes)
	return resp, nil
}

// SlugResult slug 生成结果
type SlugResult struct {
	Slug string `json:"slug"`
}

// Slugify 根据标题生成 ASCII slug(中文走无声调全拼)。
// 纯计算,不查 DB,不解析冲突——前端写完标题调此接口预填 slug 输入框;
// 冲突解析在 Create/Update 时由 resolveSlugConflict 处理。
func (s *Service) Slugify(_ context.Context, title string) (SlugResult, error) {
	return SlugResult{Slug: domain.GenerateSlug(title)}, nil
}

// GetArchiveIndex 返回归档索引，供前台先画出年月导航，各年文章随后按需加载。
func (s *Service) GetArchiveIndex(ctx context.Context, filter domain.BrowseFilter) (ArchiveIndexDTO, error) {
	if err := filter.Validate(); err != nil {
		return ArchiveIndexDTO{}, err
	}
	months, err := s.repo.FindArchiveMonths(ctx, filter)
	if err != nil {
		return ArchiveIndexDTO{}, err
	}
	index := ArchiveIndexDTO{Years: make([]int, 0), Months: make([]ArchiveMonthDTO, 0, len(months))}
	for _, month := range months {
		index.Months = append(index.Months, ArchiveMonthDTO(month))
		if n := len(index.Years); n == 0 || index.Years[n-1] != month.Year {
			index.Years = append(index.Years, month.Year)
		}
	}
	return index, nil
}

// GetArchiveByYear 返回指定年份的归档数据（精简文章项，倒序）。
// year 合法性校验：排除明显非法值，避免无效查询。
func (s *Service) GetArchiveByYear(ctx context.Context, year int, filter domain.BrowseFilter) (ArchiveYearDTO, error) {
	if err := filter.Validate(); err != nil {
		return ArchiveYearDTO{}, err
	}
	const minYear = 1900
	if year < minYear || year > time.Now().Year()+1 {
		return ArchiveYearDTO{}, shared.BadRequest("无效的年份")
	}
	posts, err := s.repo.FindPublishedByYear(ctx, year, filter)
	if err != nil {
		return ArchiveYearDTO{}, err
	}
	items := make([]ArchiveItemDTO, 0, len(posts))
	for _, p := range posts {
		items = append(items, toArchiveItem(p))
	}
	return ArchiveYearDTO{
		Year:  year,
		Count: len(items),
		Items: items,
	}, nil
}

// fillAuthor 为 PostDTO 列表按 author_id 批量填充 Author。
//
// 收集去重后的 author_id → userRepo.FindByIDs 批量查 → 回填；
// 作者缺失时不报错，PostDTO.Author 保持 nil，列表正常返回。
func (s *Service) fillAuthor(ctx context.Context, dtos []PostDTO) {
	if len(dtos) == 0 || s.userRepo == nil {
		return
	}
	seen := make(map[string]struct{}, len(dtos))
	ids := make([]shared.ID, 0, len(dtos))
	for _, d := range dtos {
		if d.AuthorID == "" {
			continue
		}
		if _, ok := seen[d.AuthorID]; ok {
			continue
		}
		seen[d.AuthorID] = struct{}{}
		if id, err := shared.ParseID(d.AuthorID); err == nil {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return
	}
	users, err := s.userRepo.FindByIDsForDisplay(ctx, ids)
	if err != nil {
		return // 作者信息缺失不阻塞文章列表
	}
	authors := make(map[string]*AuthorDTO, len(users))
	for _, u := range users {
		if u.IsDeleted() {
			// 已注销作者：占位展示（名字占位、无头像），不再以原名示人
			authors[u.GetID().String()] = &AuthorDTO{Username: deletedAuthorName}
			continue
		}
		authors[u.GetID().String()] = &AuthorDTO{
			Username:  u.Username().String(),
			AvatarURL: u.AvatarURL(),
		}
	}
	for i := range dtos {
		if a, ok := authors[dtos[i].AuthorID]; ok {
			dtos[i].Author = a
		}
	}
}

// fillVersionEditor 为 PostVersionDTO 列表按 editor_id 批量填充 Editor。
//
// 逻辑与 fillAuthor 一致：收集去重后的 editor_id → userRepo.FindByIDs 批量查 → 回填；
// 编辑者缺失时不报错，PostVersionDTO.Editor 保持 nil，列表正常返回。
func (s *Service) fillVersionEditor(ctx context.Context, dtos []PostVersionDTO) {
	if len(dtos) == 0 || s.userRepo == nil {
		return
	}
	seen := make(map[string]struct{}, len(dtos))
	ids := make([]shared.ID, 0, len(dtos))
	for _, d := range dtos {
		if d.EditorID == "" {
			continue
		}
		if _, ok := seen[d.EditorID]; ok {
			continue
		}
		seen[d.EditorID] = struct{}{}
		if id, err := shared.ParseID(d.EditorID); err == nil {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return
	}
	users, err := s.userRepo.FindByIDs(ctx, ids)
	if err != nil {
		return // 编辑者信息缺失不阻塞版本列表
	}
	editors := make(map[string]*AuthorDTO, len(users))
	for _, u := range users {
		editors[u.GetID().String()] = &AuthorDTO{
			Username:  u.Username().String(),
			AvatarURL: u.AvatarURL(),
		}
	}
	for i := range dtos {
		if e, ok := editors[dtos[i].EditorID]; ok {
			dtos[i].Editor = e
		}
	}
}

// fillCollaborators 为单篇 PostDTO 填充 Collaborators（编辑过但非 owner 的用户列表）。
//
// 从版本历史按 editor_id 去重衍生（排除 owner，按首次编辑时间升序），
// 再用 userRepo.FindByIDs 批量取用户信息。协同者缺失时不报错，列表正常返回。
func (s *Service) fillCollaborators(ctx context.Context, dto *PostDTO) {
	if dto == nil || s.userRepo == nil {
		return
	}
	pid, err := shared.ParseID(dto.ID)
	if err != nil {
		return
	}
	ids, err := s.repo.FindCollaboratorIDsByPostID(ctx, pid)
	if err != nil || len(ids) == 0 {
		return
	}
	users, err := s.userRepo.FindByIDs(ctx, ids)
	if err != nil {
		return // 协同者信息缺失不阻塞文章详情
	}
	if collaborators := buildCollaboratorsFromUserMap(ids, usersToAuthorMap(users)); len(collaborators) > 0 {
		dto.Collaborators = collaborators
	}
}

func toDTO(p *domain.Post) PostDTO {
	dto := PostDTO{
		ID: p.ID().String(), Title: p.Title(), Slug: p.Slug(),
		ContentMD: p.ContentMD(), ContentHTML: p.ContentHTML(),
		Excerpt: p.Excerpt(), CoverImage: p.CoverImage(),
		Status: p.Status(), AuthorID: p.AuthorID().String(),
		ViewCount: p.ViewCount(), IsFeatured: p.IsFeatured(),
		ShowSignature:    p.ShowSignature(),
		AllowComments:    p.AllowComments(),
		AllowAnnotations: p.AllowAnnotations(),
		SEOTitle:         p.SEOTitle(), SEODescription: p.SEODescription(),
		CanonicalURL: p.CanonicalURL(),
		Tags:         p.Tags(),
		CreatedAt:    p.CreatedAt().Format(time.RFC3339),
		UpdatedAt:    p.UpdatedAt().Format(time.RFC3339),
		// 与列表按 content_md 的字符数计，两处显示的分钟数才一致
		ReadingMinutes: domain.ReadingMinutes(utf8.RuneCountInString(p.ContentMD())),
	}
	if p.PublishedAt() != nil {
		dto.PublishedAt = p.PublishedAt().UTC().Format(time.RFC3339Nano)
	}
	if at := p.ScheduledAt(); at != nil {
		dto.ScheduledAt = at.UTC().Format(time.RFC3339Nano)
	}
	return dto
}

// toArchiveItem 将领域 Post 转为精简归档项（不含正文）。
func toArchiveItem(p *domain.Post) ArchiveItemDTO {
	item := ArchiveItemDTO{
		ID:          p.ID().String(),
		Slug:        p.Slug(),
		Title:       p.Title(),
		Excerpt:     p.Excerpt(),
		CoverImage:  p.CoverImage(),
		Tags:        p.Tags(),
		PublishedAt: "", // 已发布文章必有 published_at，保险起见默认空串
	}
	if p.PublishedAt() != nil {
		item.PublishedAt = p.PublishedAt().Format(time.RFC3339)
	}
	return item
}

func toVersionDTO(v *domain.PostVersion, includeContent bool) PostVersionDTO {
	dto := PostVersionDTO{
		ID:        v.ID().String(),
		PostID:    v.PostID().String(),
		Title:     v.Title(),
		Tags:      v.Tags(),
		EditorID:  v.EditorID().String(),
		Summary:   v.Summary(),
		CreatedAt: v.CreatedAt().Format(time.RFC3339),
	}
	if includeContent {
		dto.ContentMD = v.ContentMD()
	}
	return dto
}

// toListItemDTO 将领域 Post 转为不含正文的列表项。
func toListItemDTO(p *domain.Post) PostListItemDTO {
	dto := PostListItemDTO{
		ID: p.ID().String(), Slug: p.Slug(), Title: p.Title(),
		Excerpt: p.Excerpt(), CoverImage: p.CoverImage(),
		Status: p.Status(), IsFeatured: p.IsFeatured(),
		ViewCount: p.ViewCount(), Tags: p.Tags(),
		CanonicalURL: p.CanonicalURL(),
		AuthorID:     p.AuthorID().String(),
	}
	if p.PublishedAt() != nil {
		dto.PublishedAt = p.PublishedAt().UTC().Format(time.RFC3339Nano)
	}
	if at := p.ScheduledAt(); at != nil {
		dto.ScheduledAt = at.UTC().Format(time.RFC3339Nano)
	}
	if !p.UpdatedAt().IsZero() {
		dto.UpdatedAt = p.UpdatedAt().UTC().Format(time.RFC3339)
	}
	return dto
}

func toPostSeriesDTO(meta domain.PostSeriesMeta) *PostSeriesDTO {
	return &PostSeriesDTO{
		ID:        meta.ID.String(),
		Slug:      meta.Slug,
		Title:     meta.Title,
		ChapterNo: meta.ChapterNo,
	}
}

func (s *Service) fillListItemMeta(ctx context.Context, items []*domain.Post, dtos []PostListItemDTO, includeAdminSeries bool) {
	if len(items) == 0 {
		return
	}
	adminRepo, ok := s.repo.(domain.AdminReadRepository)
	if !ok {
		return
	}
	ids := make([]shared.ID, 0, len(items))
	for _, p := range items {
		ids = append(ids, p.ID())
	}
	if counts, err := adminRepo.FindCommentCountsByPostIDs(ctx, ids); err == nil {
		for i := range dtos {
			dtos[i].CommentCount = counts[dtos[i].ID]
		}
	}
	if reading, ok := s.repo.(domain.ReadingRepository); ok {
		if lengths, err := reading.FindContentLengths(ctx, ids); err == nil {
			for i := range dtos {
				dtos[i].ReadingMinutes = domain.ReadingMinutes(lengths[dtos[i].ID])
			}
		}
	}
	if !includeAdminSeries {
		return
	}
	if seriesMap, err := adminRepo.FindSeriesByPostIDs(ctx, ids); err == nil {
		for i := range dtos {
			if meta, ok := seriesMap[dtos[i].ID]; ok {
				dtos[i].Series = toPostSeriesDTO(meta)
			}
		}
	}
}

func toListItemDTOs(items []*domain.Post) []PostListItemDTO {
	dtos := make([]PostListItemDTO, 0, len(items))
	for _, p := range items {
		dtos = append(dtos, toListItemDTO(p))
	}
	return dtos
}

// fillListItemAuthor 为列表项批量填充 Author，逻辑与 fillAuthor 一致。
func (s *Service) fillListItemAuthor(ctx context.Context, dtos []PostListItemDTO) {
	if len(dtos) == 0 || s.userRepo == nil {
		return
	}
	seen := make(map[string]struct{}, len(dtos))
	ids := make([]shared.ID, 0, len(dtos))
	for _, d := range dtos {
		if d.AuthorID == "" {
			continue
		}
		if _, ok := seen[d.AuthorID]; ok {
			continue
		}
		seen[d.AuthorID] = struct{}{}
		if id, err := shared.ParseID(d.AuthorID); err == nil {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return
	}
	users, err := s.userRepo.FindByIDs(ctx, ids)
	if err != nil {
		return // 作者信息缺失不阻塞文章列表
	}
	authors := make(map[string]*AuthorDTO, len(users))
	for _, u := range users {
		authors[u.GetID().String()] = &AuthorDTO{
			Username:  u.Username().String(),
			AvatarURL: u.AvatarURL(),
		}
	}
	for i := range dtos {
		if a, ok := authors[dtos[i].AuthorID]; ok {
			dtos[i].Author = a
		}
	}
}

// fillListItemCollaborators 为列表项批量填充 Collaborators（编辑过但非 owner 的用户列表）。
//
// 先批量查询各文章的协同者 ID，再批量查询用户信息，最后按 ID 顺序回填。
// 协同者缺失时不报错，列表正常返回。
func (s *Service) fillListItemCollaborators(ctx context.Context, dtos []PostListItemDTO) {
	if len(dtos) == 0 || s.userRepo == nil {
		return
	}
	ids := make([]shared.ID, 0, len(dtos))
	for _, d := range dtos {
		if id, err := shared.ParseID(d.ID); err == nil {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return
	}
	groups, err := s.repo.FindCollaboratorIDsByPostIDs(ctx, ids)
	if err != nil {
		return // 协同者 ID 查询失败不阻塞文章列表
	}

	// 收集所有协同者 ID 用于批量查用户信息
	seen := make(map[string]struct{})
	allIDs := make([]shared.ID, 0)
	for _, cids := range groups {
		for _, cid := range cids {
			key := cid.String()
			if _, ok := seen[key]; ok {
				continue
			}
			seen[key] = struct{}{}
			allIDs = append(allIDs, cid)
		}
	}
	if len(allIDs) == 0 {
		return
	}

	users, err := s.userRepo.FindByIDs(ctx, allIDs)
	if err != nil {
		return // 协同者信息缺失不阻塞文章列表
	}
	userMap := usersToAuthorMap(users)

	for i := range dtos {
		cids, ok := groups[dtos[i].ID]
		if !ok || len(cids) == 0 {
			continue
		}
		if collaborators := buildCollaboratorsFromUserMap(cids, userMap); len(collaborators) > 0 {
			dtos[i].Collaborators = collaborators
		}
	}
}

// usersToAuthorMap 将 user 列表转为按 ID 索引的 AuthorDTO map。
func usersToAuthorMap(users []*userdomain.User) map[string]*AuthorDTO {
	authors := make(map[string]*AuthorDTO, len(users))
	for _, u := range users {
		authors[u.GetID().String()] = &AuthorDTO{
			Username:  u.Username().String(),
			AvatarURL: u.AvatarURL(),
		}
	}
	return authors
}

// buildCollaboratorsFromUserMap 按 ids 顺序从 userMap 中提取协同者 DTO。
// 调用方已批量查询好用户信息；本 helper 只负责按 ID 顺序组装并过滤缺失用户。
func buildCollaboratorsFromUserMap(ids []shared.ID, userMap map[string]*AuthorDTO) []*AuthorDTO {
	collaborators := make([]*AuthorDTO, 0, len(ids))
	for _, id := range ids {
		if u, ok := userMap[id.String()]; ok {
			collaborators = append(collaborators, u)
		}
	}
	return collaborators
}

// publishEvents 发布聚合根累积的领域事件（审计订阅者消费）
func (s *Service) publishEvents(ctx context.Context, p *domain.Post) {
	events := p.PullEvents()
	if len(events) == 0 {
		return
	}
	if err := s.bus.Publish(ctx, events); err != nil {
		log.Warn().Err(err).Msg("发布文章事件失败")
	}
}
