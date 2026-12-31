// Package note 提供 application 层用例。
package note

import (
	"context"
	"strings"
	"time"

	"violet-api/internal/application/markdown"
	domainnote "violet-api/internal/domain/note"
	domainpublication "violet-api/internal/domain/publication"
	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
)

// PublicationTransaction 暴露同一事务中的笔记与发布物 adapter。
type PublicationTransaction interface {
	Notes() domainnote.Repository
	Publications() domainpublication.Writer
}

// PublicationUnitOfWork 保证笔记状态与发布物投影原子提交。
type PublicationUnitOfWork interface {
	Do(ctx context.Context, fn func(PublicationTransaction) error) error
}

// Service 编排笔记的创建、编辑、发布与公开浏览。
// siteLocation 站点时区，「今天」按它划分（与仓库进展的日期一致）。
var siteLocation = time.FixedZone("Asia/Shanghai", 8*60*60)

type Service struct {
	clock          func() time.Time
	repo           domainnote.Repository
	publicationUOW PublicationUnitOfWork
	mediaRefs      domainupload.ReferenceSyncer
}

// NewService 创建笔记用例服务；publicationUOW 负责公开状态与投影的原子写入。
func NewService(repo domainnote.Repository, publicationUOW PublicationUnitOfWork) *Service {
	return &Service{clock: time.Now, repo: repo, publicationUOW: publicationUOW}
}

// WithMediaRefs 注入权威素材引用同步器，维护手记正文与踩坑字段中的本地素材引用。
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

type noteRefSnapshot struct {
	id        string
	title     string
	published bool
	texts     []string
}

func snapshotNoteRefs(n *domainnote.Note) noteRefSnapshot {
	title := n.Title()
	if title == "" {
		title = "手记 " + n.ID().String()[:8]
	}
	texts := []string{n.ContentMD(), n.ContentHTML()}
	if pf := n.Journal().Pitfall; pf != nil {
		texts = append(texts, pf.Symptom, pf.Cause, pf.Remedy)
	}
	return noteRefSnapshot{
		id:        n.ID().String(),
		title:     title,
		published: n.IsPublished(),
		texts:     texts,
	}
}

func (s *Service) syncNoteRefSnapshot(ctx context.Context, snap noteRefSnapshot, derefReason string) error {
	if s.mediaRefs == nil || snap.id == "" {
		return nil
	}
	prot := domainupload.RefProtectionDraft
	if snap.published {
		prot = domainupload.RefProtectionPublished
	}
	return s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerNote,
		OwnerID:    snap.id,
		Field:      "content",
		Protection: prot,
		OwnerTitle: snap.title,
		OwnerHref:  "/admin/notes",
	}, domainupload.ReferenceTarget{Texts: snap.texts}, derefReason)
}

func (s *Service) syncNoteRefs(ctx context.Context, n *domainnote.Note, derefReason string) error {
	if s.mediaRefs == nil || n == nil {
		return nil
	}
	return s.syncNoteRefSnapshot(ctx, snapshotNoteRefs(n), derefReason)
}

// Create 创建草稿笔记；content_html 由 markdown 管线在保存前生成。
func (s *Service) Create(ctx context.Context, in CreateInput) (NoteDTO, error) {
	authorID, err := shared.ParseID(strings.TrimSpace(in.UserID))
	if err != nil {
		return NoteDTO{}, shared.BadRequest("作者身份无效")
	}
	journal, err := parseJournal(in.Journal)
	if err != nil {
		return NoteDTO{}, err
	}
	html, err := markdown.ToHTML(in.ContentMD)
	if err != nil {
		return NoteDTO{}, shared.BadRequest("笔记正文渲染失败")
	}
	n, err := domainnote.NewNote(shared.NewID(), authorID, in.Title, in.ContentMD, html, in.Tags, journal)
	if err != nil {
		return NoteDTO{}, err
	}
	if err := s.repo.Create(ctx, n); err != nil {
		return NoteDTO{}, err
	}
	if err := s.syncNoteRefs(ctx, n, ""); err != nil {
		_ = s.repo.Delete(ctx, n.ID())
		if s.mediaRefs != nil {
			_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerNote, n.ID().String(), "手记创建引用同步失败回滚")
		}
		return NoteDTO{}, err
	}
	return toDTO(n), nil
}

// Update 全量保存可编辑内容；状态与发布时间不变。
func (s *Service) Update(ctx context.Context, in UpdateInput) (NoteDTO, error) {
	id, err := parseID(in.NoteID)
	if err != nil {
		return NoteDTO{}, err
	}
	journal, err := parseJournal(in.Journal)
	if err != nil {
		return NoteDTO{}, err
	}
	html, err := markdown.ToHTML(in.ContentMD)
	if err != nil {
		return NoteDTO{}, shared.BadRequest("笔记正文渲染失败")
	}
	n, err := s.repo.FindByID(ctx, id)
	if err != nil {
		return NoteDTO{}, err
	}
	if err := n.Edit(in.Title, in.ContentMD, html, in.Tags, journal); err != nil {
		return NoteDTO{}, err
	}
	if err := s.saveWithPublication(ctx, n, "手记内容更新"); err != nil {
		return NoteDTO{}, err
	}
	return toDTO(n), nil
}

// Get 读取单条笔记（含草稿）。
func (s *Service) Get(ctx context.Context, noteID string) (NoteDTO, error) {
	id, err := parseID(noteID)
	if err != nil {
		return NoteDTO{}, err
	}
	n, err := s.repo.FindByID(ctx, id)
	if err != nil {
		return NoteDTO{}, err
	}
	return toDTO(n), nil
}

// listFilter 解析管理列表条件；未知类型按参数错误处理。
func listFilter(query ListQuery) (domainnote.ListFilter, error) {
	filter := domainnote.ListFilter{Status: query.Status, Keyword: strings.TrimSpace(query.Keyword)}
	if id, err := shared.ParseID(strings.TrimSpace(query.Author)); err == nil {
		filter.AuthorID = &id
	}
	if raw := strings.TrimSpace(query.Type); raw != "" {
		t := domainnote.Type(raw)
		if !t.IsValid() {
			return domainnote.ListFilter{}, shared.BadRequest("笔记类型无效")
		}
		filter.Type = t
	}
	if raw := strings.TrimSpace(query.NotebookID); raw != "" {
		id, err := shared.ParseID(raw)
		if err != nil {
			return domainnote.ListFilter{}, shared.BadRequest("笔记本 ID 无效")
		}
		filter.NotebookID = &id
	}
	return filter, nil
}

// List 按作者、状态、类型与笔记本筛选分页读取管理列表，created_at 倒序。
func (s *Service) List(ctx context.Context, query ListQuery) ([]NoteSummaryDTO, int64, error) {
	q := shared.PageQuery{Page: query.Page, Limit: query.Limit}.Normalize()
	filter, err := listFilter(query)
	if err != nil {
		return nil, 0, err
	}
	page, err := s.repo.FindPage(ctx, filter, q)
	if err != nil {
		return nil, 0, err
	}
	items := make([]NoteSummaryDTO, 0, len(page.Items))
	for _, n := range page.Items {
		items = append(items, toSummaryDTO(n))
	}
	return items, page.Total, nil
}

// CountByType 管理列表各手写类型数量，遵循作者与状态筛选。
func (s *Service) CountByType(ctx context.Context, query ListQuery) (domainnote.TypeCounts, error) {
	query.Type = ""
	query.Keyword = ""
	query.NotebookID = ""
	filter, err := listFilter(query)
	if err != nil {
		return domainnote.TypeCounts{}, err
	}
	now := s.clock().In(siteLocation)
	filter.TodayStart = time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, siteLocation)
	return s.repo.CountByType(ctx, filter)
}

// Publish 发布笔记；已发布时幂等 no-op。
func (s *Service) Publish(ctx context.Context, noteID string) (NoteDTO, error) {
	id, err := parseID(noteID)
	if err != nil {
		return NoteDTO{}, err
	}
	n, err := s.repo.FindByID(ctx, id)
	if err != nil {
		return NoteDTO{}, err
	}
	n.Publish(time.Now().UTC())
	if err := s.saveWithPublication(ctx, n, "手记发布"); err != nil {
		return NoteDTO{}, err
	}
	return toDTO(n), nil
}

// Delete 物理删除笔记（note_tags 级联）。
func (s *Service) Delete(ctx context.Context, noteID string) error {
	id, err := parseID(noteID)
	if err != nil {
		return err
	}
	if err := s.publicationUOW.Do(ctx, func(tx PublicationTransaction) error {
		if err := tx.Notes().Delete(ctx, id); err != nil {
			return err
		}
		return tx.Publications().Delete(ctx, domainpublication.KindNote, id)
	}); err != nil {
		return err
	}
	if s.mediaRefs != nil {
		_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerNote, id.String(), "手记删除")
	}
	return nil
}

func (s *Service) saveWithPublication(ctx context.Context, n *domainnote.Note, refReason string) error {
	return s.publicationUOW.Do(ctx, func(tx PublicationTransaction) error {
		if err := tx.Notes().Save(ctx, n); err != nil {
			return err
		}
		if err := s.syncNoteRefs(txCtxOf(ctx, tx), n, refReason); err != nil {
			return err
		}
		if !n.IsPublished() || n.PublishedAt() == nil {
			return tx.Publications().Delete(ctx, domainpublication.KindNote, n.ID())
		}
		return tx.Publications().Upsert(ctx, domainpublication.Entry{
			Kind: domainpublication.KindNote, SourceID: n.ID(), RouteKey: n.ID().String(),
			Title: domainpublication.DeriveNoteTitle(n.Title(), n.ContentHTML()), PublishedAt: *n.PublishedAt(),
		})
	})
}

// BrowsePublished 按首次发布日期及 ID 倒序，叠加形态、笔记本、项目、标签与关键词筛选。
func (s *Service) BrowsePublished(ctx context.Context, query BrowseQuery) ([]PublicNoteDTO, string, error) {
	cursor, err := decodePublishedCursor(query.Cursor)
	if err != nil {
		return nil, "", err
	}
	if query.Type != "" && !query.Type.IsValid() {
		return nil, "", shared.BadRequest("笔记类型无效")
	}
	projectID, err := parseJournalProject(query.ProjectID)
	if err != nil {
		return nil, "", err
	}
	notebookID, err := parseOptionalNotebookID(query.NotebookID)
	if err != nil {
		return nil, "", err
	}
	limit := normalizePublicLimit(query.Limit)
	rows, err := s.repo.FindPublishedPage(ctx, cursor, domainnote.BrowseFilter{
		TagSlug:    strings.TrimSpace(query.TagSlug),
		Type:       query.Type,
		ProjectID:  projectID,
		NotebookID: notebookID,
		Keyword:    strings.TrimSpace(query.Keyword),
	}, limit+1)
	if err != nil {
		return nil, "", err
	}
	hasMore := len(rows) > limit
	if hasMore {
		rows = rows[:limit]
	}
	items := make([]PublicNoteDTO, 0, len(rows))
	for _, row := range rows {
		items = append(items, toPublicDTO(row))
	}
	next := ""
	if hasMore && len(rows) > 0 {
		next = EncodePublishedCursor(domainnote.PublishedCursor{
			PublishedAt: rows[len(rows)-1].PublishedAt, ID: rows[len(rows)-1].ID,
		})
	}
	return items, next, nil
}

// GetSidebar 聚合公开笔记页左侧筛选侧栏的类型计数、笔记本目录与标签列表。
func (s *Service) GetSidebar(ctx context.Context) (SidebarDTO, error) {
	summary, err := s.repo.SidebarSummary(ctx)
	if err != nil {
		return SidebarDTO{}, err
	}
	notebooks := make([]PublicNotebookDTO, 0, len(summary.Notebooks))
	for _, nb := range summary.Notebooks {
		notebooks = append(notebooks, PublicNotebookDTO{
			ID:          nb.ID.String(),
			Title:       nb.Title,
			Description: nb.Description,
			NoteCount:   nb.NoteCount,
		})
	}
	tags := make([]PublicTagCountDTO, 0, len(summary.Tags))
	for _, tag := range summary.Tags {
		tags = append(tags, PublicTagCountDTO{
			Name:  tag.Name,
			Slug:  tag.Slug,
			Count: tag.Count,
		})
	}
	return SidebarDTO{
		Counts: SidebarCountsDTO{
			All:     summary.Total,
			Quick:   summary.Quick,
			Topic:   summary.Topic,
			Pitfall: summary.Pitfall,
		},
		Notebooks: notebooks,
		Tags:      tags,
	}, nil
}

// GetPublished 只读取已发布笔记；草稿与无效 ID 一律按不存在处理。
func (s *Service) GetPublished(ctx context.Context, noteID string) (PublicNoteDTO, error) {
	id, err := parseID(noteID)
	if err != nil {
		return PublicNoteDTO{}, err
	}
	row, err := s.repo.FindPublishedByID(ctx, id)
	if err != nil {
		return PublicNoteDTO{}, err
	}
	return toPublicDTO(row), nil
}

func parseJournal(input *JournalDTO) (*domainnote.Journal, error) {
	if input == nil {
		return nil, nil
	}
	var projectID *shared.ID
	if input.ProjectID != nil {
		id, err := parseJournalProject(*input.ProjectID)
		if err != nil {
			return nil, err
		}
		if id == nil {
			return nil, shared.BadRequest("关联项目 ID 无效")
		}
		projectID = id
	}
	var notebookID *shared.ID
	if input.NotebookID != nil {
		id, err := parseOptionalNotebookID(*input.NotebookID)
		if err != nil {
			return nil, err
		}
		if id == nil {
			return nil, shared.BadRequest("所属笔记本 ID 无效")
		}
		notebookID = id
	}
	return &domainnote.Journal{
		Type:          input.Type,
		ProjectID:     projectID,
		NotebookID:    notebookID,
		NotebookOrder: input.NotebookOrder,
		Pitfall:       (*domainnote.Pitfall)(input.Pitfall),
	}, nil
}

func parseJournalProject(raw string) (*shared.ID, error) {
	if raw == "" {
		return nil, nil
	}
	id, err := shared.ParseID(raw)
	if err != nil {
		return nil, shared.BadRequest("关联项目 ID 无效")
	}
	return &id, nil
}

func parseOptionalNotebookID(raw string) (*shared.ID, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}
	id, err := shared.ParseID(raw)
	if err != nil {
		return nil, shared.BadRequest("笔记本 ID 无效")
	}
	return &id, nil
}

func normalizePublicLimit(limit int) int {
	if limit < 1 {
		return 20
	}
	if limit > 50 {
		return 50
	}
	return limit
}

func parseID(s string) (shared.ID, error) {
	id, err := shared.ParseID(strings.TrimSpace(s))
	if err != nil {
		return shared.ID{}, domainnote.ErrNotFound
	}
	return id, nil
}
