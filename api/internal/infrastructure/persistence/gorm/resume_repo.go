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

	domainresume "violet-api/internal/domain/resume"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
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

func (u *ResumeUnitOfWork) WithinTransaction(ctx context.Context, fn func(ctx context.Context, repo domainresume.Repository, revRepo domainresume.RevisionRepository, shareRepo domainresume.ShareLinkRepository) error) error {
	return u.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return fn(ctx, NewResumeRepository(tx), NewResumeRevisionRepository(tx), NewResumeShareLinkRepository(tx))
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

type resumeReadRow struct {
	model.Resume
	PublishedTitle       string
	PublishedLocale      string
	PublishedTemplateID  string
	PublishedThemeConfig datatypes.JSON
}

// 主表保留发布标记；正文、展示配置、摘要和发布时间均来自同一条不可变快照。
func (r *ResumeRepository) withPublication(ctx context.Context) *gorm.DB {
	return r.db.WithContext(ctx).Model(&model.Resume{}).
		Joins(`LEFT JOIN resume_revisions pub ON pub.id = (
			SELECT id FROM resume_revisions WHERE resume_id = resumes.id AND resumes.published_doc IS NOT NULL
			ORDER BY revision_no DESC LIMIT 1
		)`).
		Select(`resumes.id, resumes.owner_id, resumes.title, resumes.locale, resumes.template_id, resumes.theme_config,
			resumes.draft_doc, resumes.is_primary_public, resumes.public_privacy_mask, resumes.public_allow_pdf,
			resumes.version, resumes.created_at, resumes.updated_at,
			pub.title AS published_title, pub.locale AS published_locale, pub.template_id AS published_template_id,
			pub.theme_config AS published_theme_config, pub.doc_snapshot AS published_doc,
			pub.content_hash AS published_hash, pub.created_at AS published_at`)
}

func (r *ResumeRepository) FindByID(ctx context.Context, id shared.ID) (*domainresume.Resume, error) {
	var row resumeReadRow
	if err := r.withPublication(ctx).Where("resumes.id = ? AND resumes.deleted_at IS NULL", id.UUID()).Take(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domainresume.ErrNotFound
		}
		return nil, shared.Internal("查询简历失败", err)
	}
	return resumeFromPO(row)
}

func (r *ResumeRepository) ListByOwner(ctx context.Context, ownerID shared.ID) ([]*domainresume.Resume, error) {
	var rows []resumeReadRow
	if err := r.withPublication(ctx).
		Where("owner_id = ? AND deleted_at IS NULL", ownerID.UUID()).
		Order("resumes.is_primary_public DESC, resumes.updated_at DESC, resumes.id DESC").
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
	var row resumeReadRow
	if err := r.withPublication(ctx).
		Where("resumes.owner_id = ? AND resumes.is_primary_public AND pub.id IS NOT NULL AND resumes.deleted_at IS NULL", ownerID.UUID()).
		Take(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, domainresume.ErrPublicNotFound
		}
		return nil, shared.Internal("查询公开主简历失败", err)
	}
	return resumeFromPO(row)
}

func (r *ResumeRepository) FindPublicPage(ctx context.Context, search string, q shared.PageQuery) (shared.PageResult[*domainresume.Resume], error) {
	q = q.Normalize()
	query := r.withPublication(ctx).
		Where("resumes.is_primary_public AND pub.id IS NOT NULL AND resumes.deleted_at IS NULL")
	if trimmed := strings.TrimSpace(search); trimmed != "" {
		like := "%" + strings.ToLower(trimmed) + "%"
		query = query.Where(
			"LOWER(pub.title) LIKE ? OR EXISTS (SELECT 1 FROM users u WHERE u.id = resumes.owner_id AND (LOWER(u.username) LIKE ? OR LOWER(u.display_name) LIKE ?))",
			like, like, like,
		)
	}

	var rows []resumeReadRow
	total, err := countAndFind(query.Order("pub.created_at DESC, resumes.id DESC"), q, &rows, "公开简历")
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

func (r *ResumeRepository) SaveDraftWithVersion(ctx context.Context, entity *domainresume.Resume, expectedVersion int64) error {
	doc := entity.DraftDoc()
	return r.updateVersion(ctx, entity.GetID(), expectedVersion, map[string]any{
		"title":          entity.Title(),
		"locale":         entity.Locale(),
		"template_id":    entity.TemplateID(),
		"theme_config":   datatypes.NewJSONType(entity.ThemeConfig()),
		"schema_version": doc.SchemaVersion,
		"draft_doc":      datatypes.NewJSONType(doc),
		"version":        entity.Version(),
		"updated_at":     entity.UpdatedAt(),
	})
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
	return r.updateVersion(ctx, entity.GetID(), expectedVersion, updates)
}

func (r *ResumeRepository) updateVersion(ctx context.Context, id shared.ID, expectedVersion int64, updates map[string]any) error {
	res := r.db.WithContext(ctx).
		Model(&model.Resume{}).
		Where("id = ? AND version = ? AND deleted_at IS NULL", id.UUID(), expectedVersion).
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
	snapshot := rev.Snapshot()
	themeJSON, err := json.Marshal(snapshot.ThemeConfig)
	if err != nil {
		return shared.Internal("序列化快照主题失败", err)
	}
	docJSON, err := json.Marshal(snapshot.Document)
	if err != nil {
		return shared.Internal("序列化快照文档失败", err)
	}
	row := model.ResumeRevision{
		ID:          rev.ID().UUID(),
		ResumeID:    rev.ResumeID().UUID(),
		RevisionNo:  rev.RevisionNo(),
		Note:        rev.Note(),
		Title:       snapshot.Title,
		Locale:      snapshot.Locale,
		TemplateID:  snapshot.TemplateID,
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

func resumeFromPO(row resumeReadRow) (*domainresume.Resume, error) {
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
	var pub *domainresume.Snapshot
	if row.PublishedAt != nil {
		snapshot, err := snapshotFromPO(row.PublishedTitle, row.PublishedLocale, row.PublishedTemplateID, row.PublishedThemeConfig, row.PublishedDoc)
		if err != nil {
			return nil, err
		}
		pub = &snapshot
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
		Published:         pub,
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

func snapshotFromPO(title, locale, templateID string, themeJSON, docJSON datatypes.JSON) (domainresume.Snapshot, error) {
	snapshot := domainresume.Snapshot{Presentation: domainresume.Presentation{
		Title: title, Locale: locale, TemplateID: templateID, ThemeConfig: domainresume.DefaultThemeConfig(),
	}}
	if err := json.Unmarshal(themeJSON, &snapshot.ThemeConfig); err != nil {
		return domainresume.Snapshot{}, shared.Internal("反序列化快照主题失败", err)
	}
	if err := json.Unmarshal(docJSON, &snapshot.Document); err != nil {
		return domainresume.Snapshot{}, shared.Internal("反序列化快照文档失败", err)
	}
	return snapshot, nil
}

func resumeRevisionFromPO(row model.ResumeRevision) (*domainresume.Revision, error) {
	snapshot, err := snapshotFromPO(row.Title, row.Locale, row.TemplateID, row.ThemeConfig, row.DocSnapshot)
	if err != nil {
		return nil, err
	}
	return domainresume.ReconstructRevision(
		shared.IDFromUUID(row.ID),
		shared.IDFromUUID(row.ResumeID),
		row.RevisionNo,
		row.Note,
		snapshot,
		row.ContentHash,
		row.CreatedAt,
	), nil
}
