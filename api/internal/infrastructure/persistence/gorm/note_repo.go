package gorm

import (
	"context"
	"errors"
	"fmt"
	"html"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"

	domainnote "violet-api/internal/domain/note"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

type NoteRepository struct {
	db *gorm.DB
}

func NewNoteRepository(db *gorm.DB) *NoteRepository { return &NoteRepository{db: db} }

var _ domainnote.Repository = (*NoteRepository)(nil)

func (r *NoteRepository) Create(ctx context.Context, n *domainnote.Note) error {
	po := noteToPO(n)
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&po).Error; err != nil {
			return noteWriteError("创建笔记失败", err)
		}
		return replaceNoteTags(tx, &po, n.Tags())
	})
}

func (r *NoteRepository) FindByID(ctx context.Context, id shared.ID) (*domainnote.Note, error) {
	var po model.Note
	err := r.db.WithContext(ctx).Preload("Tags").Where("id = ?", id.UUID()).First(&po).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domainnote.ErrNotFound
		}
		return nil, shared.Internal("查询笔记失败", err)
	}
	return noteFromPO(&po), nil
}

func (r *NoteRepository) Save(ctx context.Context, n *domainnote.Note) error {
	po := noteToPO(n)
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Save(&po).Error; err != nil {
			return noteWriteError("保存笔记失败", err)
		}
		return replaceNoteTags(tx, &po, n.Tags())
	})
}

func noteWriteError(message string, err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23503" {
		switch pgErr.ConstraintName {
		case "notes_project_id_fkey":
			return shared.BadRequest("关联项目不存在")
		case "notes_notebook_id_fkey":
			return shared.BadRequest("所属笔记本不存在")
		}
	}
	return shared.Internal(message, err)
}

func (r *NoteRepository) Delete(ctx context.Context, id shared.ID) error {
	res := r.db.WithContext(ctx).Delete(&model.Note{}, "id = ?", id.UUID())
	if res.Error != nil {
		return shared.Internal("删除笔记失败", res.Error)
	}
	if res.RowsAffected == 0 {
		return domainnote.ErrNotFound
	}
	return nil
}

// adminNotes 管理列表的作者与状态筛选；类型筛选由调用方决定是否叠加。
func (r *NoteRepository) adminNotes(ctx context.Context, filter domainnote.ListFilter) *gorm.DB {
	query := r.db.WithContext(ctx).Model(&model.Note{})
	if filter.AuthorID != nil {
		query = query.Where("author_id = ?", filter.AuthorID.UUID())
	}
	if filter.Status != "" {
		query = query.Where("status = ?", filter.Status)
	}
	return query
}

func (r *NoteRepository) FindPage(ctx context.Context, filter domainnote.ListFilter, q shared.PageQuery) (shared.PageResult[*domainnote.Note], error) {
	query := r.adminNotes(ctx, filter)
	if filter.Type != "" {
		query = query.Where("note_type = ?", filter.Type)
	}
	if filter.NotebookID != nil {
		query = query.Where("notebook_id = ?", filter.NotebookID.UUID())
	}
	if keyword := strings.TrimSpace(filter.Keyword); keyword != "" {
		like := "%" + likeEscaper.Replace(keyword) + "%"
		query = query.Where("(LOWER(COALESCE(title, '')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(content_md) LIKE LOWER(?) ESCAPE '\\')", like, like)
	}
	var rows []model.Note
	total, err := countAndFind(query.Order("created_at DESC, id DESC").Preload("Tags"), q, &rows, "笔记")
	if err != nil {
		return shared.PageResult[*domainnote.Note]{}, err
	}
	items := make([]*domainnote.Note, 0, len(rows))
	for i := range rows {
		items = append(items, noteFromPO(&rows[i]))
	}
	return shared.NewPageResult(q, items, total), nil
}

// CountByType 一次聚合各手写类型数量。
func (r *NoteRepository) CountByType(ctx context.Context, filter domainnote.ListFilter) (domainnote.TypeCounts, error) {
	var counts domainnote.TypeCounts
	today := "0 AS today"
	var args []any
	if !filter.TodayStart.IsZero() {
		today = "COUNT(*) FILTER (WHERE created_at >= ?) AS today"
		args = append(args, filter.TodayStart)
	}
	err := r.adminNotes(ctx, filter).Select(
		"COUNT(*) AS \"all\", "+
			"COUNT(*) FILTER (WHERE note_type = 'quick') AS quick, "+
			"COUNT(*) FILTER (WHERE note_type = 'topic') AS topic, "+
			"COUNT(*) FILTER (WHERE note_type = 'unclassified') AS unclassified, "+
			"COUNT(*) FILTER (WHERE note_type = 'pitfall') AS pitfall, "+
			"COUNT(*) FILTER (WHERE note_type = 'idea') AS idea, "+
			"COUNT(*) FILTER (WHERE note_type = 'excerpt') AS excerpt, "+
			today,
		args...,
	).Scan(&counts).Error
	if err != nil {
		return domainnote.TypeCounts{}, shared.Internal("统计笔记类型失败", err)
	}
	return counts, nil
}

func (r *NoteRepository) FindPublishedPage(ctx context.Context, cursor *domainnote.PublishedCursor, filter domainnote.BrowseFilter, limit int) ([]domainnote.PublishedNote, error) {
	query := r.publishedNotes(ctx)
	if filter.Type != "" {
		if filter.Type == domainnote.TypeQuick {
			query = query.Where("note_type IN ?", domainnote.QuickLikeTypes())
		} else {
			query = query.Where("note_type = ?", filter.Type)
		}
	}
	if filter.ProjectID != nil {
		query = query.Where("project_id = ?", filter.ProjectID.UUID())
	}
	if filter.NotebookID != nil {
		query = query.Where("notebook_id = ?", filter.NotebookID.UUID())
	}
	if filter.TagSlug != "" {
		query = query.Where(
			"id IN (SELECT nt.note_id FROM note_tags nt JOIN tags t ON nt.tag_id = t.id WHERE t.slug = ?)",
			filter.TagSlug,
		)
	}
	if keyword := strings.TrimSpace(filter.Keyword); keyword != "" {
		like := "%" + likeEscaper.Replace(keyword) + "%"
		query = query.Where("(LOWER(COALESCE(title, '')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(content_md) LIKE LOWER(?) ESCAPE '\\')", like, like)
	}
	if cursor != nil {
		// OR 展开而非行值比较，兼容 SQLite 契约测试（与 tweet/gallery 同款）。
		query = query.Where(
			"published_at < ? OR (published_at = ? AND id < ?)",
			cursor.PublishedAt, cursor.PublishedAt, cursor.ID.UUID(),
		)
	}
	var rows []model.Note
	if err := query.Order("published_at DESC, id DESC").Limit(limit).Find(&rows).Error; err != nil {
		return nil, shared.Internal("查询公开笔记流失败", err)
	}
	out := make([]domainnote.PublishedNote, 0, len(rows))
	for i := range rows {
		out = append(out, publishedNoteFromPO(&rows[i]))
	}
	return out, nil
}

func (r *NoteRepository) FindPublishedByID(ctx context.Context, id shared.ID) (domainnote.PublishedNote, error) {
	var po model.Note
	err := r.publishedNotes(ctx).Where("id = ?", id.UUID()).First(&po).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return domainnote.PublishedNote{}, domainnote.ErrNotFound
		}
		return domainnote.PublishedNote{}, shared.Internal("查询公开笔记失败", err)
	}
	return publishedNoteFromPO(&po), nil
}

const (
	// maxNotebookPublicNotes 公开笔记本目录单次返回上限，避免超大笔记本拖慢接口与 SSR。
	maxNotebookPublicNotes = 200
	// notebookExcerptPrefixChars 数据库层截断的 Markdown 前缀长度，避免读取超大完整正文。
	notebookExcerptPrefixChars = 600
	// notebookExcerptRunes 目录卡片展示的纯文本摘要上限。
	notebookExcerptRunes = 180
)

func (r *NoteRepository) FindPublishedByNotebook(ctx context.Context, notebookID shared.ID) ([]domainnote.PublishedNote, error) {
	var rows []struct {
		ID             uuid.UUID
		Title          string
		NoteType       string
		PublishedAt    *time.Time
		UpdatedAt      time.Time
		NotebookOrder  int
		ContentPreview string
	}
	err := r.db.WithContext(ctx).Model(&model.Note{}).
		Select(
			"id, title, note_type, published_at, updated_at, notebook_order, SUBSTR(content_md, 1, ?) AS content_preview",
			notebookExcerptPrefixChars,
		).
		Where("status = ? AND notebook_id = ?", domainnote.StatusPublished, notebookID.UUID()).
		Order("notebook_order ASC, published_at ASC, id ASC").
		Limit(maxNotebookPublicNotes).
		Scan(&rows).Error
	if err != nil {
		return nil, shared.Internal("查询笔记本笔记列表失败", err)
	}
	out := make([]domainnote.PublishedNote, 0, len(rows))
	for i := range rows {
		excerpt := compactNotebookPreview(rows[i].ContentPreview, notebookExcerptRunes)
		contentHTML := ""
		if excerpt != "" {
			contentHTML = "<p>" + html.EscapeString(excerpt) + "</p>"
		}
		out = append(out, domainnote.PublishedNote{
			ID:            shared.IDFromUUID(rows[i].ID),
			Title:         rows[i].Title,
			ContentHTML:   contentHTML,
			Tags:          []string{},
			PublishedAt:   derefTime(rows[i].PublishedAt),
			UpdatedAt:     rows[i].UpdatedAt,
			Type:          domainnote.Type(rows[i].NoteType),
			NotebookOrder: rows[i].NotebookOrder,
		})
	}
	return out, nil
}

// compactNotebookPreview 把截断后的 Markdown 前缀压成单行纯文本摘要，供目录页预览使用。
func compactNotebookPreview(raw string, maxRunes int) string {
	s := strings.TrimSpace(raw)
	if s == "" || maxRunes <= 0 {
		return ""
	}
	s = strings.NewReplacer("\r\n", " ", "\n", " ", "\t", " ", "#", "", "*", "", "`", "", ">", "").Replace(s)
	s = strings.Join(strings.Fields(s), " ")
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return s
	}
	return string(runes[:maxRunes]) + "…"
}

func (r *NoteRepository) SidebarSummary(ctx context.Context) (domainnote.SidebarSummary, error) {
	var summary domainnote.SidebarSummary
	var counts struct {
		Total   int64
		Quick   int64
		Topic   int64
		Pitfall int64
	}
	err := r.db.WithContext(ctx).Model(&model.Note{}).
		Where("status = ?", domainnote.StatusPublished).
		Select(
			"COUNT(*) AS total, " +
				"COUNT(*) FILTER (WHERE note_type IN ('quick', 'unclassified', 'idea', 'excerpt')) AS quick, " +
				"COUNT(*) FILTER (WHERE note_type = 'topic') AS topic, " +
				"COUNT(*) FILTER (WHERE note_type = 'pitfall') AS pitfall",
		).
		Scan(&counts).Error
	if err != nil {
		return domainnote.SidebarSummary{}, shared.Internal("统计公开笔记侧栏失败", err)
	}
	summary.Total = counts.Total
	summary.Quick = counts.Quick
	summary.Topic = counts.Topic
	summary.Pitfall = counts.Pitfall

	var nbRows []struct {
		ID          uuid.UUID
		Title       string
		Description string
		NoteCount   int64
	}
	err = r.db.WithContext(ctx).
		Table("note_notebooks nb").
		Select("nb.id, nb.title, nb.description, COUNT(n.id) AS note_count").
		Joins("JOIN notes n ON n.notebook_id = nb.id AND n.status = ?", domainnote.StatusPublished).
		Group("nb.id, nb.title, nb.description, nb.sort_order, nb.created_at").
		Order("nb.sort_order ASC, nb.created_at ASC, nb.id ASC").
		Scan(&nbRows).Error
	if err != nil {
		return domainnote.SidebarSummary{}, shared.Internal("查询公开笔记本列表失败", err)
	}
	summary.Notebooks = make([]domainnote.PublicNotebookItem, 0, len(nbRows))
	for _, row := range nbRows {
		summary.Notebooks = append(summary.Notebooks, domainnote.PublicNotebookItem{
			ID:          shared.IDFromUUID(row.ID),
			Title:       row.Title,
			Description: row.Description,
			NoteCount:   row.NoteCount,
		})
	}

	var tagRows []struct {
		Name  string
		Slug  string
		Count int64
	}
	err = r.db.WithContext(ctx).
		Table("tags t").
		Select("t.name, t.slug, COUNT(DISTINCT nt.note_id) AS count").
		Joins("JOIN note_tags nt ON nt.tag_id = t.id").
		Joins("JOIN notes n ON n.id = nt.note_id AND n.status = ?", domainnote.StatusPublished).
		Group("t.id, t.name, t.slug").
		Order("count DESC, t.name ASC").
		Scan(&tagRows).Error
	if err != nil {
		return domainnote.SidebarSummary{}, shared.Internal("统计公开笔记标签失败", err)
	}
	summary.Tags = make([]domainnote.PublicTagCount, 0, len(tagRows))
	for _, row := range tagRows {
		summary.Tags = append(summary.Tags, domainnote.PublicTagCount{
			Name:  row.Name,
			Slug:  row.Slug,
			Count: row.Count,
		})
	}
	return summary, nil
}

func (r *NoteRepository) publishedNotes(ctx context.Context) *gorm.DB {
	return r.db.WithContext(ctx).Model(&model.Note{}).
		Select("id", "title", "content_html", "published_at", "updated_at", "note_type", "project_id",
			"notebook_id", "notebook_order",
			"pitfall_symptom", "pitfall_cause", "pitfall_remedy", "pitfall_resolved", "pitfall_code").
		Where("status = ?", domainnote.StatusPublished).
		Preload("Tags").
		Preload("Project", func(db *gorm.DB) *gorm.DB {
			return db.Select("id", "title")
		}).
		Preload("Notebook", func(db *gorm.DB) *gorm.DB {
			return db.Select("id", "title")
		})
}

// replaceNoteTags 按 name 解析标签并整体替换关联；语义与 post 仓储一致：
// 请求的标签必须已存在，未知标签报错而非静默丢弃（自动建标签是 MCP
// create_note 的责任，T4 接入）。
func replaceNoteTags(tx *gorm.DB, po *model.Note, tagNames []string) error {
	if len(tagNames) == 0 {
		return tx.Model(po).Association("Tags").Clear()
	}
	var tags []model.Tag
	if err := tx.Where("name IN ?", tagNames).Find(&tags).Error; err != nil {
		return shared.Internal("查询标签失败", err)
	}
	if len(tags) != len(tagNames) {
		found := make(map[string]bool, len(tags))
		for _, t := range tags {
			found[t.Name] = true
		}
		missing := make([]string, 0)
		for _, n := range tagNames {
			if !found[n] {
				missing = append(missing, n)
			}
		}
		return shared.BadRequest(fmt.Sprintf("标签不存在: %s", strings.Join(missing, ", ")))
	}
	return tx.Model(po).Association("Tags").Replace(&tags)
}

func noteToPO(n *domainnote.Note) model.Note {
	journal := n.Journal()
	po := model.Note{
		ID:            n.ID().UUID(),
		AuthorID:      n.AuthorID().UUID(),
		Title:         n.Title(),
		ContentMD:     n.ContentMD(),
		ContentHTML:   n.ContentHTML(),
		Status:        n.Status(),
		PublishedAt:   n.PublishedAt(),
		CreatedAt:     n.CreatedAt(),
		UpdatedAt:     n.UpdatedAt(),
		NoteType:      string(journal.Type),
		NotebookOrder: journal.NotebookOrder,
	}
	if journal.ProjectID != nil {
		id := journal.ProjectID.UUID()
		po.ProjectID = &id
	}
	if journal.NotebookID != nil {
		id := journal.NotebookID.UUID()
		po.NotebookID = &id
	}
	if p := journal.Pitfall; p != nil {
		po.PitfallSymptom = p.Symptom
		po.PitfallCause = p.Cause
		po.PitfallRemedy = p.Remedy
		po.PitfallResolved = p.Resolved
		po.PitfallCode = p.Code
	}
	return po
}

func noteFromPO(po *model.Note) *domainnote.Note {
	tags := make([]string, 0, len(po.Tags))
	for _, t := range po.Tags {
		tags = append(tags, t.Name)
	}
	journal := domainnote.Journal{
		Type:          domainnote.Type(po.NoteType),
		ProjectID:     optionalUUID(po.ProjectID),
		NotebookID:    optionalUUID(po.NotebookID),
		NotebookOrder: po.NotebookOrder,
		Pitfall:       notePitfallFromPO(po),
	}
	return domainnote.Reconstruct(
		shared.IDFromUUID(po.ID), shared.IDFromUUID(po.AuthorID),
		po.Title, po.ContentMD, po.ContentHTML, po.Status,
		po.PublishedAt, po.CreatedAt, po.UpdatedAt, tags, journal,
	)
}

func publishedNoteFromPO(po *model.Note) domainnote.PublishedNote {
	tags := make([]string, 0, len(po.Tags))
	for _, t := range po.Tags {
		tags = append(tags, t.Name)
	}
	var project *domainnote.PublishedProject
	if po.Project != nil {
		project = &domainnote.PublishedProject{ID: shared.IDFromUUID(po.Project.ID), Title: po.Project.Title}
	}
	var notebook *domainnote.PublishedNotebook
	if po.Notebook != nil {
		notebook = &domainnote.PublishedNotebook{ID: shared.IDFromUUID(po.Notebook.ID), Title: po.Notebook.Title}
	}
	return domainnote.PublishedNote{
		ID:            shared.IDFromUUID(po.ID),
		Title:         po.Title,
		ContentHTML:   po.ContentHTML,
		Tags:          tags,
		PublishedAt:   derefTime(po.PublishedAt),
		UpdatedAt:     po.UpdatedAt,
		Type:          domainnote.Type(po.NoteType),
		Project:       project,
		Notebook:      notebook,
		NotebookOrder: po.NotebookOrder,
		Pitfall:       notePitfallFromPO(po),
	}
}

func optionalUUID(id *uuid.UUID) *shared.ID {
	if id == nil {
		return nil
	}
	parsed := shared.IDFromUUID(*id)
	return &parsed
}

func notePitfallFromPO(po *model.Note) *domainnote.Pitfall {
	if po.NoteType != string(domainnote.TypePitfall) {
		return nil
	}
	return &domainnote.Pitfall{
		Symptom: po.PitfallSymptom, Cause: po.PitfallCause, Remedy: po.PitfallRemedy,
		Resolved: po.PitfallResolved, Code: po.PitfallCode,
	}
}

func derefTime(t *time.Time) time.Time {
	if t == nil {
		return time.Time{}
	}
	return *t
}
