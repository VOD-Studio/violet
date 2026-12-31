package gorm

import (
	"context"
	"errors"

	"gorm.io/gorm"

	domainnote "violet-api/internal/domain/note"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// NotebookRepository 基于 GORM 的轻量笔记本仓储。
type NotebookRepository struct {
	db *gorm.DB
}

func NewNotebookRepository(db *gorm.DB) *NotebookRepository { return &NotebookRepository{db: db} }

var _ domainnote.NotebookRepository = (*NotebookRepository)(nil)

func (r *NotebookRepository) Create(ctx context.Context, nb *domainnote.Notebook) error {
	po := notebookToPO(nb)
	if err := r.db.WithContext(ctx).Create(&po).Error; err != nil {
		return shared.Internal("创建笔记本失败", err)
	}
	return nil
}

func (r *NotebookRepository) FindByID(ctx context.Context, id shared.ID) (*domainnote.Notebook, error) {
	var po model.NoteNotebook
	err := r.db.WithContext(ctx).Where("id = ?", id.UUID()).First(&po).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domainnote.ErrNotebookNotFound
		}
		return nil, shared.Internal("查询笔记本失败", err)
	}
	return notebookFromPO(&po), nil
}

func (r *NotebookRepository) Save(ctx context.Context, nb *domainnote.Notebook) error {
	po := notebookToPO(nb)
	if err := r.db.WithContext(ctx).Save(&po).Error; err != nil {
		return shared.Internal("保存笔记本失败", err)
	}
	return nil
}

func (r *NotebookRepository) Delete(ctx context.Context, id shared.ID) error {
	res := r.db.WithContext(ctx).Delete(&model.NoteNotebook{}, "id = ?", id.UUID())
	if res.Error != nil {
		return shared.Internal("删除笔记本失败", res.Error)
	}
	if res.RowsAffected == 0 {
		return domainnote.ErrNotebookNotFound
	}
	return nil
}

func (r *NotebookRepository) ListAdmin(ctx context.Context) ([]domainnote.NotebookAdminItem, error) {
	var rows []model.NoteNotebook
	if err := r.db.WithContext(ctx).Order("sort_order ASC, created_at ASC, id ASC").Find(&rows).Error; err != nil {
		return nil, shared.Internal("查询笔记本列表失败", err)
	}
	if len(rows) == 0 {
		return []domainnote.NotebookAdminItem{}, nil
	}
	var countRows []struct {
		NotebookID     string
		NoteCount      int64
		PublishedCount int64
	}
	err := r.db.WithContext(ctx).
		Model(&model.Note{}).
		Select(
			"notebook_id, COUNT(*) AS note_count, COUNT(*) FILTER (WHERE status = ?) AS published_count",
			domainnote.StatusPublished,
		).
		Where("notebook_id IS NOT NULL").
		Group("notebook_id").
		Scan(&countRows).Error
	if err != nil {
		return nil, shared.Internal("统计笔记本笔记数量失败", err)
	}
	countsByID := make(map[string]struct{ total, pub int64 }, len(countRows))
	for _, c := range countRows {
		countsByID[c.NotebookID] = struct{ total, pub int64 }{total: c.NoteCount, pub: c.PublishedCount}
	}
	out := make([]domainnote.NotebookAdminItem, 0, len(rows))
	for i := range rows {
		nb := notebookFromPO(&rows[i])
		c := countsByID[nb.ID().String()]
		out = append(out, domainnote.NotebookAdminItem{
			Notebook:       nb,
			NoteCount:      c.total,
			PublishedCount: c.pub,
		})
	}
	return out, nil
}

func (r *NotebookRepository) ReorderNotebooks(ctx context.Context, orderedIDs []shared.ID) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for i, id := range orderedIDs {
			if err := tx.Model(&model.NoteNotebook{}).Where("id = ?", id.UUID()).Update("sort_order", i+1).Error; err != nil {
				return shared.Internal("调整笔记本顺序失败", err)
			}
		}
		return nil
	})
}

func (r *NotebookRepository) ReorderNotes(ctx context.Context, notebookID shared.ID, orderedNoteIDs []shared.ID) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for i, noteID := range orderedNoteIDs {
			if err := tx.Model(&model.Note{}).
				Where("id = ? AND notebook_id = ?", noteID.UUID(), notebookID.UUID()).
				Update("notebook_order", i+1).Error; err != nil {
				return shared.Internal("调整笔记本内顺序失败", err)
			}
		}
		return nil
	})
}

func notebookToPO(nb *domainnote.Notebook) model.NoteNotebook {
	return model.NoteNotebook{
		ID:          nb.ID().UUID(),
		AuthorID:    nb.AuthorID().UUID(),
		Title:       nb.Title(),
		Description: nb.Description(),
		SortOrder:   nb.SortOrder(),
		CreatedAt:   nb.CreatedAt(),
		UpdatedAt:   nb.UpdatedAt(),
	}
}

func notebookFromPO(po *model.NoteNotebook) *domainnote.Notebook {
	return domainnote.ReconstructNotebook(
		shared.IDFromUUID(po.ID),
		shared.IDFromUUID(po.AuthorID),
		po.Title,
		po.Description,
		po.SortOrder,
		po.CreatedAt,
		po.UpdatedAt,
	)
}
