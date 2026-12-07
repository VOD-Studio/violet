package roadmap

import (
	"context"
	"time"

	appproject "violet-api/internal/application/project"
	appshared "violet-api/internal/application/shared"
	"violet-api/internal/domain/permission"
	domainproject "violet-api/internal/domain/project"
	domain "violet-api/internal/domain/roadmap"
	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	"violet-api/internal/middleware"

	"github.com/rs/zerolog/log"
)

var siteLocation = time.FixedZone("Asia/Shanghai", 8*60*60)

type Service struct {
	repo      domain.Repository
	projects  domainproject.ProjectRepository
	checker   PermissionChecker
	bus       appshared.EventBus
	now       func() time.Time
	relations RelationReader
	mediaRefs domainupload.ReferenceSyncer
}

// WithMediaRefs 注入权威素材引用同步器，维护路线图条目正文与链接中的本地素材引用。
func (s *Service) WithMediaRefs(syncer domainupload.ReferenceSyncer) *Service {
	s.mediaRefs = syncer
	return s
}

func (s *Service) syncRoadmapItemRef(ctx context.Context, item *domain.Item, derefReason string) {
	if s.mediaRefs == nil || item == nil {
		return
	}
	prot := domainupload.RefProtectionActive
	title := item.Title()
	if item.DeletedAt() != nil {
		prot = domainupload.RefProtectionHistory
		title += "（已移除）"
	}
	links := item.Links()
	urls := make([]string, 0, len(links))
	for _, lk := range links {
		if lk.URL != "" {
			urls = append(urls, lk.URL)
		}
	}
	if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerRoadmapItem,
		OwnerID:    item.ID().String(),
		Field:      "content",
		Protection: prot,
		OwnerTitle: title,
		OwnerHref:  "/admin/projects",
	}, domainupload.ReferenceTarget{URLs: urls, Texts: []string{item.Description()}}, derefReason); err != nil {
		log.Warn().Err(err).Stringer("roadmap_item_id", item.ID()).Msg("同步路线图条目素材引用失败")
	}
}

func NewService(repo domain.Repository, projects domainproject.ProjectRepository, checker PermissionChecker, bus appshared.EventBus, options ...Option) *Service {
	service := &Service{repo: repo, projects: projects, checker: checker, bus: bus, now: time.Now}
	for _, option := range options {
		option(service)
	}
	return service
}

// GetBySlug 公开读取项目、全部未删除条目与同一口径的进度概览。
func (s *Service) GetBySlug(ctx context.Context, slug string) (DetailDTO, error) {
	if !domainproject.IsValidSlug(slug) {
		return DetailDTO{}, domainproject.ErrNotFound
	}
	project, err := s.projects.FindBySlug(ctx, slug)
	if err != nil {
		return DetailDTO{}, err
	}
	items, err := s.repo.FindByProject(ctx, project.ID())
	if err != nil {
		return DetailDTO{}, err
	}
	dtos := make([]ItemDTO, 0, len(items))
	for _, item := range items {
		dtos = append(dtos, toDTO(item))
	}
	relations := make([]RelationDTO, 0)
	if s.relations != nil {
		relations, err = s.relations.List(ctx, project.ID().String())
		if err != nil {
			return DetailDTO{}, err
		}
	}
	relations = EnrichRelations(dtos, relations)
	return DetailDTO{Project: appproject.ToDTO(project), Items: dtos, Relations: relations, Progress: progressOf(items)}, nil
}

func (s *Service) Create(ctx context.Context, projectID string, in CreateInput) (ItemDTO, error) {
	if err := requireProjectUpdate(ctx, s.checker); err != nil {
		return ItemDTO{}, err
	}
	pid, err := parseID(projectID)
	if err != nil {
		return ItemDTO{}, err
	}
	stage := domain.Stage(in.Stage)
	if stage == "" {
		stage = domain.Planned
	}
	content, err := makeContent(in.Title, in.Description, in.Tags, in.Links, in.Checklist, in.CompletionDate, in.DeliveredVersion)
	if err != nil {
		return ItemDTO{}, err
	}
	var item *domain.Item
	err = s.repo.WithinProject(ctx, pid, func(repo domain.Repository) error {
		items, err := repo.FindByProject(ctx, pid)
		if err != nil {
			return err
		}
		position, err := domain.PositionBetween(lastPosition(items, stage, shared.ID{}), "")
		if err != nil {
			return err
		}
		number, err := repo.NextNumber(ctx, pid)
		if err != nil {
			return err
		}
		item, err = domain.NewItem(shared.NewID(), pid, number, content, stage, position, s.now().In(siteLocation))
		if err != nil {
			return err
		}
		return repo.Save(ctx, item)
	})
	if err != nil {
		return ItemDTO{}, err
	}
	s.syncRoadmapItemRef(ctx, item, "创建路线图条目")
	s.publishEvents(ctx, item)
	return toDTO(item), nil
}

// Update 全量替换内容；未传完成日期时保留旧值，阶段与排序不受影响。
func (s *Service) Update(ctx context.Context, projectID, itemID string, in UpdateInput) (ItemDTO, error) {
	if err := requireProjectUpdate(ctx, s.checker); err != nil {
		return ItemDTO{}, err
	}
	pid, id, err := parseIDs(projectID, itemID)
	if err != nil {
		return ItemDTO{}, err
	}
	content, err := makeContent(in.Title, in.Description, in.Tags, in.Links, in.Checklist, in.CompletionDate, in.DeliveredVersion)
	if err != nil {
		return ItemDTO{}, err
	}
	var item *domain.Item
	var dto ItemDTO
	err = s.repo.WithinProject(ctx, pid, func(repo domain.Repository) error {
		item, err = findProjectItem(ctx, repo, pid, id, false)
		if err != nil {
			return err
		}
		if in.CompletionDate == nil {
			content.CompletionDate = item.CompletionDate()
		}
		if err := item.UpdateContent(content, s.now().In(siteLocation)); err != nil {
			return err
		}
		if item.HasEvents() {
			if err := repo.Save(ctx, item); err != nil {
				return err
			}
		}
		dto, err = toBlockedDTO(ctx, repo, item)
		return err
	})
	if err != nil {
		return ItemDTO{}, err
	}
	s.syncRoadmapItemRef(ctx, item, "路线图条目变更")
	s.publishEvents(ctx, item)
	return dto, nil
}

func requireProjectUpdate(ctx context.Context, checker PermissionChecker) error {
	if middleware.GetUserID(ctx) == "" {
		return shared.Unauthorized("请先登录")
	}
	if checker == nil || !checker.HasPermission(middleware.GetUserRole(ctx), middleware.GetUserIsRoot(ctx), permission.ProjectUpdate.String()) {
		return shared.Forbidden("需要项目更新权限")
	}
	return nil
}

func parseID(raw string) (shared.ID, error) {
	id, err := shared.ParseID(raw)
	if err != nil || id.IsZero() {
		return shared.ID{}, shared.BadRequest("路线图标识格式无效")
	}
	return id, nil
}

func parseIDs(projectID, itemID string) (shared.ID, shared.ID, error) {
	pid, err := parseID(projectID)
	if err != nil {
		return shared.ID{}, shared.ID{}, err
	}
	id, err := parseID(itemID)
	return pid, id, err
}

func makeContent(title, description string, tags []string, links []LinkDTO, checklist []ChecklistItemDTO, date *string, version string) (domain.Content, error) {
	content := domain.Content{Title: title, Description: description, Tags: tags, DeliveredVersion: version,
		Links: make([]domain.Link, 0, len(links))}
	for _, link := range links {
		content.Links = append(content.Links, domain.Link{Label: link.Label, URL: link.URL})
	}
	content.Checklist = make([]domain.ChecklistItem, 0, len(checklist))
	for _, entry := range checklist {
		content.Checklist = append(content.Checklist, domain.ChecklistItem{Text: entry.Text, Done: entry.Done})
	}
	if date != nil {
		parsed, err := time.Parse(time.DateOnly, *date)
		if err != nil {
			return domain.Content{}, shared.BadRequest("完成日期必须为 YYYY-MM-DD")
		}
		content.CompletionDate = &parsed
	}
	return content, nil
}

func findProjectItem(ctx context.Context, repo domain.Repository, projectID, itemID shared.ID, includeDeleted bool) (*domain.Item, error) {
	item, err := repo.FindByID(ctx, itemID, includeDeleted)
	if err != nil {
		return nil, err
	}
	if !item.ProjectID().Equal(projectID) {
		return nil, domain.ErrNotFound
	}
	return item, nil
}

func lastPosition(items []*domain.Item, stage domain.Stage, excluding shared.ID) string {
	last := ""
	for _, item := range items {
		if item.Stage() == stage && !item.ID().Equal(excluding) && item.Position() > last {
			last = item.Position()
		}
	}
	return last
}

func (s *Service) publishEvents(ctx context.Context, item *domain.Item) {
	events := item.PullEvents()
	if len(events) == 0 || s.bus == nil {
		return
	}
	if err := s.bus.Publish(ctx, events); err != nil {
		log.Warn().Err(err).Msg("发布路线图事件失败")
	}
}
