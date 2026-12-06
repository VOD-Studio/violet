package app

import (
	"strings"

	"github.com/rs/zerolog/log"
	"gorm.io/gorm"

	"violet-api/config"
	appapitoken "violet-api/internal/application/api_token"
	appshared "violet-api/internal/application/shared"
	domainapitoken "violet-api/internal/domain/api_token"
	"violet-api/internal/infrastructure/crypto"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	apitokenhttp "violet-api/internal/interfaces/http/handler/api_token"
)

// APITokenContainer PAT 模块容器。
//
// TokenLookup 供 MCP 模块的 TokenVerifier 复用（FindByHash + TouchLastUsed）。
type APITokenContainer struct {
	APITokenHandler *apitokenhttp.Handler
	TokenLookup     domainapitoken.TokenLookup
}

// NewAPITokenContainer 装配 PAT 模块（领域 + 应用 + 接口 + 中间件依赖）。
func NewAPITokenContainer(db *gorm.DB, cfg *config.Config, bus appshared.EventBus) *APITokenContainer {
	repo := gormrepo.NewAPITokenRepository(db, newAPITokenBox(cfg))
	svc := appapitoken.NewService(repo, bus)
	return &APITokenContainer{
		APITokenHandler: apitokenhttp.NewHandler(svc),
		TokenLookup:     repo,
	}
}

// newAPITokenBox 按配置装配 PAT 凭据加解密件；未配置或纯空白 API_TOKEN_KEY 时返回 nil（降级为仅创建时可见一次）。
func newAPITokenBox(cfg *config.Config) *crypto.TokenBox {
	key := ""
	if cfg != nil {
		key = strings.TrimSpace(cfg.APITokenKey)
	}
	if key == "" {
		log.Warn().Msg("API_TOKEN_KEY 未配置：MCP 访问令牌仅创建时可见一次，无法事后查看")
		return nil
	}
	box, err := crypto.NewTokenBoxFromSecret(key)
	if err != nil {
		log.Error().Err(err).Msg("API_TOKEN_KEY 无法初始化凭据加解密件，MCP 访问令牌将不可回看")
		return nil
	}
	return box
}
