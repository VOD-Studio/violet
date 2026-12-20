package gorm

import (
	"context"
	"errors"
	"time"

	"github.com/lib/pq"
	"gorm.io/datatypes"
	"gorm.io/gorm"

	appannouncement "violet-api/internal/application/announcement"
	appproject "violet-api/internal/application/project"
	"violet-api/internal/domain/announcement"
	"violet-api/internal/domain/project"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// ============================================================
// AnnouncementRepository
// ============================================================

// AnnouncementRepository 公告仓储 GORM 实现
type AnnouncementRepository struct {
	db *gorm.DB
}

func NewAnnouncementRepository(db *gorm.DB) *AnnouncementRepository {
	return &AnnouncementRepository{db: db}
}

func announcementToPO(a *announcement.Announcement) model.Announcement {
	po := model.Announcement{
		ID: a.ID(), Title: a.Title(), Content: a.Content(),
		Type: a.Severity(), Display: a.Display(), IsActive: a.IsActive(),
		SortOrder: a.SortOrder(),
		ContentMD: a.ContentMD(), ContentHTML: a.ContentHTML(),
		CoverImage: a.CoverImage(), Excerpt: a.Excerpt(),
		LinkURL: a.LinkURL(), LinkText: a.LinkText(),
	}
	if s := a.StartTime(); s != nil {
		po.StartTime = s
	}
	if e := a.EndTime(); e != nil {
		po.EndTime = e
	}
	if affects := a.Affects(); len(affects) > 0 {
		po.Affects = datatypes.JSONSlice[string](affects)
	}
	if c := a.CreatedAt(); !c.IsZero() {
		po.CreatedAt = c
		po.UpdatedAt = a.UpdatedAt()
	} else {
		po.CreatedAt = time.Now()
		po.UpdatedAt = time.Now()
	}
	return po
}

// announcementPOToDomain PO 重建公告领域对象（纯字段映射，不会失败）
func announcementPOToDomain(po model.Announcement) *announcement.Announcement {
	var createdBy *domainshared.ID // simplified: not tracking created_by in domain
	return announcement.ReconstructAnnouncement(
		po.ID, po.Title, po.Content, po.Type, po.Display, po.IsActive,
		po.StartTime, po.EndTime, po.SortOrder, []string(po.Affects),
		po.ContentMD, po.ContentHTML, po.CoverImage, po.Excerpt, po.LinkURL, po.LinkText,
		createdBy, po.CreatedAt, po.UpdatedAt,
	)
}

func (r *AnnouncementRepository) FindByID(ctx context.Context, id int32) (*announcement.Announcement, error) {
	var po model.Announcement
	if err := r.db.WithContext(ctx).First(&po, id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, announcement.ErrNotFound
		}
		return nil, domainshared.Internal("查询公告失败", err)
	}
	return announcementPOToDomain(po), nil
}

func (r *AnnouncementRepository) FindAll(ctx context.Context) ([]*announcement.Announcement, error) {
	var pos []model.Announcement
	if err := r.db.WithContext(ctx).Order("sort_order ASC, created_at DESC").Find(&pos).Error; err != nil {
		return nil, domainshared.Internal("查询公告列表失败", err)
	}
	result := make([]*announcement.Announcement, 0, len(pos))
	for _, po := range pos {
		result = append(result, announcementPOToDomain(po))
	}
	return result, nil
}

func (r *AnnouncementRepository) FindPage(ctx context.Context, q domainshared.PageQuery) (domainshared.PageResult[*announcement.Announcement], error) {
	q = q.Normalize()
	query := r.db.WithContext(ctx).Model(&model.Announcement{}).
		Order("sort_order ASC, created_at DESC, id ASC")
	var pos []model.Announcement
	total, err := countAndFind(query, q, &pos, "公告")
	if err != nil {
		return domainshared.PageResult[*announcement.Announcement]{}, err
	}
	result := make([]*announcement.Announcement, 0, len(pos))
	for _, po := range pos {
		result = append(result, announcementPOToDomain(po))
	}
	return domainshared.NewPageResult(q, result, total), nil
}

func (r *AnnouncementRepository) FindActive(ctx context.Context) ([]*announcement.Announcement, error) {
	var pos []model.Announcement
	now := time.Now()
	query := r.db.WithContext(ctx).Where("is_active = ?", true).
		Where("start_time IS NULL OR start_time <= ?", now).
		Where("end_time IS NULL OR end_time >= ?", now).
		Order("sort_order ASC, created_at DESC")
	if err := query.Find(&pos).Error; err != nil {
		return nil, domainshared.Internal("查询活跃公告失败", err)
	}
	result := make([]*announcement.Announcement, 0, len(pos))
	for _, po := range pos {
		result = append(result, announcementPOToDomain(po))
	}
	return result, nil
}

func (r *AnnouncementRepository) Save(ctx context.Context, a *announcement.Announcement) (int32, error) {
	po := announcementToPO(a)
	if po.ID == 0 {
		if err := r.db.WithContext(ctx).Create(&po).Error; err != nil {
			return 0, domainshared.Internal("创建公告失败", err)
		}
	} else {
		if err := r.db.WithContext(ctx).Save(&po).Error; err != nil {
			return 0, domainshared.Internal("保存公告失败", err)
		}
	}
	return po.ID, nil
}

func (r *AnnouncementRepository) Delete(ctx context.Context, id int32) error {
	result := r.db.WithContext(ctx).Delete(&model.Announcement{}, id)
	if result.Error != nil {
		return domainshared.Internal("删除公告失败", result.Error)
	}
	if result.RowsAffected == 0 {
		return announcement.ErrNotFound
	}
	return nil
}

var _ announcement.AnnouncementRepository = (*AnnouncementRepository)(nil)

// ============================================================
// ProjectRepository
// ============================================================

// ProjectRepository 项目仓储 GORM 实现
type ProjectRepository struct {
	db *gorm.DB
}

func NewProjectRepository(db *gorm.DB) *ProjectRepository {
	return &ProjectRepository{db: db}
}

func projectToPO(p *project.Project) model.Project {
	po := model.Project{
		ID: p.ID().UUID(), Title: p.Title(), Slug: p.Slug(), Description: p.Description(),
		URL: p.URL(), GithubURL: p.GithubURL(), ImageURL: p.ImageURL(),
		DocsURL: p.DocsURL(), Status: string(p.Status()),
		TechStack: pq.StringArray(p.TechStack()), SortOrder: p.SortOrder(),
	}
	if c := p.CreatedAt(); !c.IsZero() {
		po.CreatedAt = c
		po.UpdatedAt = p.UpdatedAt()
	} else {
		po.CreatedAt = time.Now()
		po.UpdatedAt = time.Now()
	}
	return po
}

// projectPOToDomain PO 重建项目领域对象（纯字段映射，不会失败）
func projectPOToDomain(po model.Project) *project.Project {
	return project.ReconstructProject(
		domainshared.MustParseID(po.ID.String()),
		po.Title, po.Slug, po.Description, po.URL, po.GithubURL, po.ImageURL,
		po.DocsURL, project.Status(po.Status),
		[]string(po.TechStack), po.SortOrder, po.CreatedAt, po.UpdatedAt,
	)
}

func (r *ProjectRepository) FindByID(ctx context.Context, id domainshared.ID) (*project.Project, error) {
	var po model.Project
	if err := r.db.WithContext(ctx).First(&po, "id = ?", id.UUID()).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, project.ErrNotFound
		}
		return nil, domainshared.Internal("查询项目失败", err)
	}
	return projectPOToDomain(po), nil
}

func (r *ProjectRepository) FindBySlug(ctx context.Context, slug string) (*project.Project, error) {
	var po model.Project
	if err := r.db.WithContext(ctx).First(&po, "slug = ?", slug).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, project.ErrNotFound
		}
		return nil, domainshared.Internal("查询项目失败", err)
	}
	return projectPOToDomain(po), nil
}

func (r *ProjectRepository) FindAll(ctx context.Context) ([]*project.Project, error) {
	var pos []model.Project
	if err := r.db.WithContext(ctx).Order("sort_order ASC, created_at DESC").Find(&pos).Error; err != nil {
		return nil, domainshared.Internal("查询项目列表失败", err)
	}
	result := make([]*project.Project, 0, len(pos))
	for _, po := range pos {
		result = append(result, projectPOToDomain(po))
	}
	return result, nil
}

func (r *ProjectRepository) FindPage(ctx context.Context, filter project.ListFilter, q domainshared.PageQuery) (domainshared.PageResult[*project.Project], error) {
	q = q.Normalize()
	query := r.db.WithContext(ctx).Model(&model.Project{}).
		Order("sort_order ASC, created_at DESC, id ASC")
	if filter.Status != "" {
		query = query.Where("status = ?", string(filter.Status))
	}
	var pos []model.Project
	total, err := countAndFind(query, q, &pos, "项目")
	if err != nil {
		return domainshared.PageResult[*project.Project]{}, err
	}
	result := make([]*project.Project, 0, len(pos))
	for _, po := range pos {
		result = append(result, projectPOToDomain(po))
	}
	return domainshared.NewPageResult(q, result, total), nil
}

func (r *ProjectRepository) Save(ctx context.Context, p *project.Project) error {
	po := projectToPO(p)
	if err := r.db.WithContext(ctx).Save(&po).Error; err != nil {
		var state interface{ SQLState() string }
		if errors.Is(err, gorm.ErrDuplicatedKey) || (errors.As(err, &state) && state.SQLState() == "23505") {
			return project.ErrSlugConflict
		}
		return domainshared.Internal("保存项目失败", err)
	}
	return nil
}

func (r *ProjectRepository) Delete(ctx context.Context, id domainshared.ID) error {
	result := r.db.WithContext(ctx).Where("id = ?", id.UUID()).Delete(&model.Project{})
	if result.Error != nil {
		return domainshared.Internal("删除项目失败", result.Error)
	}
	if result.RowsAffected == 0 {
		return project.ErrNotFound
	}
	return nil
}

var _ project.ProjectRepository = (*ProjectRepository)(nil)

// AnnouncementUnitOfWork 在同一 PostgreSQL 事务中执行公告写入与素材引用同步。
type AnnouncementUnitOfWork struct{ db *gorm.DB }

// NewAnnouncementUnitOfWork 构造公告事务工作单元。
func NewAnnouncementUnitOfWork(db *gorm.DB) *AnnouncementUnitOfWork {
	return &AnnouncementUnitOfWork{db: db}
}

// Do 在单个事务中执行 fn，并向回调暴露带事务句柄的 context。
func (u *AnnouncementUnitOfWork) Do(ctx context.Context, fn func(appannouncement.Transaction) error) error {
	return u.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return fn(&announcementTransaction{tx: tx, announcements: NewAnnouncementRepository(tx)})
	})
}

type announcementTransaction struct {
	tx            *gorm.DB
	announcements announcement.AnnouncementRepository
}

func (t *announcementTransaction) Announcements() announcement.AnnouncementRepository {
	return t.announcements
}
func (t *announcementTransaction) TxContext(ctx context.Context) context.Context {
	return withGormTx(ctx, t.tx)
}

// ProjectUnitOfWork 在同一 PostgreSQL 事务中执行项目写入与素材引用同步。
type ProjectUnitOfWork struct{ db *gorm.DB }

// NewProjectUnitOfWork 构造项目事务工作单元。
func NewProjectUnitOfWork(db *gorm.DB) *ProjectUnitOfWork {
	return &ProjectUnitOfWork{db: db}
}

// Do 在单个事务中执行 fn，并向回调暴露带事务句柄的 context。
func (u *ProjectUnitOfWork) Do(ctx context.Context, fn func(appproject.Transaction) error) error {
	return u.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return fn(&projectTransaction{tx: tx, projects: NewProjectRepository(tx)})
	})
}

type projectTransaction struct {
	tx       *gorm.DB
	projects project.ProjectRepository
}

func (t *projectTransaction) Projects() project.ProjectRepository { return t.projects }
func (t *projectTransaction) TxContext(ctx context.Context) context.Context {
	return withGormTx(ctx, t.tx)
}

var _ appannouncement.UnitOfWork = (*AnnouncementUnitOfWork)(nil)
var _ appproject.UnitOfWork = (*ProjectUnitOfWork)(nil)
