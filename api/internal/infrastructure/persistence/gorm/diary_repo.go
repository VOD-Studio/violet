package gorm

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"gorm.io/datatypes"
	"gorm.io/gorm"

	domaindiary "violet-api/internal/domain/diary"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// DiaryRepository 基于 GORM 的莫芙日记仓储实现。
type DiaryRepository struct {
	db *gorm.DB
}

func NewDiaryRepository(db *gorm.DB) *DiaryRepository { return &DiaryRepository{db: db} }

var _ domaindiary.Repository = (*DiaryRepository)(nil)

func (r *DiaryRepository) Create(ctx context.Context, d *domaindiary.Diary) error {
	po := diaryToPO(d)
	if err := r.db.WithContext(ctx).Create(&po).Error; err != nil {
		return shared.Internal("创建日记失败", err)
	}
	return nil
}

func (r *DiaryRepository) FindByID(ctx context.Context, id shared.ID) (*domaindiary.Diary, error) {
	var po model.Diary
	err := r.db.WithContext(ctx).Where("id = ?", id.UUID()).First(&po).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domaindiary.ErrNotFound
		}
		return nil, shared.Internal("查询日记失败", err)
	}
	return diaryFromPO(&po), nil
}

func (r *DiaryRepository) FindPublicPage(ctx context.Context, cursor *domaindiary.Cursor, filter domaindiary.ListFilter, limit int) ([]*domaindiary.Diary, error) {
	query := r.db.WithContext(ctx).Model(&model.Diary{})
	if filter.Year > 0 {
		if filter.Month >= 1 && filter.Month <= 12 {
			prefix := fmt.Sprintf("%04d-%02d-", filter.Year, filter.Month)
			query = query.Where("diary_date LIKE ?", prefix+"%")
		} else {
			prefix := fmt.Sprintf("%04d-", filter.Year)
			query = query.Where("diary_date LIKE ?", prefix+"%")
		}
	}
	if mood := strings.TrimSpace(filter.Mood); mood != "" {
		query = query.Where("mood = ?", mood)
	}
	if cursor != nil {
		// OR 展开而非元组比较，保持 PostgreSQL 与 SQLite 测试一致。
		query = query.Where(
			"diary_date < ? OR (diary_date = ? AND created_at < ?) OR (diary_date = ? AND created_at = ? AND id < ?)",
			cursor.DiaryDate,
			cursor.DiaryDate, cursor.CreatedAt,
			cursor.DiaryDate, cursor.CreatedAt, cursor.ID.UUID(),
		)
	}
	var rows []model.Diary
	if err := query.Order("diary_date DESC, created_at DESC, id DESC").Limit(limit).Find(&rows).Error; err != nil {
		return nil, shared.Internal("查询日记流失败", err)
	}
	out := make([]*domaindiary.Diary, 0, len(rows))
	for i := range rows {
		out = append(out, diaryFromPO(&rows[i]))
	}
	return out, nil
}

func (r *DiaryRepository) Delete(ctx context.Context, id shared.ID) error {
	res := r.db.WithContext(ctx).Delete(&model.Diary{}, "id = ?", id.UUID())
	if res.Error != nil {
		return shared.Internal("删除日记失败", res.Error)
	}
	if res.RowsAffected == 0 {
		return domaindiary.ErrNotFound
	}
	return nil
}

func diaryToPO(d *domaindiary.Diary) model.Diary {
	images := d.Images()
	if images == nil {
		images = []string{}
	}
	return model.Diary{
		ID:          d.ID().UUID(),
		AuthorID:    d.AuthorID().UUID(),
		DiaryDate:   d.DiaryDate(),
		Title:       d.Title(),
		ContentMD:   d.ContentMD(),
		ContentHTML: d.ContentHTML(),
		Mood:        d.Mood(),
		Images:      datatypes.JSONSlice[string](images),
		CreatedAt:   d.CreatedAt(),
		UpdatedAt:   d.UpdatedAt(),
	}
}

func diaryFromPO(po *model.Diary) *domaindiary.Diary {
	images := make([]string, len(po.Images))
	copy(images, po.Images)
	return domaindiary.Reconstruct(
		shared.IDFromUUID(po.ID),
		shared.IDFromUUID(po.AuthorID),
		po.DiaryDate,
		po.Title,
		po.ContentMD,
		po.ContentHTML,
		po.Mood,
		images,
		po.CreatedAt,
		po.UpdatedAt,
	)
}
