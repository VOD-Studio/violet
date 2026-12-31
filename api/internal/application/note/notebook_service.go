package note

import (
	"context"
	"strings"
	"time"

	domainnote "violet-api/internal/domain/note"
	"violet-api/internal/domain/shared"
)

// NotebookService 编排轻量笔记本的后台管理与公开阅读查询。
type NotebookService struct {
	clock     func() time.Time
	notebooks domainnote.NotebookRepository
	notes     domainnote.Repository
}

func NewNotebookService(notebooks domainnote.NotebookRepository, notes domainnote.Repository) *NotebookService {
	return &NotebookService{clock: time.Now, notebooks: notebooks, notes: notes}
}

// ListAdmin 列出全部笔记本及其含草稿/已发布笔记计数。
func (s *NotebookService) ListAdmin(ctx context.Context) ([]NotebookAdminDTO, error) {
	rows, err := s.notebooks.ListAdmin(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]NotebookAdminDTO, 0, len(rows))
	for _, row := range rows {
		out = append(out, toNotebookAdminDTO(row.Notebook, row.NoteCount, row.PublishedCount))
	}
	return out, nil
}

// Create 新建笔记本，自动排在当前末尾。
func (s *NotebookService) Create(ctx context.Context, in CreateNotebookInput) (NotebookAdminDTO, error) {
	authorID, err := shared.ParseID(strings.TrimSpace(in.UserID))
	if err != nil {
		return NotebookAdminDTO{}, shared.BadRequest("作者身份无效")
	}
	existing, err := s.notebooks.ListAdmin(ctx)
	if err != nil {
		return NotebookAdminDTO{}, err
	}
	maxOrder := 0
	for _, row := range existing {
		if order := row.Notebook.SortOrder(); order > maxOrder {
			maxOrder = order
		}
	}
	nextOrder := maxOrder + 1
	nb, err := domainnote.NewNotebook(shared.NewID(), authorID, in.Title, in.Description, nextOrder, s.clock())
	if err != nil {
		return NotebookAdminDTO{}, err
	}
	if err := s.notebooks.Create(ctx, nb); err != nil {
		return NotebookAdminDTO{}, err
	}
	return toNotebookAdminDTO(nb, 0, 0), nil
}

// Update 编辑笔记本标题与简介。
func (s *NotebookService) Update(ctx context.Context, in UpdateNotebookInput) (NotebookAdminDTO, error) {
	id, err := parseNotebookID(in.NotebookID)
	if err != nil {
		return NotebookAdminDTO{}, err
	}
	nb, err := s.notebooks.FindByID(ctx, id)
	if err != nil {
		return NotebookAdminDTO{}, err
	}
	if err := nb.Edit(in.Title, in.Description, s.clock()); err != nil {
		return NotebookAdminDTO{}, err
	}
	if err := s.notebooks.Save(ctx, nb); err != nil {
		return NotebookAdminDTO{}, err
	}
	rows, err := s.notebooks.ListAdmin(ctx)
	if err != nil {
		return toNotebookAdminDTO(nb, 0, 0), nil
	}
	for _, row := range rows {
		if row.Notebook.ID().Equal(nb.ID()) {
			return toNotebookAdminDTO(nb, row.NoteCount, row.PublishedCount), nil
		}
	}
	return toNotebookAdminDTO(nb, 0, 0), nil
}

// Delete 删除笔记本（原归属该笔记本的笔记自动置空 notebook_id，不删除笔记本身）。
func (s *NotebookService) Delete(ctx context.Context, notebookID string) error {
	id, err := parseNotebookID(notebookID)
	if err != nil {
		return err
	}
	return s.notebooks.Delete(ctx, id)
}

// ReorderNotebooks 按给定顺序更新笔记本侧栏排序。
func (s *NotebookService) ReorderNotebooks(ctx context.Context, rawIDs []string) error {
	ids, err := parseUniqueIDs(rawIDs, "笔记本 ID 无效")
	if err != nil {
		return err
	}
	return s.notebooks.ReorderNotebooks(ctx, ids)
}

// ReorderNotes 按给定顺序更新指定笔记本内的笔记阅读顺序。
func (s *NotebookService) ReorderNotes(ctx context.Context, notebookID string, rawNoteIDs []string) error {
	nbID, err := parseNotebookID(notebookID)
	if err != nil {
		return err
	}
	if _, err := s.notebooks.FindByID(ctx, nbID); err != nil {
		return err
	}
	noteIDs, err := parseUniqueIDs(rawNoteIDs, "笔记 ID 无效")
	if err != nil {
		return err
	}
	return s.notebooks.ReorderNotes(ctx, nbID, noteIDs)
}

// GetPublicBook 返回公开笔记本概览及按阅读顺序排列的已发布笔记列表。
func (s *NotebookService) GetPublicBook(ctx context.Context, notebookID string) (PublicNotebookDetailDTO, error) {
	id, err := parseNotebookID(notebookID)
	if err != nil {
		return PublicNotebookDetailDTO{}, err
	}
	nb, err := s.notebooks.FindByID(ctx, id)
	if err != nil {
		return PublicNotebookDetailDTO{}, err
	}
	rows, err := s.notes.FindPublishedByNotebook(ctx, id)
	if err != nil {
		return PublicNotebookDetailDTO{}, err
	}
	notes := make([]PublicNoteDTO, 0, len(rows))
	for _, row := range rows {
		notes = append(notes, toPublicDTO(row))
	}
	return PublicNotebookDetailDTO{
		ID:          nb.ID().String(),
		Title:       nb.Title(),
		Description: nb.Description(),
		NoteCount:   len(notes),
		Notes:       notes,
	}, nil
}

func parseNotebookID(raw string) (shared.ID, error) {
	id, err := shared.ParseID(strings.TrimSpace(raw))
	if err != nil {
		return shared.ID{}, domainnote.ErrNotebookNotFound
	}
	return id, nil
}

func parseUniqueIDs(raw []string, errMsg string) ([]shared.ID, error) {
	seen := make(map[shared.ID]struct{}, len(raw))
	ids := make([]shared.ID, 0, len(raw))
	for _, item := range raw {
		id, err := shared.ParseID(strings.TrimSpace(item))
		if err != nil {
			return nil, shared.BadRequest(errMsg)
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	return ids, nil
}

func toNotebookAdminDTO(nb *domainnote.Notebook, noteCount, publishedCount int64) NotebookAdminDTO {
	return NotebookAdminDTO{
		ID:             nb.ID().String(),
		AuthorID:       nb.AuthorID().String(),
		Title:          nb.Title(),
		Description:    nb.Description(),
		SortOrder:      nb.SortOrder(),
		NoteCount:      noteCount,
		PublishedCount: publishedCount,
		CreatedAt:      formatTime(nb.CreatedAt()),
		UpdatedAt:      formatTime(nb.UpdatedAt()),
	}
}
