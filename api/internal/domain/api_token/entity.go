package apitoken

import (
	"sort"
	"time"

	domainshared "violet-api/internal/domain/shared"
)

// PAT 权限采用 REST 与 MCP 共用的显式白名单。
const (
	ScopePostsRead          = "posts:read"
	ScopePostsWrite         = "posts:write"
	ScopePostsPublish       = "posts:publish"
	ScopePostsScrape        = "posts:scrape"        // 抓取外站文章（scrape_url tool），SSRF 风险点，独立回收权限
	ScopeSubscriptionsRead  = "subscriptions:read"  // 列/查订阅源
	ScopeSubscriptionsWrite = "subscriptions:write" // 增删改订阅源、暂停/恢复
	ScopeCommentsRead       = "comments:read"       // 评论/批注检索（MCP violet-comments server）
	ScopeCommentsWrite      = "comments:write"      // 以 PAT 持有人身份发表评论/回复（MCP create_comment）
	ScopeNotesRead          = "notes:read"          // 列/查自己的笔记含草稿（MCP violet-notes server）
	ScopeNotesWrite         = "notes:write"         // 创建/编辑/删除自己的笔记
	ScopeNotesPublish       = "notes:publish"       // 以 published 状态建笔记（直发；draft 不需要）
	ScopeRoadmapRead        = "roadmap:read"        // 列项目与读路线图（MCP violet-roadmap server）
	ScopeRoadmapWrite       = "roadmap:write"       // 写条目与关系；还需要持有人自己有 project:update 权限
	ScopeResumesRead        = "resumes:read"        // 列/查本人简历与历史快照（MCP violet-resumes server）
	ScopeResumesWrite       = "resumes:write"       // 创建或携带乐观锁更新本人简历工作稿（不直接发布或改公开态）
	ScopeUsageWrite         = "usage:write"
)

// validScopes 合法 scope 集合，校验与新增 scope 时同步此处 + 前端 PAT_SCOPES 常量
// （本仓库 PAT scope 不入 DB seed，校验在创建/查询时即时做）。
var validScopes = map[string]struct{}{
	ScopePostsRead:          {},
	ScopePostsWrite:         {},
	ScopePostsPublish:       {},
	ScopePostsScrape:        {},
	ScopeSubscriptionsRead:  {},
	ScopeSubscriptionsWrite: {},
	ScopeCommentsRead:       {},
	ScopeCommentsWrite:      {},
	ScopeNotesRead:          {},
	ScopeNotesWrite:         {},
	ScopeNotesPublish:       {},
	ScopeRoadmapRead:        {},
	ScopeRoadmapWrite:       {},
	ScopeResumesRead:        {},
	ScopeResumesWrite:       {},
	ScopeUsageWrite:         {},
}

// AllScopes 返回全部合法 scope（升序）。供需要手写白名单的边界（请求校验的 oneof 标签）做一致性核对，
// 新增 scope 时漏改那份白名单会让创建令牌被拒。
func AllScopes() []string {
	scopes := make([]string, 0, len(validScopes))
	for scope := range validScopes {
		scopes = append(scopes, scope)
	}
	sort.Strings(scopes)
	return scopes
}

// IsValidScope 判断 scope 是否在预定义枚举内。
func IsValidScope(s string) bool {
	_, ok := validScopes[s]
	return ok
}

// PATCreated PAT 已创建事件
//
// 凭据生命周期应审计。Name 为 PAT 名称快照。
type PATCreated struct {
	domainshared.BaseEvent
	// Name PAT 名称
	Name string
}

// NewPATCreated 构造 PAT 创建事件
func NewPATCreated(userID domainshared.ID, name string) PATCreated {
	return PATCreated{
		BaseEvent: domainshared.NewBaseEvent("api_token.created", userID),
		Name:      name,
	}
}

// PATDeleted PAT 已删除事件
type PATDeleted struct {
	domainshared.BaseEvent
	// Name PAT 名称（删除前快照，删除时从 repo 加载）
	Name string
}

// NewPATDeleted 构造 PAT 删除事件
func NewPATDeleted(userID domainshared.ID, name string) PATDeleted {
	return PATDeleted{
		BaseEvent: domainshared.NewBaseEvent("api_token.deleted", userID),
		Name:      name,
	}
}

// PATViewed PAT 明文被查看事件（只读但敏感，必须审计；绝不含明文或哈希）。
type PATViewed struct {
	domainshared.BaseEvent
	// Name PAT 名称快照
	Name string
}

// NewPATViewed 构造 PAT 查看事件，聚合 ID 为令牌 ID。
func NewPATViewed(id domainshared.ID, name string) PATViewed {
	return PATViewed{
		BaseEvent: domainshared.NewBaseEvent("api_token.viewed", id),
		Name:      name,
	}
}

// PAT 个人访问令牌聚合根。
//
// 不变量：
//   - tokenHash 创建后永不变，鉴权路径始终只比对哈希
//   - token 仅承载创建时或仓储解密 token_encrypted 回填的明文；空串表示不可事后查看
//   - expiresAt 零值表示永不过期；非零值时与 now 比较判过期
//   - scopes 是当前授权的权限子集，校验时按子集判定
//
// 聚合根只做纯领域逻辑，不访问 DB；
// 持久化由 TokenRepository 完成。
type PAT struct {
	// id PAT 标识（持久化主键，如 ULID）
	id string
	// userID 所属用户 ID
	userID string
	// name 用户自命名（便于区分多个 PAT）
	name string
	// tokenHash 令牌哈希（创建后永不变，供鉴权路径比对）
	tokenHash string
	// token 令牌明文（仅创建时或仓储解密密文后回填；空串表示不可回看）
	token string
	// scopes 当前授权 scope 列表，HasScope 按子集判定
	scopes []string
	// expiresAt 过期时间（零值表示永不过期；非零值时与 now 比较判过期）
	expiresAt time.Time
	// lastUsedAt 最近一次使用时间（零值表示从未使用，每次鉴权成功后更新）
	lastUsedAt time.Time
	// interactive MCP 写 tool 交互偏好：true（默认）= 冲突/命名场景返回候选
	// 让 agent 转述用户；false = 一路到底，可安全推荐的分叉按推荐项自动决策。
	// 是体验偏好不是权限：scope 门禁与 owner 校验不受影响。
	interactive bool
	// createdAt 创建时间
	createdAt time.Time
}

// PATOption NewPAT 与 Reconstruct 的可选配置。
type PATOption func(*PAT)

// WithInteractive 声明交互偏好（默认 true）。
func WithInteractive(v bool) PATOption {
	return func(p *PAT) { p.interactive = v }
}

// WithToken 回填解密后的明文凭据（仅供仓储重建与测试使用；空串表示不可回看）。
func WithToken(token string) PATOption {
	return func(p *PAT) { p.token = token }
}

// NewPAT 创建新 PAT。返回聚合根与明文 token；仓储若配置了加密密钥会将明文以密文落库。
//
// expiresAt 零值表示永不过期；非零值时与 now 比较判过期。
// 随机源失败返回错误，调用方映射为 500。
func NewPAT(userID, name string, scopes []string, expiresAt, now time.Time, opts ...PATOption) (*PAT, string, error) {
	name, err := validateName(name)
	if err != nil {
		return nil, "", err
	}
	if err := validateScopes(scopes); err != nil {
		return nil, "", err
	}
	raw, err := GenerateToken()
	if err != nil {
		return nil, "", domainshared.Internal("生成 token 失败", err)
	}
	p := &PAT{
		id:          domainshared.NewID().String(),
		userID:      userID,
		name:        name,
		tokenHash:   HashToken(raw),
		token:       raw,
		scopes:      scopes,
		expiresAt:   expiresAt,
		interactive: true,
		createdAt:   now,
	}
	for _, opt := range opts {
		opt(p)
	}
	// 保证新签发 PAT 的 token 与 tokenHash 始终对应，不被 WithToken 选项覆盖。
	p.token = raw
	return p, raw, nil
}

// Reconstruct 从持久化数据重建 PAT 聚合（不触发事件、不设默认值）。
func Reconstruct(id, userID, name, tokenHash string, scopes []string, expiresAt, lastUsedAt, createdAt time.Time, interactive bool, opts ...PATOption) *PAT {
	p := &PAT{
		id: id, userID: userID, name: name, tokenHash: tokenHash,
		scopes: scopes, expiresAt: expiresAt, lastUsedAt: lastUsedAt, createdAt: createdAt,
		interactive: interactive,
	}
	for _, opt := range opts {
		opt(p)
	}
	return p
}

func (p *PAT) ID() string            { return p.id }
func (p *PAT) UserID() string        { return p.userID }
func (p *PAT) Name() string          { return p.name }
func (p *PAT) TokenHash() string { return p.tokenHash }

// Token 返回内存持有的明文凭据；空串表示未加密存储、未解密或不可回看。
func (p *PAT) Token() string { return p.token }

// ClearToken 清除内存持有的明文凭据，在仓储未落密文时用于如实反映不可回看状态。
func (p *PAT) ClearToken() { p.token = "" }
func (p *PAT) Scopes() []string      { return p.scopes }
func (p *PAT) ExpiresAt() time.Time  { return p.expiresAt }
func (p *PAT) LastUsedAt() time.Time { return p.lastUsedAt }
func (p *PAT) CreatedAt() time.Time  { return p.createdAt }
func (p *PAT) Interactive() bool     { return p.interactive }

// HasScope 判断该 PAT 是否拥有指定 scope（子集判定）。
func (p *PAT) HasScope(scope string) bool {
	for _, s := range p.scopes {
		if s == scope {
			return true
		}
	}
	return false
}

// IsExpired 判断是否已过期。
// expiresAt 零值 = 永不过期；否则 now >= expiresAt 即过期。
func (p *PAT) IsExpired(now time.Time) bool {
	if p.expiresAt.IsZero() {
		return false
	}
	return !now.Before(p.expiresAt)
}
