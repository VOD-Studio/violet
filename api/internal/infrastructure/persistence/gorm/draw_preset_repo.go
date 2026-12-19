package gorm

import (
	"context"
	"errors"
	"strings"
	"time"

	"gorm.io/datatypes"
	"gorm.io/gorm"

	domaindrawpreset "violet-api/internal/domain/drawpreset"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// DrawPresetRepository 基于 GORM 的抽签短链预设仓储实现。
type DrawPresetRepository struct {
	db *gorm.DB
}

// NewDrawPresetRepository 绑定数据库句柄。
func NewDrawPresetRepository(db *gorm.DB) *DrawPresetRepository {
	return &DrawPresetRepository{db: db}
}

var _ domaindrawpreset.Repository = (*DrawPresetRepository)(nil)

// Create 写入新预设；主键冲突映射为 domaindrawpreset.ErrCodeConflict。
func (r *DrawPresetRepository) Create(ctx context.Context, preset *domaindrawpreset.Preset) error {
	row := model.DrawPreset{
		Code:      preset.Code,
		Payload:   datatypes.JSON(preset.Payload),
		CreatedAt: preset.CreatedAt,
		ExpiresAt: preset.ExpiresAt,
	}
	if err := r.db.WithContext(ctx).Create(&row).Error; err != nil {
		if isDrawPresetDuplicateErr(err) {
			return domaindrawpreset.ErrCodeConflict
		}
		return shared.Internal("保存抽签预设失败", err)
	}
	return nil
}

// FindByCode 按短码读取预设快照；未找到返回 shared.NotFound。
func (r *DrawPresetRepository) FindByCode(ctx context.Context, code string) (*domaindrawpreset.Preset, error) {
	var row model.DrawPreset
	if err := r.db.WithContext(ctx).Where("code = ?", code).First(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, shared.NotFound("抽签预设")
		}
		return nil, shared.Internal("查询抽签预设失败", err)
	}
	return &domaindrawpreset.Preset{
		Code:      row.Code,
		Payload:   []byte(row.Payload),
		CreatedAt: row.CreatedAt,
		ExpiresAt: row.ExpiresAt,
	}, nil
}

// DeleteExpired 批量清理已过期预设行，利用 idx_draw_presets_expires_at 索引回收存储空间。
func (r *DrawPresetRepository) DeleteExpired(ctx context.Context, before time.Time) (int64, error) {
	res := r.db.WithContext(ctx).
		Where("expires_at <= ?", before.UTC()).
		Delete(&model.DrawPreset{})
	if res.Error != nil {
		return 0, shared.Internal("清理过期抽签预设失败", res.Error)
	}
	return res.RowsAffected, nil
}

func isDrawPresetDuplicateErr(err error) bool {
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		return true
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "duplicate key") ||
		strings.Contains(msg, "unique constraint failed") ||
		strings.Contains(msg, "sqlstate 23505")
}
