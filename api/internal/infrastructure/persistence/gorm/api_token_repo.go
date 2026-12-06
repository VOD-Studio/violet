package gorm

import (
	"context"
	"errors"
	"time"

	"github.com/rs/zerolog/log"
	"gorm.io/datatypes"
	"gorm.io/gorm"

	domainapitoken "violet-api/internal/domain/api_token"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/crypto"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// APITokenRepository GORM 实现的 PAT 仓储。
//
// 同时实现 domain/apitoken.TokenRepository 与 TokenLookup（FindByHash + TouchLastUsed），
// 供 PAT 鉴权中间件依赖。
type APITokenRepository struct {
	db *gorm.DB
	// box 加解密 PAT 明文凭据；nil 表示未配 API_TOKEN_KEY，凭据仅创建时返回一次。
	box *crypto.TokenBox
}

// NewAPITokenRepository 创建 PAT 仓储。box 可为 nil（降级为仅存哈希、不可回看）。
func NewAPITokenRepository(db *gorm.DB, box *crypto.TokenBox) *APITokenRepository {
	return &APITokenRepository{db: db, box: box}
}

// Save 创建 PAT。若未配置 box 或无明文，写入后清除实体内存明文以如实反映不可回看状态。
func (r *APITokenRepository) Save(ctx context.Context, p *domainapitoken.PAT) error {
	po, sealed, err := r.tokenToPO(p)
	if err != nil {
		return err
	}
	if err := r.db.WithContext(ctx).Create(po).Error; err != nil {
		return err
	}
	if !sealed {
		p.ClearToken()
	}
	return nil
}

func (r *APITokenRepository) FindByID(ctx context.Context, id, userID string) (*domainapitoken.PAT, error) {
	var po model.APIToken
	err := r.db.WithContext(ctx).Where("id = ? AND user_id = ?", id, userID).First(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainapitoken.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return tokenToDomain(po, r.plainToken(po))
}

func (r *APITokenRepository) Update(ctx context.Context, p *domainapitoken.PAT) error {
	var expiresAt *time.Time
	if !p.ExpiresAt().IsZero() {
		expires := p.ExpiresAt()
		expiresAt = &expires
	}
	result := r.db.WithContext(ctx).Model(&model.APIToken{}).
		Where("id = ? AND user_id = ?", p.ID(), p.UserID()).
		Updates(map[string]any{
			"name":        p.Name(),
			"scopes":      datatypes.JSONSlice[string](p.Scopes()),
			"expires_at":  expiresAt,
			"interactive": p.Interactive(),
		})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return domainapitoken.ErrNotFound
	}
	return nil
}

// FindByHash 按 token 哈希查找。找不到返回 ErrNotFound。
func (r *APITokenRepository) FindByHash(ctx context.Context, hash string) (*domainapitoken.PAT, error) {
	var po model.APIToken
	err := r.db.WithContext(ctx).
		Where("token_hash = ?", hash).
		First(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainapitoken.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	// 鉴权热路径只比对 token_hash，跳过密文解密，密钥变更也不影响既有令牌鉴权。
	return tokenToDomain(po, "")
}

// FindByUser 列出某用户全部 PAT（按创建时间倒序）。
func (r *APITokenRepository) FindByUser(ctx context.Context, userID string) ([]*domainapitoken.PAT, error) {
	var pos []model.APIToken
	err := r.db.WithContext(ctx).
		Where("user_id = ?", userID).
		Order("created_at DESC").
		Find(&pos).Error
	if err != nil {
		return nil, err
	}
	out := make([]*domainapitoken.PAT, 0, len(pos))
	for _, po := range pos {
		p, err := tokenToDomain(po, r.plainToken(po))
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, nil
}

// FindPageByUser 分页列出某用户 PAT（按创建时间倒序，id 作 tiebreaker）。
func (r *APITokenRepository) FindPageByUser(ctx context.Context, userID string, q domainshared.PageQuery) (domainshared.PageResult[*domainapitoken.PAT], error) {
	q = q.Normalize()
	query := r.db.WithContext(ctx).Model(&model.APIToken{}).
		Where("user_id = ?", userID).
		Order("created_at DESC, id ASC")
	var pos []model.APIToken
	total, err := countAndFind(query, q, &pos, "访问令牌")
	if err != nil {
		return domainshared.PageResult[*domainapitoken.PAT]{}, err
	}
	out := make([]*domainapitoken.PAT, 0, len(pos))
	for _, po := range pos {
		p, err := tokenToDomain(po, r.plainToken(po))
		if err != nil {
			return domainshared.PageResult[*domainapitoken.PAT]{}, err
		}
		out = append(out, p)
	}
	return domainshared.NewPageResult(q, out, total), nil
}

// Delete 删除（吊销）PAT。按 id + userID 双重定位，防越权删除他人 token。
func (r *APITokenRepository) Delete(ctx context.Context, id, userID string) error {
	return r.db.WithContext(ctx).
		Where("id = ? AND user_id = ?", id, userID).
		Delete(&model.APIToken{}).Error
}

// DeleteByUser 吊销某用户全部 PAT（账号注销时批量失效）。
func (r *APITokenRepository) DeleteByUser(ctx context.Context, userID string) error {
	if err := r.db.WithContext(ctx).
		Where("user_id = ?", userID).
		Delete(&model.APIToken{}).Error; err != nil {
		return domainshared.Internal("批量吊销用户访问令牌失败", err)
	}
	return nil
}

// TouchLastUsed 刷新 last_used_at。用于 PAT 鉴权中间件。
func (r *APITokenRepository) TouchLastUsed(ctx context.Context, id string, now time.Time) error {
	return r.db.WithContext(ctx).
		Model(&model.APIToken{}).
		Where("id = ?", id).
		Update("last_used_at", now).Error
}

// tokenToPO 领域实体 → 持久化模型，同时返回本次是否写入了可逆密文。
func (r *APITokenRepository) tokenToPO(p *domainapitoken.PAT) (*model.APIToken, bool, error) {
	po := &model.APIToken{
		ID:        p.ID(),
		UserID:    p.UserID(),
		Name:      p.Name(),
		TokenHash: p.TokenHash(),
		Scopes:    datatypes.JSONSlice[string](p.Scopes()),
		CreatedAt: p.CreatedAt(),
	}
	if !p.ExpiresAt().IsZero() {
		exp := p.ExpiresAt()
		po.ExpiresAt = &exp
	}
	if !p.LastUsedAt().IsZero() {
		lu := p.LastUsedAt()
		po.LastUsedAt = &lu
	}
	interactive := p.Interactive()
	po.Interactive = &interactive
	if p.Token() == "" || r.box == nil {
		return po, false, nil
	}
	sealed, err := r.box.Seal(p.Token())
	if err != nil {
		return nil, false, domainshared.Internal("加密访问令牌失败", err)
	}
	po.TokenEncrypted = &sealed
	return po, true, nil
}

// plainToken 从密文列取回明文。任何取不回的情况都归一为空串 + warn 日志，
// 不影响列表展示与基于 token_hash 的鉴权。
func (r *APITokenRepository) plainToken(po model.APIToken) string {
	if po.TokenEncrypted == nil || *po.TokenEncrypted == "" {
		return ""
	}
	if r.box == nil {
		log.Warn().Str("token_id", po.ID).
			Msg("已存有 PAT 密文，但 API_TOKEN_KEY 未配置，无法解密查看")
		return ""
	}
	plain, err := r.box.Open(*po.TokenEncrypted)
	if err != nil {
		log.Warn().Err(err).Str("token_id", po.ID).
			Msg("PAT 密文解密失败（API_TOKEN_KEY 已更换？），需重新创建令牌")
		return ""
	}
	// 密文与哈希必须描述同一个令牌，避免对外展示无法通过鉴权的错误凭据。
	if domainapitoken.HashToken(plain) != po.TokenHash {
		log.Warn().Str("token_id", po.ID).
			Msg("PAT 明文与 token_hash 不匹配，不对外展示")
		return ""
	}
	return plain
}

// tokenToDomain 持久化模型 → 领域实体。
func tokenToDomain(po model.APIToken, plain string) (*domainapitoken.PAT, error) {
	var expires, lastUsed time.Time
	if po.ExpiresAt != nil {
		expires = *po.ExpiresAt
	}
	if po.LastUsedAt != nil {
		lastUsed = *po.LastUsedAt
	}
	scopes := []string(po.Scopes)
	interactive := true
	if po.Interactive != nil {
		interactive = *po.Interactive
	}
	return domainapitoken.Reconstruct(
		po.ID, po.UserID, po.Name, po.TokenHash,
		scopes, expires, lastUsed, po.CreatedAt, interactive,
		domainapitoken.WithToken(plain),
	), nil
}

// 编译期断言：APITokenRepository 实现领域端口
var (
	_ domainapitoken.TokenRepository = (*APITokenRepository)(nil)
	_ domainapitoken.TokenLookup     = (*APITokenRepository)(nil)
)
