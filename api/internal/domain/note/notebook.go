package note

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"

	"violet-api/internal/domain/shared"
)

const (
	// MaxNotebookTitleRunes 笔记本名称最大 Unicode 字符数。
	MaxNotebookTitleRunes = 120
	// MaxNotebookDescriptionRunes 笔记本简介最大 Unicode 字符数。
	MaxNotebookDescriptionRunes = 2000
)

// ErrNotebookNotFound 笔记本不存在。
var ErrNotebookNotFound = shared.NotFound("笔记本")

// Notebook 轻量笔记本聚合根，用于将多篇相关笔记按阅读顺序归集（与重型文章系列书分离）。
type Notebook struct {
	// id 笔记本唯一标识。
	id shared.ID
	// authorID 创建者用户 ID。
	authorID shared.ID
	// title 笔记本标题，非空且不超过 MaxNotebookTitleRunes 个字符。
	title string
	// description 笔记本简介，可为空串。
	description string
	// sortOrder 笔记本在侧栏中的展示排序（升序）。
	sortOrder int
	// createdAt 创建时间。
	createdAt time.Time
	// updatedAt 最近更新时间。
	updatedAt time.Time
}

// NewNotebook 创建新笔记本并校验业务约束。
func NewNotebook(id, authorID shared.ID, title, description string, sortOrder int, now time.Time) (*Notebook, error) {
	nb := &Notebook{
		id:        id,
		authorID:  authorID,
		sortOrder: sortOrder,
		createdAt: now.UTC(),
		updatedAt: now.UTC(),
	}
	if err := nb.Edit(title, description, now); err != nil {
		return nil, err
	}
	return nb, nil
}

// ReconstructNotebook 从持久层重建笔记本实体。
func ReconstructNotebook(id, authorID shared.ID, title, description string, sortOrder int, createdAt, updatedAt time.Time) *Notebook {
	return &Notebook{
		id:          id,
		authorID:    authorID,
		title:       title,
		description: description,
		sortOrder:   sortOrder,
		createdAt:   createdAt,
		updatedAt:   updatedAt,
	}
}

// Edit 修改笔记本标题与简介。
func (nb *Notebook) Edit(title, description string, now time.Time) error {
	title = strings.TrimSpace(title)
	if title == "" {
		return shared.BadRequest("笔记本标题不能为空")
	}
	if utf8.RuneCountInString(title) > MaxNotebookTitleRunes {
		return shared.BadRequest("笔记本标题不能超过 120 个字符")
	}
	description = strings.TrimSpace(description)
	if utf8.RuneCountInString(description) > MaxNotebookDescriptionRunes {
		return shared.BadRequest("笔记本简介不能超过 2000 个字符")
	}
	nb.title = title
	nb.description = description
	nb.updatedAt = now.UTC()
	return nil
}

func (nb *Notebook) ID() shared.ID        { return nb.id }
func (nb *Notebook) AuthorID() shared.ID  { return nb.authorID }
func (nb *Notebook) Title() string        { return nb.title }
func (nb *Notebook) Description() string  { return nb.description }
func (nb *Notebook) SortOrder() int       { return nb.sortOrder }
func (nb *Notebook) CreatedAt() time.Time { return nb.createdAt }
func (nb *Notebook) UpdatedAt() time.Time { return nb.updatedAt }

// NotebookAdminItem 后台管理视图下的笔记本摘要。
type NotebookAdminItem struct {
	// Notebook 笔记本实体。
	Notebook *Notebook
	// NoteCount 归入该笔记本的全部笔记数（含草稿）。
	NoteCount int64
	// PublishedCount 已发布笔记数。
	PublishedCount int64
}

// PublicNotebookItem 公开侧栏展示的笔记本摘要。
type PublicNotebookItem struct {
	// ID 笔记本唯一标识。
	ID shared.ID
	// Title 笔记本标题。
	Title string
	// Description 笔记本简介。
	Description string
	// NoteCount 该笔记本下已发布笔记数。
	NoteCount int64
}

// PublicTagCount 公开侧栏标签计数项。
type PublicTagCount struct {
	// Name 标签展示名。
	Name string
	// Slug 标签 URL 标识。
	Slug string
	// Count 使用该标签的已发布笔记数。
	Count int64
}

// SidebarSummary 公开笔记页左侧筛选栏的统计与目录聚合。
type SidebarSummary struct {
	// Total 已发布笔记总数。
	Total int64
	// Quick 随记大类总数（含 quick、unclassified、idea、excerpt）。
	Quick int64
	// Topic 主题笔记总数。
	Topic int64
	// Pitfall 踩坑总数。
	Pitfall int64
	// Notebooks 含有已发布笔记的笔记本列表（按 sort_order 升序）。
	Notebooks []PublicNotebookItem
	// Tags 已发布笔记使用到的标签及计数（按计数降序）。
	Tags []PublicTagCount
}

// NotebookRepository 笔记本持久化端口。
type NotebookRepository interface {
	Create(ctx context.Context, nb *Notebook) error
	FindByID(ctx context.Context, id shared.ID) (*Notebook, error)
	Save(ctx context.Context, nb *Notebook) error
	Delete(ctx context.Context, id shared.ID) error
	ListAdmin(ctx context.Context) ([]NotebookAdminItem, error)
	ReorderNotebooks(ctx context.Context, orderedIDs []shared.ID) error
	ReorderNotes(ctx context.Context, notebookID shared.ID, orderedNoteIDs []shared.ID) error
}
