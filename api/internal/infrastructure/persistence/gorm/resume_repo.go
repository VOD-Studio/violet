package gorm

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"gorm.io/datatypes"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	domainresume "blog-api/internal/domain/resume"
	"blog-api/internal/domain/shared"
	"blog-api/internal/infrastructure/persistence/gorm/model"
)

// ResumeRepository 持久化简历聚合与历史快照。
type ResumeRepository struct {
	db *gorm.DB
}

func NewResumeRepository(db *gorm.DB) *ResumeRepository {
	return &ResumeRepository{db: db}
}

// ResumeUnitOfWork 提供基于 GORM 事务的简历原子操作边界。
type ResumeUnitOfWork struct {
	db *gorm.DB
}

func NewResumeUnitOfWork(db *gorm.DB) *ResumeUnitOfWork {
	return &ResumeUnitOfWork{db: db}
}

func (u *ResumeUnitOfWork) WithinTransaction(ctx context.Context, fn func(ctx context.Context, repo domainresume.Repository, revRepo domainresume.RevisionRepository) error) error {
	return u.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return fn(ctx, NewResumeRepository(tx), NewResumeRevisionRepository(tx))
	})
}

func (u *ResumeUnitOfWork) WithinCreationQuota(ctx context.Context, ownerID shared.ID, limit int, create func(domainresume.Repository) error) error {
	return u.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// 即使该用户还没有简历也能锁定归属行；等待者在拿锁后的下一条语句中读取最新已提交数量。
		var owner struct{ ID string }
		if err := tx.Table("users").Select("id").Clauses(clause.Locking{Strength: "NO KEY UPDATE"}).
			Where("id = ?", ownerID.UUID()).Take(&owner).Error; err != nil {
			return shared.Internal("锁定简历归属用户失败", err)
		}
		repo := NewResumeRepository(tx)
		count, err := repo.CountByOwner(ctx, ownerID)
		if err != nil {
			return err
		}
		if count >= int64(limit) {
			return domainresume.ErrQuotaExceeded
		}
		return create(repo)
	}, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
}

func (r *ResumeRepository) Create(ctx context.Context, entity *domainresume.Resume) error {
	row, err := resumeToPO(entity)
	if err != nil {
		return err
	}
	if err := r.db.WithContext(ctx).Create(&row).Error; err != nil {
		return shared.Internal("创建简历失败", err)
	}
	return nil
}

func (r *ResumeRepository) FindByID(ctx context.Context, id shared.ID) (*domainresume.Resume, error) {
	var row model.Resume
	if err := r.db.WithContext(ctx).Where("id = ? AND deleted_at IS NULL", id.UUID()).First(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domainresume.ErrNotFound
		}
		return nil, shared.Internal("查询简历失败", err)
	}
	return resumeFromPO(row)
}

func (r *ResumeRepository) ListByOwner(ctx context.Context, ownerID shared.ID) ([]*domainresume.Resume, error) {
	var rows []model.Resume
	if err := r.db.WithContext(ctx).
		Where("owner_id = ? AND deleted_at IS NULL", ownerID.UUID()).
		Order("is_primary_public DESC, updated_at DESC, id DESC").
		Find(&rows).Error; err != nil {
		return nil, shared.Internal("查询个人简历列表失败", err)
	}
	out := make([]*domainresume.Resume, 0, len(rows))
	for _, row := range rows {
		entity, err := resumeFromPO(row)
		if err != nil {
			return nil, err
		}
		out = append(out, entity)
	}
	return out, nil
}

func (r *ResumeRepository) CountByOwner(ctx context.Context, ownerID shared.ID) (int64, error) {
	var count int64
	if err := r.db.WithContext(ctx).
		Model(&model.Resume{}).
		Where("owner_id = ? AND deleted_at IS NULL", ownerID.UUID()).
		Count(&count).Error; err != nil {
		return 0, shared.Internal("统计个人简历数量失败", err)
	}
	return count, nil
}

func (r *ResumeRepository) FindPrimaryPublicByOwner(ctx context.Context, ownerID shared.ID) (*domainresume.Resume, error) {
	var row model.Resume
	if err := r.db.WithContext(ctx).
		Where("owner_id = ? AND is_primary_public = ? AND published_doc IS NOT NULL AND deleted_at IS NULL", ownerID.UUID(), true).
		First(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domainresume.ErrPublicNotFound
		}
		return nil, shared.Internal("查询公开主简历失败", err)
	}
	return resumeFromPO(row)
}

func (r *ResumeRepository) FindPublicPage(ctx context.Context, search string, q shared.PageQuery) (shared.PageResult[*domainresume.Resume], error) {
	q = q.Normalize()
	query := r.db.WithContext(ctx).
		Model(&model.Resume{}).
		Where("is_primary_public = ? AND published_doc IS NOT NULL AND deleted_at IS NULL", true)
	if trimmed := strings.TrimSpace(search); trimmed != "" {
		like := "%" + strings.ToLower(trimmed) + "%"
		query = query.Where(
			"LOWER(resumes.title) LIKE ? OR EXISTS (SELECT 1 FROM users u WHERE u.id = resumes.owner_id AND (LOWER(u.username) LIKE ? OR LOWER(u.nickname) LIKE ?))",
			like, like, like,
		)
	}

	var rows []model.Resume
	total, err := countAndFind(query.Order("published_at DESC, updated_at DESC, id DESC"), q, &rows, "公开简历")
	if err != nil {
		return shared.PageResult[*domainresume.Resume]{}, err
	}
	items := make([]*domainresume.Resume, 0, len(rows))
	for _, row := range rows {
		entity, convErr := resumeFromPO(row)
		if convErr != nil {
			return shared.PageResult[*domainresume.Resume]{}, convErr
		}
		items = append(items, entity)
	}
	return shared.NewPageResult(q, items, total), nil
}

func (r *ResumeRepository) SaveWithVersion(ctx context.Context, entity *domainresume.Resume, expectedVersion int64) error {
	row, err := resumeToPO(entity)
	if err != nil {
		return err
	}
	updates := map[string]any{
		"title":               row.Title,
		"locale":              row.Locale,
		"template_id":         row.TemplateID,
		"theme_config":        row.ThemeConfig,
		"schema_version":      row.SchemaVersion,
		"draft_doc":           row.DraftDoc,
		"published_doc":       row.PublishedDoc,
		"published_hash":      row.PublishedHash,
		"is_primary_public":   row.IsPrimaryPublic,
		"public_privacy_mask": row.PublicPrivacyMask,
		"public_allow_pdf":    row.PublicAllowPDF,
		"version":             row.Version,
		"published_at":        row.PublishedAt,
		"updated_at":          row.UpdatedAt,
	}
	res := r.db.WithContext(ctx).
		Model(&model.Resume{}).
		Where("id = ? AND version = ? AND deleted_at IS NULL", entity.GetID().UUID(), expectedVersion).
		Updates(updates)
	if res.Error != nil {
		return shared.Internal("保存简历失败", res.Error)
	}
	if res.RowsAffected != 1 {
		return domainresume.ErrVersionConflict
	}
	return nil
}

func (r *ResumeRepository) ClearPrimaryPublicByOwner(ctx context.Context, ownerID shared.ID, excludeID shared.ID) error {
	if err := r.db.WithContext(ctx).
		Model(&model.Resume{}).
		Where("owner_id = ? AND id <> ? AND is_primary_public = ? AND deleted_at IS NULL", ownerID.UUID(), excludeID.UUID(), true).
		Updates(map[string]any{
			"is_primary_public": false,
			"updated_at":        time.Now().UTC(),
		}).Error; err != nil {
		return shared.Internal("重置旧公开主简历失败", err)
	}
	return nil
}

func (r *ResumeRepository) SoftDelete(ctx context.Context, id shared.ID, expectedVersion int64) error {
	now := time.Now().UTC()
	res := r.db.WithContext(ctx).
		Model(&model.Resume{}).
		Where("id = ? AND version = ? AND deleted_at IS NULL", id.UUID(), expectedVersion).
		Updates(map[string]any{
			"is_primary_public": false,
			"deleted_at":        now,
			"updated_at":        now,
		})
	if res.Error != nil {
		return shared.Internal("删除简历失败", res.Error)
	}
	if res.RowsAffected != 1 {
		return domainresume.ErrVersionConflict
	}
	return nil
}

// --- RevisionRepository 实现 ---

func (r *ResumeRepository) CreateRevision(ctx context.Context, rev *domainresume.Revision) error {
	return r.createRevision(ctx, rev)
}

func (r *ResumeRepository) createRevision(ctx context.Context, rev *domainresume.Revision) error {
	themeJSON, err := json.Marshal(rev.ThemeConfig())
	if err != nil {
		return shared.Internal("序列化快照主题失败", err)
	}
	docJSON, err := json.Marshal(rev.DocSnapshot())
	if err != nil {
		return shared.Internal("序列化快照文档失败", err)
	}
	row := model.ResumeRevision{
		ID:          rev.ID().UUID(),
		ResumeID:    rev.ResumeID().UUID(),
		RevisionNo:  rev.RevisionNo(),
		Note:        rev.Note(),
		TemplateID:  rev.TemplateID(),
		ThemeConfig: datatypes.JSON(themeJSON),
		DocSnapshot: datatypes.JSON(docJSON),
		ContentHash: rev.ContentHash(),
		CreatedAt:   rev.CreatedAt(),
	}
	if err := r.db.WithContext(ctx).Create(&row).Error; err != nil {
		return shared.Internal("写入简历历史快照失败", err)
	}
	return nil
}

// CreateRevisionAdapter 通过独立适配器暴露 RevisionRepository，避免与 Repository.Create 同名冲突。
type ResumeRevisionRepository struct {
	repo *ResumeRepository
}

func NewResumeRevisionRepository(db *gorm.DB) *ResumeRevisionRepository {
	return &ResumeRevisionRepository{repo: NewResumeRepository(db)}
}

func (rr *ResumeRevisionRepository) Create(ctx context.Context, rev *domainresume.Revision) error {
	return rr.repo.createRevision(ctx, rev)
}

func (rr *ResumeRevisionRepository) NextRevisionNo(ctx context.Context, resumeID shared.ID) (int, error) {
	var maxNo int
	if err := rr.repo.db.WithContext(ctx).
		Model(&model.ResumeRevision{}).
		Select("COALESCE(MAX(revision_no), 0)").
		Where("resume_id = ?", resumeID.UUID()).
		Scan(&maxNo).Error; err != nil {
		return 0, shared.Internal("查询历史快照版本号失败", err)
	}
	return maxNo + 1, nil
}

func (rr *ResumeRevisionRepository) ListByResume(ctx context.Context, resumeID shared.ID, limit int) ([]*domainresume.Revision, error) {
	if limit <= 0 {
		limit = domainresume.MaxRevisionsPerResume
	}
	var rows []model.ResumeRevision
	if err := rr.repo.db.WithContext(ctx).
		Where("resume_id = ?", resumeID.UUID()).
		Order("revision_no DESC").
		Limit(limit).
		Find(&rows).Error; err != nil {
		return nil, shared.Internal("查询历史快照列表失败", err)
	}
	out := make([]*domainresume.Revision, 0, len(rows))
	for _, row := range rows {
		rev, err := resumeRevisionFromPO(row)
		if err != nil {
			return nil, err
		}
		out = append(out, rev)
	}
	return out, nil
}

func (rr *ResumeRevisionRepository) FindByID(ctx context.Context, resumeID, revisionID shared.ID) (*domainresume.Revision, error) {
	var row model.ResumeRevision
	if err := rr.repo.db.WithContext(ctx).
		Where("id = ? AND resume_id = ?", revisionID.UUID(), resumeID.UUID()).
		First(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domainresume.ErrRevisionNotFound
		}
		return nil, shared.Internal("查询历史快照失败", err)
	}
	return resumeRevisionFromPO(row)
}

func (rr *ResumeRevisionRepository) PruneOld(ctx context.Context, resumeID shared.ID, keep int) error {
	if keep <= 0 {
		return nil
	}
	var keepIDs []string
	if err := rr.repo.db.WithContext(ctx).
		Model(&model.ResumeRevision{}).
		Select("id").
		Where("resume_id = ?", resumeID.UUID()).
		Order("revision_no DESC").
		Limit(keep).
		Pluck("id", &keepIDs).Error; err != nil {
		return shared.Internal("查询待保留历史快照失败", err)
	}
	if len(keepIDs) == 0 {
		return nil
	}
	if err := rr.repo.db.WithContext(ctx).
		Where("resume_id = ? AND id NOT IN ?", resumeID.UUID(), keepIDs).
		Delete(&model.ResumeRevision{}).Error; err != nil {
		return shared.Internal("清理旧历史快照失败", err)
	}
	return nil
}

func resumeToPO(r *domainresume.Resume) (model.Resume, error) {
	themeJSON, err := json.Marshal(r.ThemeConfig())
	if err != nil {
		return model.Resume{}, shared.Internal("序列化简历主题失败", err)
	}
	draftJSON, err := json.Marshal(r.DraftDoc())
	if err != nil {
		return model.Resume{}, shared.Internal("序列化简历工作稿失败", err)
	}
	maskJSON, err := json.Marshal(r.PublicPrivacyMask())
	if err != nil {
		return model.Resume{}, shared.Internal("序列化简历脱敏规则失败", err)
	}
	var pubJSON datatypes.JSON
	if r.PublishedDoc() != nil {
		b, mErr := json.Marshal(r.PublishedDoc())
		if mErr != nil {
			return model.Resume{}, shared.Internal("序列化简历发布版失败", mErr)
		}
		pubJSON = datatypes.JSON(b)
	}
	return model.Resume{
		ID:                r.GetID().UUID(),
		OwnerID:           r.OwnerID().UUID(),
		Title:             r.Title(),
		Locale:            r.Locale(),
		TemplateID:        r.TemplateID(),
		ThemeConfig:       datatypes.JSON(themeJSON),
		SchemaVersion:     r.DraftDoc().SchemaVersion,
		DraftDoc:          datatypes.JSON(draftJSON),
		PublishedDoc:      pubJSON,
		PublishedHash:     r.PublishedHash(),
		IsPrimaryPublic:   r.IsPrimaryPublic(),
		PublicPrivacyMask: datatypes.JSON(maskJSON),
		PublicAllowPDF:    r.PublicAllowPDF(),
		Version:           r.Version(),
		PublishedAt:       r.PublishedAt(),
		CreatedAt:         r.CreatedAt(),
		UpdatedAt:         r.UpdatedAt(),
	}, nil
}

func resumeFromPO(row model.Resume) (*domainresume.Resume, error) {
	theme := domainresume.DefaultThemeConfig()
	if len(row.ThemeConfig) > 0 {
		if err := json.Unmarshal(row.ThemeConfig, &theme); err != nil {
			return nil, shared.Internal("反序列化简历主题失败", err)
		}
	}
	var draft domainresume.Document
	if len(row.DraftDoc) > 0 {
		if err := json.Unmarshal(row.DraftDoc, &draft); err != nil {
			return nil, shared.Internal("反序列化简历工作稿失败", err)
		}
	}
	var pub *domainresume.Document
	if len(row.PublishedDoc) > 0 && string(row.PublishedDoc) != "null" {
		var p domainresume.Document
		if err := json.Unmarshal(row.PublishedDoc, &p); err != nil {
			return nil, shared.Internal("反序列化简历发布版失败", err)
		}
		pub = &p
	}
	mask := domainresume.DefaultPublicPrivacyMask()
	if len(row.PublicPrivacyMask) > 0 {
		if err := json.Unmarshal(row.PublicPrivacyMask, &mask); err != nil {
			return nil, shared.Internal("反序列化简历脱敏规则失败", err)
		}
	}
	return domainresume.Reconstruct(domainresume.ReconstructParams{
		ID:                shared.IDFromUUID(row.ID),
		OwnerID:           shared.IDFromUUID(row.OwnerID),
		Title:             row.Title,
		Locale:            row.Locale,
		TemplateID:        row.TemplateID,
		ThemeConfig:       theme,
		DraftDoc:          draft,
		PublishedDoc:      pub,
		PublishedHash:     row.PublishedHash,
		IsPrimaryPublic:   row.IsPrimaryPublic,
		PublicPrivacyMask: mask,
		PublicAllowPDF:    row.PublicAllowPDF,
		Version:           row.Version,
		PublishedAt:       row.PublishedAt,
		CreatedAt:         row.CreatedAt,
		UpdatedAt:         row.UpdatedAt,
	}), nil
}

func resumeRevisionFromPO(row model.ResumeRevision) (*domainresume.Revision, error) {
	theme := domainresume.DefaultThemeConfig()
	if len(row.ThemeConfig) > 0 {
		if err := json.Unmarshal(row.ThemeConfig, &theme); err != nil {
			return nil, shared.Internal("反序列化快照主题失败", err)
		}
	}
	var doc domainresume.Document
	if len(row.DocSnapshot) > 0 {
		if err := json.Unmarshal(row.DocSnapshot, &doc); err != nil {
			return nil, shared.Internal("反序列化快照文档失败", err)
		}
	}
	return domainresume.ReconstructRevision(
		shared.IDFromUUID(row.ID),
		shared.IDFromUUID(row.ResumeID),
		row.RevisionNo,
		row.Note,
		row.TemplateID,
		theme,
		doc,
		row.ContentHash,
		row.CreatedAt,
	), nil
}
