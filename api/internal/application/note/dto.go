package note

import (
	"regexp"
	"time"

	domainnote "violet-api/internal/domain/note"
)

var headingTagPattern = regexp.MustCompile(`(?i)<h[23]\b`)

// NoteDTO 后台笔记详情（含草稿态与 Markdown 源）。
type NoteDTO struct {
	ID       string `json:"id"`
	AuthorID string `json:"author_id"`
	// Title 空串表示无标题。
	Title string `json:"title"`
	// Status 为 draft 或 published。
	Status string `json:"status"`
	// ContentMD 编辑态正文源。
	ContentMD string `json:"content_md"`
	// ContentHTML 阅读端权威渲染源。
	ContentHTML string   `json:"content_html"`
	Tags        []string `json:"tags"`
	// CreatedAt / UpdatedAt RFC3339。
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`
	// PublishedAt nil 表示从未发布；非 nil 为 RFC3339。
	PublishedAt *string    `json:"published_at"`
	Journal     JournalDTO `json:"journal"`
}

// NoteSummaryDTO 后台笔记列表项，不含完整正文。
type NoteSummaryDTO struct {
	ID          string   `json:"id"`
	AuthorID    string   `json:"author_id"`
	Title       string   `json:"title"`
	Status      string   `json:"status"`
	Tags        []string `json:"tags"`
	CreatedAt   string   `json:"created_at"`
	UpdatedAt   string   `json:"updated_at"`
	PublishedAt *string  `json:"published_at"`
	// Excerpt 正文去掉 Markdown 标记后的开头，最多 80 字；用于清单第二行摘要。
	Excerpt string `json:"excerpt"`
	// Journal 类型、所属笔记本、关联项目与踩坑记录（含是否已解决）。
	Journal JournalDTO `json:"journal"`
}

// PublicNoteDTO 公开笔记投影（阅读端）。
type PublicNoteDTO struct {
	ID string `json:"id"`
	// Title 空串表示无标题。
	Title string `json:"title"`
	// ContentHTML 阅读端权威渲染源。
	ContentHTML string   `json:"content_html"`
	Tags        []string `json:"tags"`
	// PublishedAt RFC3339。
	PublishedAt string `json:"published_at"`
	// UpdatedAt RFC3339，供主题笔记展示最近更新时间。
	UpdatedAt string `json:"updated_at"`
	// SectionCount 正文 H2/H3 小节数，供主题笔记展示「N 节」。
	SectionCount int             `json:"section_count"`
	Type         domainnote.Type `json:"type"`
	// Project 未关联或项目已移除时为 nil。
	Project *PublicNoteProjectDTO `json:"project"`
	// Notebook 所属笔记本摘要；未归入任何笔记本时为 nil。
	Notebook *PublicNoteNotebookDTO `json:"notebook"`
	// NotebookOrder 笔记本内阅读顺序值（升序）。
	NotebookOrder int `json:"notebook_order"`
	// Pitfall 非踩坑手记为 nil。
	Pitfall *PitfallDTO `json:"pitfall"`
}

// PublicNoteProjectDTO 只包含笔记公开列表和详情消费的项目字段。
type PublicNoteProjectDTO struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

// PublicNoteNotebookDTO 只包含笔记公开列表和详情消费的笔记本摘要。
type PublicNoteNotebookDTO struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

// PitfallDTO 空字符串表示该段未填写；Code 保留原始空格和换行。
type PitfallDTO struct {
	Symptom  string `json:"symptom"`
	Cause    string `json:"cause"`
	Remedy   string `json:"remedy"`
	Resolved bool   `json:"resolved"`
	Code     string `json:"code"`
}

// JournalDTO 非空值作为一组替换笔记元数据。
type JournalDTO struct {
	Type domainnote.Type `json:"type"`
	// ProjectID nil 时解除项目关联。
	ProjectID *string `json:"project_id"`
	// NotebookID nil 时移出笔记本。
	NotebookID *string `json:"notebook_id,omitempty"`
	// NotebookOrder 在所属笔记本中的顺序值。
	NotebookOrder int `json:"notebook_order,omitempty"`
	// Pitfall 仅在 Type 为 pitfall 时必须提供。
	Pitfall *PitfallDTO `json:"pitfall"`
}

// PublicNotebookDTO 公开侧栏与笔记本概览的笔记本摘要。
type PublicNotebookDTO struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description"`
	NoteCount   int64  `json:"note_count"`
}

// PublicTagCountDTO 公开笔记侧栏标签及已发布笔记数。
type PublicTagCountDTO struct {
	Name  string `json:"name"`
	Slug  string `json:"slug"`
	Count int64  `json:"count"`
}

// SidebarCountsDTO 公开笔记左侧栏类型计数。
type SidebarCountsDTO struct {
	All     int64 `json:"all"`
	Quick   int64 `json:"quick"`
	Topic   int64 `json:"topic"`
	Pitfall int64 `json:"pitfall"`
}

// SidebarDTO 公开笔记页左侧筛选侧栏聚合数据。
type SidebarDTO struct {
	Counts    SidebarCountsDTO    `json:"counts"`
	Notebooks []PublicNotebookDTO `json:"notebooks"`
	Tags      []PublicTagCountDTO `json:"tags"`
}

// PublicNotebookDetailDTO 笔记本公开详情页（元数据 + 排序后的已发布笔记）。
type PublicNotebookDetailDTO struct {
	ID          string          `json:"id"`
	Title       string          `json:"title"`
	Description string          `json:"description"`
	NoteCount   int             `json:"note_count"`
	Notes       []PublicNoteDTO `json:"notes"`
}

// NotebookAdminDTO 管理后台笔记本列表项。
type NotebookAdminDTO struct {
	ID             string `json:"id"`
	AuthorID       string `json:"author_id"`
	Title          string `json:"title"`
	Description    string `json:"description"`
	SortOrder      int    `json:"sort_order"`
	NoteCount      int64  `json:"note_count"`
	PublishedCount int64  `json:"published_count"`
	CreatedAt      string `json:"created_at"`
	UpdatedAt      string `json:"updated_at"`
}

// CreateNotebookInput 新建笔记本入参。
type CreateNotebookInput struct {
	UserID      string
	Title       string
	Description string
}

// UpdateNotebookInput 编辑笔记本入参。
type UpdateNotebookInput struct {
	NotebookID  string
	Title       string
	Description string
}

// CreateInput 创建笔记输入。
type CreateInput struct {
	UserID string
	Title  string
	// ContentMD 正文 Markdown 源，去空白后非空。
	ContentMD string
	Tags      []string
	// Journal 缺省为未分类，不从正文或标题推断类型。
	Journal *JournalDTO
}

// UpdateInput 全量保存输入；状态与发布时间不随编辑变化。
type UpdateInput struct {
	NoteID string
	Title  string
	// ContentMD 正文 Markdown 源，去空白后非空。
	ContentMD string
	Tags      []string
	// Journal 缺省时保留已保存的元数据。
	Journal *JournalDTO
}

// ListQuery 管理列表查询；零值表示不过滤。
type ListQuery struct {
	// Author 只列该用户 ID 的笔记（MCP 作者视角）；空串表示全部作者。
	Author string
	// Status 取 draft 或 published；空串表示全部状态。
	Status string
	// Type 手写类型；空串表示全部类型。
	Type string
	// NotebookID 笔记本 UUID；空串表示全部。
	NotebookID string
	// Keyword 按标题或正文包含该词筛选；计数不受它影响。
	Keyword string
	Page    int
	Limit   int
}

// BrowseQuery 公开笔记的复合游标与可组合筛选。
type BrowseQuery struct {
	Cursor     string
	Limit      int
	TagSlug    string
	Type       domainnote.Type
	ProjectID  string
	NotebookID string
	Keyword    string
}

func toDTO(n *domainnote.Note) NoteDTO {
	return NoteDTO{
		ID:          n.ID().String(),
		AuthorID:    n.AuthorID().String(),
		Title:       n.Title(),
		Status:      n.Status(),
		ContentMD:   n.ContentMD(),
		ContentHTML: n.ContentHTML(),
		Tags:        nonNilTags(n.Tags()),
		CreatedAt:   formatTime(n.CreatedAt()),
		UpdatedAt:   formatTime(n.UpdatedAt()),
		PublishedAt: formatTimePtr(n.PublishedAt()),
		Journal:     toJournalDTO(n.Journal()),
	}
}

func toSummaryDTO(n *domainnote.Note) NoteSummaryDTO {
	return NoteSummaryDTO{
		ID:          n.ID().String(),
		AuthorID:    n.AuthorID().String(),
		Title:       n.Title(),
		Status:      n.Status(),
		Tags:        nonNilTags(n.Tags()),
		CreatedAt:   formatTime(n.CreatedAt()),
		UpdatedAt:   formatTime(n.UpdatedAt()),
		PublishedAt: formatTimePtr(n.PublishedAt()),
		Excerpt:     summaryExcerpt(n.ContentMD(), summaryExcerptRunes),
		Journal:     toJournalDTO(n.Journal()),
	}
}

func toJournalDTO(j domainnote.Journal) JournalDTO {
	out := JournalDTO{
		Type:          j.Type,
		NotebookOrder: j.NotebookOrder,
		Pitfall:       (*PitfallDTO)(j.Pitfall),
	}
	if j.ProjectID != nil {
		id := j.ProjectID.String()
		out.ProjectID = &id
	}
	if j.NotebookID != nil {
		id := j.NotebookID.String()
		out.NotebookID = &id
	}
	return out
}

func toPublicDTO(p domainnote.PublishedNote) PublicNoteDTO {
	var project *PublicNoteProjectDTO
	if p.Project != nil {
		project = &PublicNoteProjectDTO{ID: p.Project.ID.String(), Title: p.Project.Title}
	}
	var notebook *PublicNoteNotebookDTO
	if p.Notebook != nil {
		notebook = &PublicNoteNotebookDTO{ID: p.Notebook.ID.String(), Title: p.Notebook.Title}
	}
	updatedAt := p.UpdatedAt
	if updatedAt.IsZero() {
		updatedAt = p.PublishedAt
	}
	return PublicNoteDTO{
		ID:            p.ID.String(),
		Title:         p.Title,
		ContentHTML:   p.ContentHTML,
		Tags:          nonNilTags(p.Tags),
		PublishedAt:   p.PublishedAt.UTC().Format(time.RFC3339Nano),
		UpdatedAt:     updatedAt.UTC().Format(time.RFC3339),
		SectionCount:  countHTMLSections(p.ContentHTML),
		Type:          p.Type,
		Project:       project,
		Notebook:      notebook,
		NotebookOrder: p.NotebookOrder,
		Pitfall:       (*PitfallDTO)(p.Pitfall),
	}
}

func countHTMLSections(contentHTML string) int {
	if contentHTML == "" {
		return 0
	}
	return len(headingTagPattern.FindAllStringIndex(contentHTML, -1))
}

func nonNilTags(tags []string) []string {
	if tags == nil {
		return []string{}
	}
	return tags
}

func formatTime(t time.Time) string { return t.UTC().Format(time.RFC3339) }

func formatTimePtr(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := formatTime(*t)
	return &s
}
