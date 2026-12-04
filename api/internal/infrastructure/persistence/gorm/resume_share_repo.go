package gorm

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"

	domainresume "violet-api/internal/domain/resume"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// GormResumeShareLinkRepository 基于 GORM 的简历私密分享短链仓储实现。
type GormResumeShareLinkRepository struct {
	db *gorm.DB
}

func NewResumeShareLinkRepository(db *gorm.DB) *GormResumeShareLinkRepository {
	return &GormResumeShareLinkRepository{db: db}
}

func (r *GormResumeShareLinkRepository) Create(ctx context.Context, link *domainresume.ShareLink) error {
	row, err := toResumeShareLinkModel(link)
	if err != nil {
		return err
	}
	return r.db.WithContext(ctx).Create(row).Error
}

func (r *GormResumeShareLinkRepository) Update(ctx context.Context, link *domainresume.ShareLink) error {
	row, err := toResumeShareLinkModel(link)
	if err != nil {
		return err
	}
	updates := map[string]any{
		"label":         row.Label,
		"passcode_hash": row.PasscodeHash,
		"privacy_mask":  row.PrivacyMask,
		"allow_pdf":     row.AllowPDF,
		"expires_at":    row.ExpiresAt,
		"revoked_at":    row.RevokedAt,
		"updated_at":    row.UpdatedAt,
	}
	res := r.db.WithContext(ctx).Model(&model.ResumeShareLink{}).Where("id = ?", row.ID).Updates(updates)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return domainresume.ErrShareNotFound
	}
	return nil
}

func (r *GormResumeShareLinkRepository) FindByID(ctx context.Context, id shared.ID) (*domainresume.ShareLink, error) {
	uid, err := uuid.Parse(id.String())
	if err != nil {
		return nil, domainresume.ErrShareNotFound
	}
	var row model.ResumeShareLink
	if err := r.db.WithContext(ctx).Where("id = ?", uid).First(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domainresume.ErrShareNotFound
		}
		return nil, err
	}
	return toDomainShareLink(&row)
}

func (r *GormResumeShareLinkRepository) FindByToken(ctx context.Context, token string) (*domainresume.ShareLink, error) {
	var row model.ResumeShareLink
	if err := r.db.WithContext(ctx).Where("token = ?", token).First(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domainresume.ErrShareNotFound
		}
		return nil, err
	}
	return toDomainShareLink(&row)
}

func (r *GormResumeShareLinkRepository) ListByResume(ctx context.Context, resumeID shared.ID) ([]*domainresume.ShareLink, error) {
	uid, err := uuid.Parse(resumeID.String())
	if err != nil {
		return []*domainresume.ShareLink{}, nil
	}
	var rows []model.ResumeShareLink
	if err := r.db.WithContext(ctx).
		Where("resume_id = ?", uid).
		Order("created_at DESC, id DESC").
		Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]*domainresume.ShareLink, 0, len(rows))
	for i := range rows {
		item, err := toDomainShareLink(&rows[i])
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, nil
}

func (r *GormResumeShareLinkRepository) ListByOwner(ctx context.Context, ownerID shared.ID) ([]*domainresume.ShareLink, error) {
	uid, err := uuid.Parse(ownerID.String())
	if err != nil {
		return []*domainresume.ShareLink{}, nil
	}
	var rows []model.ResumeShareLink
	if err := r.db.WithContext(ctx).
		Where("owner_id = ?", uid).
		Order("created_at DESC, id DESC").
		Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]*domainresume.ShareLink, 0, len(rows))
	for i := range rows {
		item, err := toDomainShareLink(&rows[i])
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, nil
}

func (r *GormResumeShareLinkRepository) RevokeAllByResume(ctx context.Context, resumeID shared.ID, now time.Time) (int64, error) {
	uid, err := uuid.Parse(resumeID.String())
	if err != nil {
		return 0, nil
	}
	res := r.db.WithContext(ctx).Model(&model.ResumeShareLink{}).
		Where("resume_id = ? AND revoked_at IS NULL", uid).
		Updates(map[string]any{
			"revoked_at": now,
			"updated_at": now,
		})
	return res.RowsAffected, res.Error
}

func (r *GormResumeShareLinkRepository) CountActiveByResume(ctx context.Context, resumeID shared.ID, now time.Time) (int64, error) {
	uid, err := uuid.Parse(resumeID.String())
	if err != nil {
		return 0, nil
	}
	var count int64
	err = r.db.WithContext(ctx).Model(&model.ResumeShareLink{}).
		Where("resume_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)", uid, now).
		Count(&count).Error
	return count, err
}

func (r *GormResumeShareLinkRepository) CountActiveByResumeIDs(ctx context.Context, resumeIDs []shared.ID, now time.Time) (map[shared.ID]int64, error) {
	result := make(map[shared.ID]int64, len(resumeIDs))
	if len(resumeIDs) == 0 {
		return result, nil
	}
	uids := make([]uuid.UUID, 0, len(resumeIDs))
	for _, id := range resumeIDs {
		if uid, err := uuid.Parse(id.String()); err == nil {
			uids = append(uids, uid)
		}
	}
	if len(uids) == 0 {
		return result, nil
	}

	type countRow struct {
		ResumeID uuid.UUID `gorm:"column:resume_id"`
		Cnt      int64     `gorm:"column:cnt"`
	}
	var rows []countRow
	if err := r.db.WithContext(ctx).Model(&model.ResumeShareLink{}).
		Select("resume_id, COUNT(*) AS cnt").
		Where("resume_id IN ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)", uids, now).
		Group("resume_id").
		Scan(&rows).Error; err != nil {
		return nil, err
	}
	for _, row := range rows {
		if sid, err := shared.ParseID(row.ResumeID.String()); err == nil {
			result[sid] = row.Cnt
		}
	}
	return result, nil
}

func (r *GormResumeShareLinkRepository) IncrementView(ctx context.Context, id shared.ID, now time.Time) error {
	uid, err := uuid.Parse(id.String())
	if err != nil {
		return nil
	}
	return r.db.WithContext(ctx).Model(&model.ResumeShareLink{}).
		Where("id = ?", uid).
		Updates(map[string]any{
			"view_count":       gorm.Expr("view_count + 1"),
			"last_accessed_at": now,
		}).Error
}

func (r *GormResumeShareLinkRepository) IncrementDownload(ctx context.Context, id shared.ID, now time.Time) error {
	uid, err := uuid.Parse(id.String())
	if err != nil {
		return nil
	}
	return r.db.WithContext(ctx).Model(&model.ResumeShareLink{}).
		Where("id = ?", uid).
		Updates(map[string]any{
			"download_count":   gorm.Expr("download_count + 1"),
			"last_accessed_at": now,
		}).Error
}

func toResumeShareLinkModel(link *domainresume.ShareLink) (*model.ResumeShareLink, error) {
	id, err := uuid.Parse(link.ID().String())
	if err != nil {
		return nil, err
	}
	resumeID, err := uuid.Parse(link.ResumeID().String())
	if err != nil {
		return nil, err
	}
	ownerID, err := uuid.Parse(link.OwnerID().String())
	if err != nil {
		return nil, err
	}
	maskBytes, err := json.Marshal(link.PrivacyMask())
	if err != nil {
		return nil, err
	}
	return &model.ResumeShareLink{
		ID:             id,
		ResumeID:       resumeID,
		OwnerID:        ownerID,
		Token:          link.Token(),
		Label:          link.Label(),
		PasscodeHash:   link.PasscodeHash(),
		PrivacyMask:    datatypes.JSON(maskBytes),
		AllowPDF:       link.AllowPDF(),
		ExpiresAt:      link.ExpiresAt(),
		RevokedAt:      link.RevokedAt(),
		ViewCount:      link.ViewCount(),
		DownloadCount:  link.DownloadCount(),
		LastAccessedAt: link.LastAccessedAt(),
		CreatedAt:      link.CreatedAt(),
		UpdatedAt:      link.UpdatedAt(),
	}, nil
}

func toDomainShareLink(row *model.ResumeShareLink) (*domainresume.ShareLink, error) {
	id, err := shared.ParseID(row.ID.String())
	if err != nil {
		return nil, err
	}
	resumeID, err := shared.ParseID(row.ResumeID.String())
	if err != nil {
		return nil, err
	}
	ownerID, err := shared.ParseID(row.OwnerID.String())
	if err != nil {
		return nil, err
	}
	var mask domainresume.PrivacyMask
	if len(row.PrivacyMask) > 0 {
		if err := json.Unmarshal(row.PrivacyMask, &mask); err != nil {
			return nil, err
		}
	}
	return domainresume.ReconstituteShareLink(
		id, resumeID, ownerID,
		row.Token, row.Label, row.PasscodeHash,
		mask, row.AllowPDF,
		row.ExpiresAt, row.RevokedAt,
		row.ViewCount, row.DownloadCount,
		row.LastAccessedAt,
		row.CreatedAt, row.UpdatedAt,
	), nil
}

var _ domainresume.ShareLinkRepository = (*GormResumeShareLinkRepository)(nil)
