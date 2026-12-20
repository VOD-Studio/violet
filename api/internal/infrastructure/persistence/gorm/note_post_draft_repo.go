package gorm

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"

	domainnote "violet-api/internal/domain/note"
	"violet-api/internal/domain/shared"
)

// NotePostDraftRepository 实现手记与转出文章关系的持久化。
type NotePostDraftRepository struct{ db *gorm.DB }

// NewNotePostDraftRepository 创建关系仓储。
func NewNotePostDraftRepository(db *gorm.DB) *NotePostDraftRepository {
	return &NotePostDraftRepository{db: db}
}

// FindByNote 连同文章当前状态读取关系；回收站里的文章同样返回。
func (r *NotePostDraftRepository) FindByNote(ctx context.Context, noteID shared.ID) (*domainnote.PostDraftLink, error) {
	var row struct {
		PostID    uuid.UUID
		Title     string
		Status    string
		DeletedAt *time.Time
	}
	err := r.db.WithContext(ctx).Table("note_post_drafts").
		Select("note_post_drafts.post_id, posts.title, posts.status, posts.deleted_at").
		Joins("JOIN posts ON posts.id = note_post_drafts.post_id").
		Where("note_post_drafts.note_id = ?", noteID.UUID()).
		Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, shared.Internal("查询手记转出的文章失败", err)
	}
	return &domainnote.PostDraftLink{
		PostID:  shared.IDFromUUID(row.PostID),
		Title:   row.Title,
		Status:  row.Status,
		Trashed: row.DeletedAt != nil,
	}, nil
}

// Link 记录关系；主键冲突说明该手记已被转出，由调用方回滚刚建的草稿。
func (r *NotePostDraftRepository) Link(ctx context.Context, noteID, postID shared.ID) error {
	err := r.db.WithContext(ctx).Exec(
		"INSERT INTO note_post_drafts (note_id, post_id) VALUES (?, ?)", noteID.UUID(), postID.UUID(),
	).Error
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return domainnote.ErrPostDraftLinked
	}
	if err != nil {
		return shared.Internal("记录手记转出的文章失败", err)
	}
	return nil
}

var _ domainnote.PostDraftLinkRepository = (*NotePostDraftRepository)(nil)
