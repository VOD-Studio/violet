package gorm

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	domainresume "violet-api/internal/domain/resume"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// ResumePDFExportRepository 持久化简历 PDF 导出缓存元数据。
type ResumePDFExportRepository struct {
	db *gorm.DB
}

func NewResumePDFExportRepository(db *gorm.DB) *ResumePDFExportRepository {
	return &ResumePDFExportRepository{db: db}
}

func (r *ResumePDFExportRepository) FindReadyByCacheKey(ctx context.Context, cacheKey string, now time.Time) (*domainresume.PDFExport, error) {
	var row model.ResumePDFExport
	err := r.db.WithContext(ctx).
		Where("cache_key = ? AND status = ? AND expires_at > ?", cacheKey, string(domainresume.PDFStatusReady), now).
		First(&row).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, shared.Internal("查询简历 PDF 缓存记录失败", err)
	}
	return pdfExportFromPO(row), nil
}

func (r *ResumePDFExportRepository) Upsert(ctx context.Context, record *domainresume.PDFExport) error {
	row := model.ResumePDFExport{
		ID:           record.ID.UUID(),
		ResumeID:     record.ResumeID.UUID(),
		CacheKey:     record.CacheKey,
		Status:       string(record.Status),
		StorageKey:   record.StorageKey,
		FileSize:     record.FileSize,
		PageCount:    record.PageCount,
		ErrorMessage: record.ErrorMessage,
		ExpiresAt:    record.ExpiresAt,
		CreatedAt:    record.CreatedAt,
		UpdatedAt:    record.UpdatedAt,
	}
	if err := r.db.WithContext(ctx).
		Clauses(clause.OnConflict{
			Columns: []clause.Column{{Name: "cache_key"}},
			DoUpdates: clause.AssignmentColumns([]string{
				"status", "storage_key", "file_size", "page_count", "error_message", "expires_at", "updated_at",
			}),
		}).
		Create(&row).Error; err != nil {
		return shared.Internal("写入简历 PDF 缓存记录失败", err)
	}
	return nil
}

func (r *ResumePDFExportRepository) ListExpired(ctx context.Context, now time.Time, limit int) ([]*domainresume.PDFExport, error) {
	if limit <= 0 {
		limit = 100
	}
	var rows []model.ResumePDFExport
	if err := r.db.WithContext(ctx).
		Where("expires_at <= ?", now).
		Order("expires_at ASC").
		Limit(limit).
		Find(&rows).Error; err != nil {
		return nil, shared.Internal("查询过期简历 PDF 缓存失败", err)
	}
	out := make([]*domainresume.PDFExport, 0, len(rows))
	for _, row := range rows {
		out = append(out, pdfExportFromPO(row))
	}
	return out, nil
}

func (r *ResumePDFExportRepository) DeleteByIDs(ctx context.Context, ids []shared.ID) error {
	if len(ids) == 0 {
		return nil
	}
	rawIDs := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		rawIDs = append(rawIDs, id.UUID())
	}
	if err := r.db.WithContext(ctx).
		Where("id IN ?", rawIDs).
		Delete(&model.ResumePDFExport{}).Error; err != nil {
		return shared.Internal("删除简历 PDF 缓存记录失败", err)
	}
	return nil
}

func (r *ResumePDFExportRepository) ListByResume(ctx context.Context, resumeID shared.ID) ([]*domainresume.PDFExport, error) {
	var rows []model.ResumePDFExport
	if err := r.db.WithContext(ctx).
		Where("resume_id = ?", resumeID.UUID()).
		Find(&rows).Error; err != nil {
		return nil, shared.Internal("查询简历关联 PDF 缓存失败", err)
	}
	out := make([]*domainresume.PDFExport, 0, len(rows))
	for _, row := range rows {
		out = append(out, pdfExportFromPO(row))
	}
	return out, nil
}

func (r *ResumePDFExportRepository) Stats(ctx context.Context, now time.Time) (int64, int64, error) {
	var row struct {
		Cnt   int64 `gorm:"column:cnt"`
		Total int64 `gorm:"column:total"`
	}
	if err := r.db.WithContext(ctx).Model(&model.ResumePDFExport{}).
		Select("COUNT(*) AS cnt, COALESCE(SUM(file_size), 0) AS total").
		Where("status = ? AND expires_at > ?", string(domainresume.PDFStatusReady), now).
		Scan(&row).Error; err != nil {
		return 0, 0, shared.Internal("统计简历 PDF 缓存占用失败", err)
	}
	return row.Cnt, row.Total, nil
}

func pdfExportFromPO(row model.ResumePDFExport) *domainresume.PDFExport {
	return &domainresume.PDFExport{
		ID:           shared.IDFromUUID(row.ID),
		ResumeID:     shared.IDFromUUID(row.ResumeID),
		CacheKey:     row.CacheKey,
		Status:       domainresume.PDFExportStatus(row.Status),
		StorageKey:   row.StorageKey,
		FileSize:     row.FileSize,
		PageCount:    row.PageCount,
		ErrorMessage: row.ErrorMessage,
		ExpiresAt:    row.ExpiresAt,
		CreatedAt:    row.CreatedAt,
		UpdatedAt:    row.UpdatedAt,
	}
}
