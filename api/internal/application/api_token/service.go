// Package apitoken 提供 PAT（个人访问令牌）的应用层用例。
package apitoken

import (
	"context"
	"time"

	"github.com/rs/zerolog/log"

	appshared "violet-api/internal/application/shared"
	domainapitoken "violet-api/internal/domain/api_token"
	"violet-api/internal/domain/shared"
)

// Service PAT 应用服务。
type Service struct {
	repo domainapitoken.TokenRepository
	bus  appshared.EventBus
}

// NewService 创建 PAT 应用服务。
func NewService(repo domainapitoken.TokenRepository, bus appshared.EventBus) *Service {
	return &Service{repo: repo, bus: bus}
}

// CreateInput 创建 PAT 入参。
type CreateInput struct {
	UserID    string
	Name      string
	Scopes    []string
	ExpiresAt time.Time // 零值表示永不过期
	// Interactive MCP 写 tool 交互偏好（#272）：true=冲突返回候选由 agent 转述；
	// false=一路到底按推荐项自动决策。Go 零值 false 与默认 true 冲突，故用
	// 三态指针：nil=默认 true；显式 false 才关闭。
	Interactive *bool
}

// CreateResult 创建结果。Token.PlaintextToken 含刚签发的明文；若已配置 API_TOKEN_KEY，
// Token.TokenViewable 为 true，之后可通过 Reveal 再次查看。
type CreateResult struct {
	Token PATDTO
}

// Create 创建 PAT，返回明文 token。
func (s *Service) Create(ctx context.Context, in CreateInput) (CreateResult, error) {
	var opts []domainapitoken.PATOption
	if in.Interactive != nil {
		opts = append(opts, domainapitoken.WithInteractive(*in.Interactive))
	}
	p, plaintext, err := domainapitoken.NewPAT(in.UserID, in.Name, in.Scopes, in.ExpiresAt, time.Now(), opts...)
	if err != nil {
		return CreateResult{}, err
	}
	if err := s.repo.Save(ctx, p); err != nil {
		return CreateResult{}, err
	}
	// PAT 是简单实体无聚合事件，应用层手动构造发布（凭据生命周期审计）
	uid, err := shared.ParseID(p.UserID())
	if err == nil {
		if err := s.bus.Publish(ctx, []shared.DomainEvent{domainapitoken.NewPATCreated(uid, p.Name())}); err != nil {
			log.Warn().Err(err).Msg("发布 PAT 创建事件失败")
		}
	}
	return CreateResult{Token: toDTO(p, plaintext)}, nil
}

// UpdateInput 的指针字段省略时保留原值，包括已过期的精确到期时间。
type UpdateInput struct {
	ID          string
	UserID      string
	Name        *string
	Scopes      *[]string
	ExpiresAt   *time.Time // nil=保留，指向零时间=永久
	Interactive *bool
}

// Update 编辑本人的令牌元数据，不重签或揭示凭据。
func (s *Service) Update(ctx context.Context, in UpdateInput) (PATDTO, error) {
	tokenID, err := shared.ParseID(in.ID)
	if err != nil {
		return PATDTO{}, domainapitoken.ErrNotFound
	}
	p, err := s.repo.FindByID(ctx, in.ID, in.UserID)
	if err != nil {
		return PATDTO{}, err
	}
	changes, err := p.Update(domainapitoken.UpdateInput{
		Name: in.Name, Scopes: in.Scopes, ExpiresAt: in.ExpiresAt, Interactive: in.Interactive,
	}, time.Now())
	if err != nil {
		return PATDTO{}, err
	}
	if len(changes) == 0 {
		return toDTO(p, ""), nil
	}
	if err := s.repo.Update(ctx, p); err != nil {
		return PATDTO{}, err
	}
	if err := s.bus.Publish(ctx, []shared.DomainEvent{domainapitoken.NewPATUpdated(tokenID, p.Name(), changes)}); err != nil {
		log.Warn().Err(err).Msg("发布 PAT 更新事件失败")
	}
	return toDTO(p, ""), nil
}

// List 列出某用户的全部 PAT（不含明文）。
func (s *Service) List(ctx context.Context, userID string) ([]PATDTO, error) {
	pats, err := s.repo.FindByUser(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := make([]PATDTO, 0, len(pats))
	for _, p := range pats {
		out = append(out, toDTO(p, ""))
	}
	return out, nil
}

// ListPage 分页列出某用户 PAT（不含明文）。
func (s *Service) ListPage(ctx context.Context, userID string, q shared.PageQuery) (shared.PageResult[PATDTO], error) {
	result, err := s.repo.FindPageByUser(ctx, userID, q)
	if err != nil {
		return shared.PageResult[PATDTO]{}, err
	}
	out := make([]PATDTO, 0, len(result.Items))
	for _, p := range result.Items {
		out = append(out, toDTO(p, ""))
	}
	return shared.NewPageResult(shared.PageQuery{Page: result.Page, Limit: result.Limit}, out, result.Total), nil
}

// Reveal 取回本人指定 PAT 当前可用的明文凭据，供后台随时查看。
//
// 每次查看均发布 api_token.viewed 审计事件（不含凭据本身）；
// 无可解密明文（早于密文列创建、未配置 API_TOKEN_KEY 或密钥已变更）时报错而非返回空串。
func (s *Service) Reveal(ctx context.Context, id, userID string) (PATDTO, error) {
	tokenID, err := shared.ParseID(id)
	if err != nil {
		return PATDTO{}, domainapitoken.ErrNotFound
	}
	p, err := s.repo.FindByID(ctx, id, userID)
	if err != nil {
		return PATDTO{}, err
	}
	plain := p.Token()
	if plain == "" {
		return PATDTO{}, shared.BadRequest("该令牌无法查看（凭据未加密保存、未配置 API_TOKEN_KEY 或密钥已变更），请重新创建令牌")
	}
	if err := s.bus.Publish(ctx, []shared.DomainEvent{domainapitoken.NewPATViewed(tokenID, p.Name())}); err != nil {
		log.Warn().Err(err).Msg("发布 PAT 查看事件失败")
	}
	return toDTO(p, plain), nil
}

// Delete 吊销 PAT。按 id + userID 双重定位，防越权。
func (s *Service) Delete(ctx context.Context, id, userID string) error {
	// 删除前先查 name（删除后无法追溯）
	name := ""
	if pats, err := s.repo.FindByUser(ctx, userID); err == nil {
		for _, p := range pats {
			if p.ID() == id {
				name = p.Name()
				break
			}
		}
	}
	if err := s.repo.Delete(ctx, id, userID); err != nil {
		return err
	}
	uid, err := shared.ParseID(userID)
	if err == nil {
		if err := s.bus.Publish(ctx, []shared.DomainEvent{domainapitoken.NewPATDeleted(uid, name)}); err != nil {
			log.Warn().Err(err).Msg("发布 PAT 删除事件失败")
		}
	}
	return nil
}

// PATDTO PAT 读模型。
type PATDTO struct {
	ID             string   `json:"id"`
	Name           string   `json:"name"`
	Scopes         []string `json:"scopes"`
	ExpiresAt      string   `json:"expires_at,omitempty"`   // 空表示永不过期
	LastUsedAt     string   `json:"last_used_at,omitempty"` // 空表示从未使用
	CreatedAt      string   `json:"created_at"`
	PlaintextToken string   `json:"token,omitempty"` // 明文 token，仅创建与查看响应非空；列表及编辑响应恒为空
	// TokenViewable 当前能否在后台回看明文；false 表示未存密文（历史令牌、未配 API_TOKEN_KEY 或密钥已变更）
	TokenViewable bool `json:"token_viewable"`
	// Interactive MCP 写 tool 交互偏好；nil/true=冲突返回候选，false=一路到底
	Interactive *bool `json:"interactive,omitempty"`
}

func toDTO(p *domainapitoken.PAT, plaintext string) PATDTO {
	interactive := p.Interactive()
	dto := PATDTO{
		Interactive:    &interactive,
		ID:             p.ID(),
		Name:           p.Name(),
		Scopes:         p.Scopes(),
		CreatedAt:      p.CreatedAt().Format(time.RFC3339),
		PlaintextToken: plaintext,
		TokenViewable:  p.Token() != "",
	}
	if !p.ExpiresAt().IsZero() {
		dto.ExpiresAt = p.ExpiresAt().Format(time.RFC3339)
	}
	if !p.LastUsedAt().IsZero() {
		dto.LastUsedAt = p.LastUsedAt().Format(time.RFC3339)
	}
	return dto
}
