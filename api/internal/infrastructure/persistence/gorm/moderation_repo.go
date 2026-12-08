package gorm

import (
	"context"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"

	domain "violet-api/internal/domain/moderation"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// ModerationRepository 内容风控策略、词库与黑名单的 GORM 仓储实现。
type ModerationRepository struct {
	db *gorm.DB
}

func NewModerationRepository(db *gorm.DB) *ModerationRepository {
	return &ModerationRepository{db: db}
}

func (r *ModerationRepository) ListScenePolicies(ctx context.Context) ([]domain.ScenePolicy, error) {
	var pos []model.ModerationScenePolicy
	if err := r.db.WithContext(ctx).Order("scene ASC").Find(&pos).Error; err != nil {
		return nil, domainshared.Internal("查询风控场景策略失败", err)
	}
	out := make([]domain.ScenePolicy, 0, len(pos))
	for _, po := range pos {
		out = append(out, scenePolicyToDomain(po))
	}
	return out, nil
}

func (r *ModerationRepository) UpsertScenePolicy(ctx context.Context, p domain.ScenePolicy) (domain.ScenePolicy, error) {
	now := time.Now()
	po := model.ModerationScenePolicy{
		Scene:                  string(p.Scene),
		Enabled:                p.Enabled,
		ExemptAdmin:            p.ExemptAdmin,
		ProhibitedAction:       string(p.ProhibitedAction),
		SensitiveAction:        string(p.SensitiveAction),
		MildAction:             string(p.MildAction),
		AdAction:               string(p.AdAction),
		BlacklistAction:        string(p.BlacklistAction),
		MaxLinks:               p.MaxLinks,
		TrustApprovedThreshold: p.TrustApprovedThreshold,
		LLMEnabled:             p.LLMEnabled,
		LLMFallbackAction:      string(p.LLMFallbackAction),
		UpdatedAt:              now,
	}
	if err := r.db.WithContext(ctx).Save(&po).Error; err != nil {
		return domain.ScenePolicy{}, domainshared.Internal("保存风控场景策略失败", err)
	}
	return scenePolicyToDomain(po), nil
}

func (r *ModerationRepository) ListTerms(ctx context.Context, filter domain.TermFilter) ([]domain.Term, error) {
	q := r.db.WithContext(ctx).Model(&model.ModerationTerm{})
	if filter.Kind != "" {
		q = q.Where("kind = ?", string(filter.Kind))
	}
	if filter.Category != "" {
		q = q.Where("category = ?", string(filter.Category))
	}
	if filter.Source != "" {
		q = q.Where("source = ?", string(filter.Source))
	}
	if kw := strings.TrimSpace(filter.Query); kw != "" {
		like := "%" + likeEscaper.Replace(kw) + "%"
		q = q.Where("(LOWER(pattern) LIKE LOWER(?) ESCAPE '\\' OR LOWER(note) LIKE LOWER(?) ESCAPE '\\')", like, like)
	}
	var pos []model.ModerationTerm
	if err := q.Order("source ASC, updated_at DESC, id DESC").Find(&pos).Error; err != nil {
		return nil, domainshared.Internal("查询风控词库失败", err)
	}
	out := make([]domain.Term, 0, len(pos))
	for _, po := range pos {
		out = append(out, termToDomain(po))
	}
	return out, nil
}

func (r *ModerationRepository) FindTermByID(ctx context.Context, id domainshared.ID) (domain.Term, error) {
	var po model.ModerationTerm
	if err := r.db.WithContext(ctx).First(&po, "id = ?", id.UUID()).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return domain.Term{}, domain.ErrTermNotFound
		}
		return domain.Term{}, domainshared.Internal("查询风控规则失败", err)
	}
	return termToDomain(po), nil
}

func (r *ModerationRepository) SaveTerm(ctx context.Context, t domain.Term) (domain.Term, error) {
	// 查重（同 kind + lower(pattern) 唯一，但排除自身 ID）
	var existing model.ModerationTerm
	err := r.db.WithContext(ctx).
		Where("kind = ? AND LOWER(pattern) = LOWER(?) AND id != ?", string(t.Kind), t.Pattern, t.ID.UUID()).
		First(&existing).Error
	if err == nil {
		return domain.Term{}, domainshared.Conflict("相同类型的规则已存在")
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return domain.Term{}, domainshared.Internal("校验风控规则唯一性失败", err)
	}

	now := time.Now()
	if t.CreatedAt.IsZero() {
		t.CreatedAt = now
	}
	t.UpdatedAt = now
	po := termToPO(t)
	if err := r.db.WithContext(ctx).Save(&po).Error; err != nil {
		return domain.Term{}, domainshared.Internal("保存风控规则失败", err)
	}
	return termToDomain(po), nil
}

func (r *ModerationRepository) UpsertTerms(ctx context.Context, terms []domain.Term) (int, int, error) {
	if len(terms) == 0 {
		return 0, 0, nil
	}
	var created, updated int
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		now := time.Now()
		for _, t := range terms {
			var existing model.ModerationTerm
			findErr := tx.Where("kind = ? AND LOWER(pattern) = LOWER(?)", string(t.Kind), t.Pattern).First(&existing).Error
			if errors.Is(findErr, gorm.ErrRecordNotFound) {
				if t.ID.IsZero() {
					t.ID = domainshared.NewID()
				}
				if t.Source == "" {
					t.Source = domain.SourceCustom
				}
				t.CreatedAt = now
				t.UpdatedAt = now
				po := termToPO(t)
				if err := tx.Create(&po).Error; err != nil {
					return domainshared.Internal("批量导入风控规则失败", err)
				}
				created++
				continue
			}
			if findErr != nil {
				return domainshared.Internal("查询既有风控规则失败", findErr)
			}
			existing.Category = string(t.Category)
			existing.Severity = string(t.Severity)
			existing.Enabled = t.Enabled
			if t.Note != "" || t.Source != "" {
				existing.Note = t.Note
			}
			if t.Source != "" {
				existing.Source = string(t.Source)
			}
			existing.UpdatedAt = now
			if err := tx.Save(&existing).Error; err != nil {
				return domainshared.Internal("更新既有风控规则失败", err)
			}
			updated++
		}
		return nil
	})
	if err != nil {
		return 0, 0, err
	}
	return created, updated, nil
}

func (r *ModerationRepository) DeleteTerm(ctx context.Context, id domainshared.ID) error {
	res := r.db.WithContext(ctx).Where("id = ?", id.UUID()).Delete(&model.ModerationTerm{})
	if res.Error != nil {
		return domainshared.Internal("删除风控规则失败", res.Error)
	}
	if res.RowsAffected == 0 {
		return domain.ErrTermNotFound
	}
	return nil
}

func (r *ModerationRepository) ListBlacklist(ctx context.Context, filter domain.BlacklistFilter) ([]domain.BlacklistEntry, error) {
	q := r.db.WithContext(ctx).Model(&model.ModerationBlacklist{})
	if filter.Kind != "" {
		q = q.Where("kind = ?", string(filter.Kind))
	}
	if kw := strings.TrimSpace(filter.Query); kw != "" {
		like := "%" + likeEscaper.Replace(kw) + "%"
		q = q.Where("(LOWER(value) LIKE LOWER(?) ESCAPE '\\' OR LOWER(reason) LIKE LOWER(?) ESCAPE '\\')", like, like)
	}
	var pos []model.ModerationBlacklist
	if err := q.Order("updated_at DESC, id DESC").Find(&pos).Error; err != nil {
		return nil, domainshared.Internal("查询风控黑名单失败", err)
	}
	out := make([]domain.BlacklistEntry, 0, len(pos))
	for _, po := range pos {
		out = append(out, blacklistToDomain(po))
	}
	return out, nil
}

func (r *ModerationRepository) FindBlacklistByID(ctx context.Context, id domainshared.ID) (domain.BlacklistEntry, error) {
	var po model.ModerationBlacklist
	if err := r.db.WithContext(ctx).First(&po, "id = ?", id.UUID()).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return domain.BlacklistEntry{}, domain.ErrBlacklistNotFound
		}
		return domain.BlacklistEntry{}, domainshared.Internal("查询黑名单记录失败", err)
	}
	return blacklistToDomain(po), nil
}

func (r *ModerationRepository) blacklistByValue(ctx context.Context, b domain.BlacklistEntry) *gorm.DB {
	q := r.db.WithContext(ctx).Where("kind = ?", string(b.Kind))
	if b.Kind == domain.BlacklistLinkDomain {
		// 新值已规范化；兼容旧版保存的末尾根点，不为同一域名再建一条记录。
		return q.Where("LOWER(value) IN (LOWER(?), LOWER(?))", b.Value, b.Value+".").Order("length(value)")
	}
	return q.Where("LOWER(value) = LOWER(?)", b.Value)
}

func (r *ModerationRepository) SaveBlacklist(ctx context.Context, b domain.BlacklistEntry) (domain.BlacklistEntry, error) {
	var existing model.ModerationBlacklist
	err := r.blacklistByValue(ctx, b).
		Where("id != ?", b.ID.UUID()).
		First(&existing).Error
	if err == nil {
		return domain.BlacklistEntry{}, domainshared.Conflict("该黑名单条目已存在")
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return domain.BlacklistEntry{}, domainshared.Internal("校验黑名单唯一性失败", err)
	}
	now := time.Now()
	if b.CreatedAt.IsZero() {
		b.CreatedAt = now
	}
	b.UpdatedAt = now
	po := blacklistToPO(b)
	if err := r.db.WithContext(ctx).Save(&po).Error; err != nil {
		return domain.BlacklistEntry{}, domainshared.Internal("保存黑名单记录失败", err)
	}
	return blacklistToDomain(po), nil
}

func (r *ModerationRepository) UpsertBlacklist(ctx context.Context, b domain.BlacklistEntry) (domain.BlacklistEntry, error) {
	now := time.Now()
	var existing model.ModerationBlacklist
	err := r.blacklistByValue(ctx, b).First(&existing).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		if b.ID.IsZero() {
			b.ID = domainshared.NewID()
		}
		b.CreatedAt = now
		b.UpdatedAt = now
		po := blacklistToPO(b)
		if err := r.db.WithContext(ctx).Create(&po).Error; err != nil {
			return domain.BlacklistEntry{}, domainshared.Internal("写入黑名单记录失败", err)
		}
		return blacklistToDomain(po), nil
	}
	if err != nil {
		return domain.BlacklistEntry{}, domainshared.Internal("查询黑名单记录失败", err)
	}
	existing.Enabled = true
	if b.Kind == domain.BlacklistLinkDomain {
		existing.Value = strings.TrimSuffix(existing.Value, ".")
	}
	if b.Reason != "" {
		existing.Reason = b.Reason
	}
	existing.UpdatedAt = now
	if err := r.db.WithContext(ctx).Save(&existing).Error; err != nil {
		return domain.BlacklistEntry{}, domainshared.Internal("更新黑名单记录失败", err)
	}
	return blacklistToDomain(existing), nil
}

func (r *ModerationRepository) DeleteBlacklist(ctx context.Context, id domainshared.ID) error {
	res := r.db.WithContext(ctx).Where("id = ?", id.UUID()).Delete(&model.ModerationBlacklist{})
	if res.Error != nil {
		return domainshared.Internal("删除黑名单记录失败", res.Error)
	}
	if res.RowsAffected == 0 {
		return domain.ErrBlacklistNotFound
	}
	return nil
}

func scenePolicyToDomain(po model.ModerationScenePolicy) domain.ScenePolicy {
	return domain.ScenePolicy{
		Scene:                  domain.Scene(po.Scene),
		Enabled:                po.Enabled,
		ExemptAdmin:            po.ExemptAdmin,
		ProhibitedAction:       domain.Action(po.ProhibitedAction),
		SensitiveAction:        domain.Action(po.SensitiveAction),
		MildAction:             domain.Action(po.MildAction),
		AdAction:               domain.Action(po.AdAction),
		BlacklistAction:        domain.Action(po.BlacklistAction),
		MaxLinks:               po.MaxLinks,
		TrustApprovedThreshold: po.TrustApprovedThreshold,
		LLMEnabled:             po.LLMEnabled,
		LLMFallbackAction:      domain.Action(po.LLMFallbackAction),
		UpdatedAt:              po.UpdatedAt,
	}
}

func termToPO(t domain.Term) model.ModerationTerm {
	return model.ModerationTerm{
		ID:        t.ID.UUID(),
		Kind:      string(t.Kind),
		Pattern:   t.Pattern,
		Category:  string(t.Category),
		Severity:  string(t.Severity),
		Enabled:   t.Enabled,
		Source:    string(t.Source),
		Note:      t.Note,
		CreatedAt: t.CreatedAt,
		UpdatedAt: t.UpdatedAt,
	}
}

func termToDomain(po model.ModerationTerm) domain.Term {
	return domain.Term{
		ID:        domainshared.IDFromUUID(po.ID),
		Kind:      domain.TermKind(po.Kind),
		Pattern:   po.Pattern,
		Category:  domain.TermCategory(po.Category),
		Severity:  domain.TermSeverity(po.Severity),
		Enabled:   po.Enabled,
		Source:    domain.TermSource(po.Source),
		Note:      po.Note,
		CreatedAt: po.CreatedAt,
		UpdatedAt: po.UpdatedAt,
	}
}

func blacklistToPO(b domain.BlacklistEntry) model.ModerationBlacklist {
	return model.ModerationBlacklist{
		ID:        b.ID.UUID(),
		Kind:      string(b.Kind),
		Value:     b.Value,
		Reason:    b.Reason,
		Enabled:   b.Enabled,
		CreatedAt: b.CreatedAt,
		UpdatedAt: b.UpdatedAt,
	}
}

func blacklistToDomain(po model.ModerationBlacklist) domain.BlacklistEntry {
	return domain.BlacklistEntry{
		ID:        domainshared.IDFromUUID(po.ID),
		Kind:      domain.BlacklistKind(po.Kind),
		Value:     po.Value,
		Reason:    po.Reason,
		Enabled:   po.Enabled,
		CreatedAt: po.CreatedAt,
		UpdatedAt: po.UpdatedAt,
	}
}

var _ domain.Repository = (*ModerationRepository)(nil)
