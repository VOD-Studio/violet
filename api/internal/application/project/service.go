// Package project 提供 application 层用例（简化 DDD，CRUD 合一）。
package project

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"time"

	domain "violet-api/internal/domain/project"
	domainreleases "violet-api/internal/domain/releases"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
)

// ProjectDTO 项目读模型
type ProjectDTO struct {
	ID          string        `json:"id"`
	Title       string        `json:"title"`
	Slug        string        `json:"slug"`
	Description string        `json:"description"`
	URL         string        `json:"url"`
	GithubURL   string        `json:"github_url"`
	ImageURL    string        `json:"image_url"`
	DocsURL     string        `json:"docs_url"`
	Status      domain.Status `json:"status"`
	TechStack   []string      `json:"tech_stack"`
	SortOrder   int           `json:"sort_order"`
	CreatedAt   string        `json:"created_at"`
	// Roadmap 仅项目列表附带；详情接口使用独立的路线图读模型。
	Roadmap *RoadmapSummaryDTO `json:"roadmap,omitempty"`
	// Release 仅公开总览查到正式 GitHub 发布时附带。
	Release *domainreleases.PublicSummary `json:"release,omitempty"`
	// GithubStars 仅管理分页按需附带；仓库查不到时为空，零颗星照常返回 0。
	GithubStars *int `json:"github_stars,omitempty"`
}

type ReleaseSummaryReader interface {
	ReadSummaries(ctx context.Context, githubURLs []string) map[string]domainreleases.PublicSummary
}

// RepoStarsReader 按项目 GitHub 地址批量读取星标；查不到的地址不出现在结果里。
type RepoStarsReader interface {
	ReadStars(ctx context.Context, githubURLs []string) map[string]int
}

// Transaction 提供同一数据库事务内的项目仓储与事务上下文。
type Transaction interface {
	Projects() domain.ProjectRepository
	TxContext(ctx context.Context) context.Context
}

// UnitOfWork 在单个数据库事务内协调项目写入与素材引用同步。
type UnitOfWork interface {
	Do(ctx context.Context, fn func(Transaction) error) error
}

// Service 项目用例服务
type Service struct {
	repo      domain.ProjectRepository
	uow       UnitOfWork
	summaries RoadmapSummaryReader
	releases  ReleaseSummaryReader
	stars     RepoStarsReader
	mediaRefs domainupload.ReferenceSyncer
}

// NewService 构造项目用例服务
func NewService(repo domain.ProjectRepository) *Service {
	return &Service{repo: repo}
}

// WithUnitOfWork 注入事务工作单元，使项目写入与素材引用同步在同一事务内提交或回滚。
func (s *Service) WithUnitOfWork(uow UnitOfWork) *Service {
	s.uow = uow
	return s
}

// WithMediaRefs 注入权威素材引用同步器，维护项目封面与简介中的本地素材引用。
func (s *Service) WithMediaRefs(syncer domainupload.ReferenceSyncer) *Service {
	s.mediaRefs = syncer
	return s
}

func (s *Service) syncProjectRefs(ctx context.Context, p *domain.Project, derefReason string) error {
	if s.mediaRefs == nil || p == nil {
		return nil
	}
	pid := p.ID().String()
	if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerProject,
		OwnerID:    pid,
		Field:      "image_url",
		Protection: domainupload.RefProtectionActive,
		OwnerTitle: p.Title(),
		OwnerHref:  "/admin/projects",
	}, domainupload.ReferenceTarget{URLs: []string{p.ImageURL()}}, derefReason); err != nil {
		return err
	}
	return s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerProject,
		OwnerID:    pid,
		Field:      "description",
		Protection: domainupload.RefProtectionActive,
		OwnerTitle: p.Title(),
		OwnerHref:  "/admin/projects",
	}, domainupload.ReferenceTarget{Texts: []string{p.Description()}}, derefReason)
}

// WithRoadmapSummaries 在构造时配置列表摘要读取，不参与运行时配置切换。
func (s *Service) WithRoadmapSummaries(reader RoadmapSummaryReader) *Service {
	s.summaries = reader
	return s
}

// WithReleaseSummaries 配置正式发布摘要：公开总览总是附带，管理分页按需附带；不影响详情与 MCP。
func (s *Service) WithReleaseSummaries(reader ReleaseSummaryReader) *Service {
	s.releases = reader
	return s
}

// WithRepoStars 配置星标读取，只供管理分页按需附带。
func (s *Service) WithRepoStars(reader RepoStarsReader) *Service {
	s.stars = reader
	return s
}

// List 获取所有项目
func (s *Service) List(ctx context.Context) ([]ProjectDTO, error) {
	items, err := s.repo.FindAll(ctx)
	if err != nil {
		return nil, err
	}
	return s.listDTOs(ctx, items)
}

// ListOverview 合并路线图和公开版本摘要；版本不可用不阻断已有项目内容。
func (s *Service) ListOverview(ctx context.Context) ([]ProjectDTO, error) {
	items, err := s.List(ctx)
	if err != nil {
		return nil, err
	}
	return s.attachReleases(ctx, items), nil
}

// attachReleases 按仓库地址补正式发布摘要（与公开总览同一来源）；未绑仓库或读取失败的项目留空。
func (s *Service) attachReleases(ctx context.Context, items []ProjectDTO) []ProjectDTO {
	if s.releases == nil || len(items) == 0 {
		return items
	}
	urls := make([]string, 0, len(items))
	for i := range items {
		if items[i].GithubURL != "" {
			urls = append(urls, items[i].GithubURL)
		}
	}
	if len(urls) == 0 {
		return items
	}
	summaries := s.releases.ReadSummaries(ctx, urls)
	for i := range items {
		if summary, ok := summaries[items[i].GithubURL]; ok {
			items[i].Release = &summary
		}
	}
	return items
}

// attachStars 按仓库地址补星标；未绑仓库、读取失败或超时的项目留空。
func (s *Service) attachStars(ctx context.Context, items []ProjectDTO) []ProjectDTO {
	if s.stars == nil || len(items) == 0 {
		return items
	}
	urls := make([]string, 0, len(items))
	for i := range items {
		if items[i].GithubURL != "" {
			urls = append(urls, items[i].GithubURL)
		}
	}
	if len(urls) == 0 {
		return items
	}
	stars := s.stars.ReadStars(ctx, urls)
	for i := range items {
		if count, ok := stars[items[i].GithubURL]; ok {
			items[i].GithubStars = &count
		}
	}
	return items
}

// ListPage 分页获取项目
func (s *Service) ListPage(ctx context.Context, q domainshared.PageQuery) (domainshared.PageResult[ProjectDTO], error) {
	return s.ListAdminPage(ctx, AdminPageQuery{}, q)
}

// AdminPageQuery 管理分页的附加条件。
type AdminPageQuery struct {
	// Status 按维护状态过滤；空串表示全部。
	Status string
	// IncludeReleases 附带正式发布摘要（与公开总览同一来源，只读缓存）。
	IncludeReleases bool
	// IncludeStars 在服务端一次性附带本页仓库星标，避免前端逐行请求撞到单 IP 限流。
	IncludeStars bool
}

// ListAdminPage 管理分页：可按维护状态过滤，并可附带正式发布摘要。
func (s *Service) ListAdminPage(ctx context.Context, query AdminPageQuery, q domainshared.PageQuery) (domainshared.PageResult[ProjectDTO], error) {
	filter := domain.ListFilter{Status: domain.Status(query.Status)}
	switch filter.Status {
	case "", domain.StatusActive, domain.StatusStable, domain.StatusArchived:
	default:
		return domainshared.PageResult[ProjectDTO]{}, domainshared.BadRequest("非法的项目状态筛选")
	}
	result, err := s.repo.FindPage(ctx, filter, q)
	if err != nil {
		return domainshared.PageResult[ProjectDTO]{}, err
	}
	dtos, err := s.listDTOs(ctx, result.Items)
	if err != nil {
		return domainshared.PageResult[ProjectDTO]{}, err
	}
	if query.IncludeReleases {
		dtos = s.attachReleases(ctx, dtos)
	}
	if query.IncludeStars {
		dtos = s.attachStars(ctx, dtos)
	}
	return domainshared.NewPageResult(domainshared.PageQuery{Page: result.Page, Limit: result.Limit}, dtos, result.Total), nil
}

func (s *Service) listDTOs(ctx context.Context, projects []*domain.Project) ([]ProjectDTO, error) {
	dtos := make([]ProjectDTO, 0, len(projects))
	ids := make([]domainshared.ID, 0, len(projects))
	for _, p := range projects {
		dtos = append(dtos, ToDTO(p))
		ids = append(ids, p.ID())
	}
	if s.summaries == nil || len(projects) == 0 {
		return dtos, nil
	}
	summaries, err := s.summaries.ReadSummaries(ctx, ids)
	if err != nil {
		return nil, err
	}
	for index, id := range ids {
		summary := summaries[id]
		if summary.InProgress == nil {
			summary.InProgress = []RoadmapItemPreviewDTO{}
		}
		dtos[index].Roadmap = &summary
	}
	return dtos, nil
}

// Get 按 ID 获取项目详情
func (s *Service) Get(ctx context.Context, id string) (ProjectDTO, error) {
	pid, err := parseID(id)
	if err != nil {
		return ProjectDTO{}, err
	}
	p, err := s.repo.FindByID(ctx, pid)
	if err != nil {
		return ProjectDTO{}, err
	}
	return ToDTO(p), nil
}

func (s *Service) GetBySlug(ctx context.Context, slug string) (ProjectDTO, error) {
	if !domain.IsValidSlug(slug) {
		return ProjectDTO{}, domain.ErrNotFound
	}
	p, err := s.repo.FindBySlug(ctx, slug)
	if err != nil {
		return ProjectDTO{}, err
	}
	return ToDTO(p), nil
}

// CreateInput 创建项目入参
type CreateInput struct {
	Title       string
	Slug        string // 空串按标题生成，冲突时追加数字后缀
	Description string
	URL         string
	GithubURL   string
	ImageURL    string
	DocsURL     *string        // nil 不配置文档入口
	Status      *domain.Status // nil 默认进行中
	TechStack   []string
	SortOrder   int
}

// Create 创建项目
func (s *Service) Create(ctx context.Context, in CreateInput) error {
	if s.uow != nil {
		return s.uow.Do(ctx, func(tx Transaction) error {
			txCtx := tx.TxContext(ctx)
			return s.createWithRepo(txCtx, tx.Projects(), in, false)
		})
	}
	return s.createWithRepo(ctx, s.repo, in, true)
}

func (s *Service) createWithRepo(ctx context.Context, repo domain.ProjectRepository, in CreateInput, compensate bool) error {
	p, err := domain.NewProject(newID(), in.Title, in.Description)
	if err != nil {
		return err
	}
	slug := in.Slug
	if slug == "" {
		slug, err = s.availableSlugWith(ctx, repo, p.Slug())
	} else {
		err = s.checkSlugWith(ctx, repo, slug, p.ID())
	}
	if err != nil {
		return err
	}
	if err := p.SetSlug(slug); err != nil {
		return err
	}
	if err := p.Update(in.Title, in.Description, in.URL, in.GithubURL, in.ImageURL); err != nil {
		return err
	}
	if err := applyOverview(p, in.Status, in.DocsURL); err != nil {
		return err
	}
	p.SetTechStack(in.TechStack)
	p.SetSortOrder(in.SortOrder)
	if err := repo.Save(ctx, p); err != nil {
		return err
	}
	if err := s.syncProjectRefs(ctx, p, ""); err != nil {
		if compensate {
			_ = repo.Delete(ctx, p.ID())
			if s.mediaRefs != nil {
				_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerProject, p.ID().String(), "项目创建引用同步失败回滚")
			}
		}
		return err
	}
	return nil
}

// UpdateInput 更新项目入参
type UpdateInput struct {
	Title       string
	Slug        *string // nil 保留原值；显式空串非法
	Description string
	URL         string
	GithubURL   string
	ImageURL    string
	DocsURL     *string        // nil 保留原值，空串移除文档入口
	Status      *domain.Status // nil 保留原值
	TechStack   []string
	SortOrder   int
}

// Update 更新项目
func (s *Service) Update(ctx context.Context, id string, in UpdateInput) error {
	pid, err := parseID(id)
	if err != nil {
		return err
	}
	if s.uow != nil {
		return s.uow.Do(ctx, func(tx Transaction) error {
			txCtx := tx.TxContext(ctx)
			return s.updateWithRepo(txCtx, tx.Projects(), pid, in, false)
		})
	}
	return s.updateWithRepo(ctx, s.repo, pid, in, true)
}

func (s *Service) updateWithRepo(ctx context.Context, repo domain.ProjectRepository, pid domainshared.ID, in UpdateInput, compensate bool) error {
	p, err := repo.FindByID(ctx, pid)
	if err != nil {
		return err
	}
	var prev *domain.Project
	if compensate {
		prev = cloneProject(p)
	}
	if in.Slug != nil && *in.Slug != p.Slug() {
		if err := s.checkSlugWith(ctx, repo, *in.Slug, p.ID()); err != nil {
			return err
		}
	}
	if err := p.Update(in.Title, in.Description, in.URL, in.GithubURL, in.ImageURL); err != nil {
		return err
	}
	if in.Slug != nil {
		if err := p.SetSlug(*in.Slug); err != nil {
			return err
		}
	}
	if err := applyOverview(p, in.Status, in.DocsURL); err != nil {
		return err
	}
	p.SetTechStack(in.TechStack)
	p.SetSortOrder(in.SortOrder)
	if err := repo.Save(ctx, p); err != nil {
		return err
	}
	if err := s.syncProjectRefs(ctx, p, "项目封面或简介更新"); err != nil {
		if compensate && prev != nil {
			_ = repo.Save(ctx, prev)
			_ = s.syncProjectRefs(ctx, prev, "项目更新引用同步失败回滚")
		}
		return err
	}
	return nil
}

func cloneProject(p *domain.Project) *domain.Project {
	return domain.ReconstructProject(
		p.ID(), p.Title(), p.Slug(), p.Description(), p.URL(), p.GithubURL(), p.ImageURL(),
		p.DocsURL(), p.Status(), slices.Clone(p.TechStack()), p.SortOrder(), p.CreatedAt(), p.UpdatedAt(),
	)
}

func applyOverview(p *domain.Project, status *domain.Status, docsURL *string) error {
	if status != nil {
		if err := p.SetStatus(*status); err != nil {
			return err
		}
	}
	if docsURL != nil {
		return p.SetDocsURL(*docsURL)
	}
	return nil
}

func (s *Service) checkSlugWith(ctx context.Context, repo domain.ProjectRepository, slug string, except domainshared.ID) error {
	if !domain.IsValidSlug(slug) {
		return domainshared.BadRequest("项目 slug 格式不合法")
	}
	existing, err := repo.FindBySlug(ctx, slug)
	if errors.Is(err, domain.ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	if existing.ID() != except {
		return domain.ErrSlugConflict
	}
	return nil
}

func (s *Service) availableSlugWith(ctx context.Context, repo domain.ProjectRepository, base string) (string, error) {
	for suffix := 1; ; suffix++ {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		candidate := base
		if suffix > 1 {
			candidate += "-" + strconv.Itoa(suffix)
		}
		_, err := repo.FindBySlug(ctx, candidate)
		if errors.Is(err, domain.ErrNotFound) {
			return candidate, nil
		}
		if err != nil {
			return "", err
		}
	}
}

// Delete 删除项目
func (s *Service) Delete(ctx context.Context, id string) error {
	pid, err := parseID(id)
	if err != nil {
		return err
	}
	if s.uow != nil {
		return s.uow.Do(ctx, func(tx Transaction) error {
			txCtx := tx.TxContext(ctx)
			if err := tx.Projects().Delete(txCtx, pid); err != nil {
				return err
			}
			if s.mediaRefs != nil {
				return s.mediaRefs.ClearOwner(txCtx, domainupload.RefOwnerProject, pid.String(), "项目删除")
			}
			return nil
		})
	}
	if err := s.repo.Delete(ctx, pid); err != nil {
		return err
	}
	if s.mediaRefs != nil {
		_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerProject, pid.String(), "项目删除")
	}
	return nil
}

// ToDTO 返回公开项目字段与 RFC3339 格式的创建时间。
func ToDTO(p *domain.Project) ProjectDTO {
	return ProjectDTO{
		ID: p.ID().String(), Title: p.Title(), Slug: p.Slug(), Description: p.Description(),
		URL: p.URL(), GithubURL: p.GithubURL(), ImageURL: p.ImageURL(),
		DocsURL: p.DocsURL(), Status: p.Status(),
		TechStack: p.TechStack(), SortOrder: p.SortOrder(),
		CreatedAt: p.CreatedAt().Format(time.RFC3339),
	}
}
