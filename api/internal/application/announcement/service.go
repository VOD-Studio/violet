// Package announcement 提供 application 层用例（简化 CQRS，CRUD 模块合一）。
package announcement

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/rs/zerolog/log"

	appshared "violet-api/internal/application/shared"
	domain "violet-api/internal/domain/announcement"
	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
)

// AnnouncementDTO 公告读模型
type AnnouncementDTO struct {
	ID          int32    `json:"id"`
	Title       string   `json:"title"`
	Content     string   `json:"content"`
	Type        string   `json:"type"`     // DB 列名保留,语义为 severity
	Severity    string   `json:"severity"` // 冗余字段,前端消费 severity 语义
	Display     string   `json:"display"`
	IsActive    bool     `json:"is_active"`
	StartTime   string   `json:"start_time,omitempty"`
	EndTime     string   `json:"end_time,omitempty"`
	SortOrder   int      `json:"sort_order"`
	Affects     []string `json:"affects,omitempty"`
	ContentMD   string   `json:"content_md,omitempty"`
	ContentHTML string   `json:"content_html,omitempty"`
	CoverImage  string   `json:"cover_image,omitempty"`
	Excerpt     string   `json:"excerpt,omitempty"`
	LinkURL     string   `json:"link_url,omitempty"`
	LinkText    string   `json:"link_text,omitempty"`
	CreatedAt   string   `json:"created_at"`
	// State 后台列表的排期状态（live/scheduled/ended/inactive），前台接口不返回
	State string `json:"state,omitempty"`
}

// StateCountsDTO 各排期状态的公告数
type StateCountsDTO struct {
	All       int64 `json:"all"`
	Live      int64 `json:"live"`
	Scheduled int64 `json:"scheduled"`
	Ended     int64 `json:"ended"`
	Inactive  int64 `json:"inactive"`
}

// Transaction 提供同一数据库事务内的公告仓储与事务上下文。
type Transaction interface {
	Announcements() domain.AnnouncementRepository
	TxContext(ctx context.Context) context.Context
}

// UnitOfWork 在单个数据库事务内协调公告写入与素材引用同步。
type UnitOfWork interface {
	Do(ctx context.Context, fn func(Transaction) error) error
}

// Service 公告用例服务（简化 DDD：CRUD 不强制 command/query 分包）
type Service struct {
	repo      domain.AnnouncementRepository
	uow       UnitOfWork
	bus       appshared.EventBus
	mediaRefs domainupload.ReferenceSyncer
}

// NewService 构造公告用例服务
func NewService(repo domain.AnnouncementRepository, bus appshared.EventBus) *Service {
	return &Service{repo: repo, bus: bus}
}

// WithUnitOfWork 注入事务工作单元，使公告写入与素材引用同步在同一事务内提交或回滚。
func (s *Service) WithUnitOfWork(uow UnitOfWork) *Service {
	s.uow = uow
	return s
}

// WithMediaRefs 注入权威素材引用同步器，维护公告封面与正文中的本地素材引用。
func (s *Service) WithMediaRefs(syncer domainupload.ReferenceSyncer) *Service {
	s.mediaRefs = syncer
	return s
}

func (s *Service) syncAnnouncementRefs(ctx context.Context, a *domain.Announcement, derefReason string) error {
	if s.mediaRefs == nil || a == nil {
		return nil
	}
	idStr := fmt.Sprintf("%d", a.ID())
	if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerAnnouncement,
		OwnerID:    idStr,
		Field:      "cover_image",
		Protection: domainupload.RefProtectionActive,
		OwnerTitle: a.Title(),
		OwnerHref:  "/admin/announcements",
	}, domainupload.ReferenceTarget{URLs: []string{a.CoverImage()}}, derefReason); err != nil {
		return err
	}
	return s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerAnnouncement,
		OwnerID:    idStr,
		Field:      "content",
		Protection: domainupload.RefProtectionActive,
		OwnerTitle: a.Title(),
		OwnerHref:  "/admin/announcements",
	}, domainupload.ReferenceTarget{Texts: []string{a.Content(), a.ContentMD(), a.ContentHTML()}}, derefReason)
}

// List 获取所有公告
func (s *Service) List(ctx context.Context) ([]AnnouncementDTO, error) {
	items, err := s.repo.FindAll(ctx)
	if err != nil {
		return nil, err
	}
	dtos := make([]AnnouncementDTO, 0, len(items))
	for _, a := range items {
		dtos = append(dtos, toDTO(a))
	}
	return dtos, nil
}

// ListPage 按排期状态与关键字分页获取公告（后台），每条带上按同一时刻计算的排期状态。
func (s *Service) ListPage(ctx context.Context, filter domain.ListFilter, q shared.PageQuery) (shared.PageResult[AnnouncementDTO], error) {
	if filter.Now.IsZero() {
		filter.Now = time.Now()
	}
	result, err := s.repo.FindFilteredPage(ctx, filter, q)
	if err != nil {
		return shared.PageResult[AnnouncementDTO]{}, err
	}
	dtos := make([]AnnouncementDTO, 0, len(result.Items))
	for _, a := range result.Items {
		dto := toDTO(a)
		dto.State = a.ScheduleState(filter.Now)
		dtos = append(dtos, dto)
	}
	return shared.NewPageResult(shared.PageQuery{Page: result.Page, Limit: result.Limit}, dtos, result.Total), nil
}

// CountByState 按关键字统计各排期状态的公告数（后台）。
func (s *Service) CountByState(ctx context.Context, keyword string) (StateCountsDTO, error) {
	counts, err := s.repo.CountByState(ctx, strings.TrimSpace(keyword), time.Now())
	if err != nil {
		return StateCountsDTO{}, err
	}
	return StateCountsDTO{
		All: counts.All, Live: counts.Live, Scheduled: counts.Scheduled,
		Ended: counts.Ended, Inactive: counts.Inactive,
	}, nil
}

// ListActive 获取当前生效的公告（前台展示）
func (s *Service) ListActive(ctx context.Context) ([]AnnouncementDTO, error) {
	items, err := s.repo.FindActive(ctx)
	if err != nil {
		return nil, err
	}
	dtos := make([]AnnouncementDTO, 0, len(items))
	for _, a := range items {
		dtos = append(dtos, toDTO(a))
	}
	return dtos, nil
}

// Get 获取单个公告
func (s *Service) Get(ctx context.Context, id int32) (AnnouncementDTO, error) {
	a, err := s.repo.FindByID(ctx, id)
	if err != nil {
		return AnnouncementDTO{}, err
	}
	return toDTO(a), nil
}

// GetActive 获取单个生效公告（公开端点用，非生效返回 NotFound）
func (s *Service) GetActive(ctx context.Context, id int32) (AnnouncementDTO, error) {
	a, err := s.repo.FindByID(ctx, id)
	if err != nil {
		return AnnouncementDTO{}, err
	}
	if !a.IsCurrentlyActive(time.Now()) {
		return AnnouncementDTO{}, domain.ErrNotFound
	}
	return toDTO(a), nil
}

// CreateInput 创建公告入参
type CreateInput struct {
	Title       string
	Content     string
	Type        string // severity
	Display     string
	StartTime   *time.Time
	EndTime     *time.Time
	SortOrder   int
	Affects     []string
	ContentMD   string
	ContentHTML string
	CoverImage  string
	Excerpt     string
	LinkURL     string
	LinkText    string
}

// Create 创建公告
func (s *Service) Create(ctx context.Context, in CreateInput) (int32, error) {
	a, err := domain.NewAnnouncement(0, in.Title, in.Content, in.Type)
	if err != nil {
		return 0, err
	}
	if err := a.SetLink(in.LinkURL, in.LinkText); err != nil {
		return 0, err
	}
	if in.Display != "" {
		if err := a.SetDisplay(in.Display); err != nil {
			return 0, err
		}
	}
	if err := a.SetTimeRange(in.StartTime, in.EndTime); err != nil {
		return 0, err
	}
	a.SetSortOrder(in.SortOrder)
	a.SetAffects(in.Affects)
	a.SetRichContent(in.ContentMD, in.ContentHTML, in.CoverImage, in.Excerpt)
	var id int32
	if s.uow != nil {
		err = s.uow.Do(ctx, func(tx Transaction) error {
			txCtx := tx.TxContext(ctx)
			savedID, saveErr := tx.Announcements().Save(txCtx, a)
			if saveErr != nil {
				return saveErr
			}
			id = savedID
			a.SetID(savedID)
			return s.syncAnnouncementRefs(txCtx, a, "")
		})
		if err != nil {
			return 0, err
		}
	} else {
		savedID, saveErr := s.repo.Save(ctx, a)
		if saveErr != nil {
			return 0, saveErr
		}
		id = savedID
		// 回填自增 ID，手动构造创建事件发布（聚合根不在 NewAnnouncement 里 RecordEvent）
		a.SetID(savedID)
		if syncErr := s.syncAnnouncementRefs(ctx, a, ""); syncErr != nil {
			_ = s.repo.Delete(ctx, savedID)
			if s.mediaRefs != nil {
				_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerAnnouncement, fmt.Sprintf("%d", savedID), "公告创建引用同步失败回滚")
			}
			return 0, syncErr
		}
	}
	if err := s.bus.Publish(ctx, []shared.DomainEvent{domain.NewAnnouncementCreated(id)}); err != nil {
		log.Warn().Err(err).Msg("发布公告创建事件失败")
	}
	return id, nil
}

// UpdateInput 更新公告入参
type UpdateInput struct {
	ID          int32
	Title       string
	Content     string
	Type        string // severity
	Display     string
	IsActive    *bool
	StartTime   *time.Time
	EndTime     *time.Time
	SortOrder   *int
	Affects     []string
	ContentMD   string
	ContentHTML string
	CoverImage  string
	Excerpt     string
	// LinkURL nil 保留原地址；空串清除地址及文字。
	LinkURL *string
	// LinkText nil 保留原文字；空串清除文字。
	LinkText *string
}

// Update 更新公告
//
// display 字段创建后不可变更：不同形态的语义与必填字段不同，
// 中途切换会导致数据不完整（如从 card 切到 article 缺正文 html）。
func (s *Service) Update(ctx context.Context, in UpdateInput) error {
	var updated *domain.Announcement
	if s.uow != nil {
		if err := s.uow.Do(ctx, func(tx Transaction) error {
			txCtx := tx.TxContext(ctx)
			a, err := s.updateWithRepo(txCtx, tx.Announcements(), in, false)
			if err != nil {
				return err
			}
			updated = a
			return nil
		}); err != nil {
			return err
		}
	} else {
		a, err := s.updateWithRepo(ctx, s.repo, in, true)
		if err != nil {
			return err
		}
		updated = a
	}
	s.publishEvents(ctx, updated)
	return nil
}

func (s *Service) updateWithRepo(ctx context.Context, repo domain.AnnouncementRepository, in UpdateInput, compensate bool) (*domain.Announcement, error) {
	a, err := repo.FindByID(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	var prev *domain.Announcement
	if compensate {
		prev = cloneAnnouncement(a)
	}
	if in.LinkURL != nil || in.LinkText != nil {
		address, text := a.LinkURL(), a.LinkText()
		if in.LinkText != nil {
			text = *in.LinkText
		}
		if in.LinkURL != nil {
			address = *in.LinkURL
			if address == "" {
				text = ""
			}
		}
		if err := a.UpdateLink(address, text); err != nil {
			return nil, err
		}
	}
	if err := a.Update(in.Title, in.Content, in.Type); err != nil {
		return nil, err
	}
	if in.IsActive != nil {
		a.SetActive(*in.IsActive)
	}
	if in.SortOrder != nil {
		a.SetSortOrder(*in.SortOrder)
	}
	a.SetAffects(in.Affects)
	a.SetRichContent(in.ContentMD, in.ContentHTML, in.CoverImage, in.Excerpt)
	if err := a.SetTimeRange(in.StartTime, in.EndTime); err != nil {
		return nil, err
	}
	if _, err := repo.Save(ctx, a); err != nil {
		return nil, err
	}
	if err := s.syncAnnouncementRefs(ctx, a, "公告内容更新"); err != nil {
		if compensate && prev != nil {
			_, _ = repo.Save(ctx, prev)
			_ = s.syncAnnouncementRefs(ctx, prev, "公告更新引用同步失败回滚")
		}
		return nil, err
	}
	return a, nil
}

func cloneAnnouncement(a *domain.Announcement) *domain.Announcement {
	var startCopy, endCopy *time.Time
	if s := a.StartTime(); s != nil {
		v := *s
		startCopy = &v
	}
	if e := a.EndTime(); e != nil {
		v := *e
		endCopy = &v
	}
	var createdByCopy *shared.ID
	if c := a.CreatedBy(); c != nil {
		v := *c
		createdByCopy = &v
	}
	return domain.ReconstructAnnouncement(
		a.ID(), a.Title(), a.Content(), a.Severity(), a.Display(), a.IsActive(),
		startCopy, endCopy, a.SortOrder(), slices.Clone(a.Affects()),
		a.ContentMD(), a.ContentHTML(), a.CoverImage(), a.Excerpt(), a.LinkURL(), a.LinkText(),
		createdByCopy, a.CreatedAt(), a.UpdatedAt(),
	)
}

// Delete 删除公告
func (s *Service) Delete(ctx context.Context, id int32) error {
	if s.uow != nil {
		if err := s.uow.Do(ctx, func(tx Transaction) error {
			txCtx := tx.TxContext(ctx)
			if err := tx.Announcements().Delete(txCtx, id); err != nil {
				return err
			}
			if s.mediaRefs != nil {
				return s.mediaRefs.ClearOwner(txCtx, domainupload.RefOwnerAnnouncement, fmt.Sprintf("%d", id), "公告删除")
			}
			return nil
		}); err != nil {
			return err
		}
	} else {
		if err := s.repo.Delete(ctx, id); err != nil {
			return err
		}
		if s.mediaRefs != nil {
			_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerAnnouncement, fmt.Sprintf("%d", id), "公告删除")
		}
	}
	// 删除后聚合根不可继续存在，手动构造事件发布
	if err := s.bus.Publish(ctx, []shared.DomainEvent{domain.NewAnnouncementDeleted(id)}); err != nil {
		log.Warn().Err(err).Msg("发布公告删除事件失败")
	}
	return nil
}

// publishEvents 发布聚合根累积的领域事件（审计订阅者消费）
func (s *Service) publishEvents(ctx context.Context, a *domain.Announcement) {
	events := a.PullEvents()
	if len(events) == 0 {
		return
	}
	if err := s.bus.Publish(ctx, events); err != nil {
		log.Warn().Err(err).Msg("发布公告事件失败")
	}
}

func toDTO(a *domain.Announcement) AnnouncementDTO {
	dto := AnnouncementDTO{
		ID: a.ID(), Title: a.Title(), Content: a.Content(),
		Type: a.Severity(), Severity: a.Severity(),
		Display: a.Display(), IsActive: a.IsActive(),
		SortOrder: a.SortOrder(),
		ContentMD: a.ContentMD(), ContentHTML: a.ContentHTML(),
		CoverImage: a.CoverImage(), Excerpt: a.Excerpt(),
		LinkURL: a.LinkURL(), LinkText: a.LinkText(),
		CreatedAt: a.CreatedAt().Format(time.RFC3339),
	}
	if affects := a.Affects(); len(affects) > 0 {
		dto.Affects = affects
	}
	if a.StartTime() != nil {
		dto.StartTime = a.StartTime().Format(time.RFC3339)
	}
	if a.EndTime() != nil {
		dto.EndTime = a.EndTime().Format(time.RFC3339)
	}
	return dto
}
