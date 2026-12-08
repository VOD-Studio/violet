// Package moderation 定义全站通用内容风控与审核规则的领域模型与内存判定引擎。
//
// 本模块是独立的 bounded context，对外仅暴露纯判定契约（CheckInput → Decision），
// 各业务模块（评论、友链、聊天室、推文、用户资料、自定义表情）按场景接入，互不耦合。
package moderation

import (
	"context"
	"regexp"
	"strings"
	"time"

	"violet-api/internal/domain/shared"
)

// Scene UGC 内容风控场景标识。
type Scene string

const (
	SceneComment     Scene = "comment"
	SceneFriendLink  Scene = "friendlink"
	SceneChat        Scene = "chat"
	SceneTweet       Scene = "tweet"
	SceneProfile     Scene = "profile"
	SceneCustomEmoji Scene = "custom_emoji"
)

// Action 风控引擎输出的最终处置动作。
type Action string

const (
	ActionAllow  Action = "allow"
	ActionMask   Action = "mask"
	ActionReview Action = "review"
	ActionSpam   Action = "spam"
	ActionBlock  Action = "block"
)

// TermKind 词条/规则类型：敏感词、白名单词、自定义正则。
type TermKind string

const (
	TermKindWord      TermKind = "word"
	TermKindWhitelist TermKind = "whitelist"
	TermKindRegex     TermKind = "regex"
)

// TermCategory 规则分类标签。
type TermCategory string

const (
	CategoryProhibited TermCategory = "prohibited"
	CategoryAd         TermCategory = "ad"
	CategoryAbuse      TermCategory = "abuse"
	CategoryCustom     TermCategory = "custom"
)

// TermSeverity 词条严重度，决定映射到场景策略里的哪一档处置动作。
type TermSeverity string

const (
	SeverityBlock  TermSeverity = "block"
	SeverityReview TermSeverity = "review"
	SeverityMask   TermSeverity = "mask"
	SeverityNone   TermSeverity = "none"
)

// TermSource 词条来源：内置种子或后台自定义。
type TermSource string

const (
	SourceBuiltin TermSource = "builtin"
	SourceCustom  TermSource = "custom"
)

// BlacklistKind 黑名单类型。
type BlacklistKind string

const (
	BlacklistIPHash      BlacklistKind = "ip_hash"
	BlacklistEmail       BlacklistKind = "email"
	BlacklistEmailDomain BlacklistKind = "email_domain"
	BlacklistLinkDomain  BlacklistKind = "link_domain"
)

// SceneMeta 描述单个场景的展示名、说明与合法处置动作子集。
type SceneMeta struct {
	// Scene 场景标识
	Scene Scene `json:"scene"`
	// Label 场景中文名称
	Label string `json:"label"`
	// Description 场景覆盖的字段与触发说明
	Description string `json:"description"`
	// AllowedActions 该场景合法的处置动作集合（即发即出场景不含 review/spam）
	AllowedActions []Action `json:"allowed_actions"`
	// SupportsTrust 是否支持基于历史过审数的登录用户信任免审
	SupportsTrust bool `json:"supports_trust"`
}

// AllSceneMetas 按展示顺序返回全部 6 个场景元信息。
func AllSceneMetas() []SceneMeta {
	return []SceneMeta{
		{
			Scene:          SceneComment,
			Label:          "文章评论与批注",
			Description:    "文章底部自由评论、划线批注与回复正文、署名及个人站点",
			AllowedActions: []Action{ActionAllow, ActionMask, ActionReview, ActionSpam, ActionBlock},
			SupportsTrust:  true,
		},
		{
			Scene:          SceneFriendLink,
			Label:          "友链申请",
			Description:    "友链站点名称、简介、站点 URL 与联系邮箱",
			AllowedActions: []Action{ActionAllow, ActionReview, ActionSpam, ActionBlock},
			SupportsTrust:  false,
		},
		{
			Scene:          SceneChat,
			Label:          "聊天室消息",
			Description:    "站内聊天室与私聊文本消息（支持轻度词打码放行）",
			AllowedActions: []Action{ActionAllow, ActionMask, ActionBlock},
			SupportsTrust:  false,
		},
		{
			Scene:          SceneTweet,
			Label:          "推文与推文评论",
			Description:    "短推文正文与推文详情评论",
			AllowedActions: []Action{ActionAllow, ActionMask, ActionBlock},
			SupportsTrust:  false,
		},
		{
			Scene:          SceneProfile,
			Label:          "用户资料",
			Description:    "用户名、展示名与个人简介",
			AllowedActions: []Action{ActionAllow, ActionBlock},
			SupportsTrust:  false,
		},
		{
			Scene:          SceneCustomEmoji,
			Label:          "自定义表情名",
			Description:    "用户上传自定义表情时的名称",
			AllowedActions: []Action{ActionAllow, ActionBlock},
			SupportsTrust:  false,
		},
	}
}

// GetSceneMeta 按场景标识查询元信息。
func GetSceneMeta(scene Scene) (SceneMeta, bool) {
	for _, m := range AllSceneMetas() {
		if m.Scene == scene {
			return m, true
		}
	}
	return SceneMeta{}, false
}

// IsValidScene 校验场景标识是否已定义。
func IsValidScene(scene Scene) bool {
	_, ok := GetSceneMeta(scene)
	return ok
}

// IsActionAllowed 校验动作是否在该场景允许范围内。
func IsActionAllowed(scene Scene, action Action) bool {
	meta, ok := GetSceneMeta(scene)
	if !ok {
		return false
	}
	for _, a := range meta.AllowedActions {
		if a == action {
			return true
		}
	}
	return false
}

// actionRank 返回动作严格度排序，数值越大越严格。
func actionRank(a Action) int {
	switch a {
	case ActionAllow:
		return 0
	case ActionMask:
		return 1
	case ActionReview:
		return 2
	case ActionSpam:
		return 3
	case ActionBlock:
		return 4
	default:
		return 0
	}
}

// stricterAction 返回更严格的处置动作。
func stricterAction(a, b Action) Action {
	if actionRank(b) > actionRank(a) {
		return b
	}
	return a
}

// ScenePolicy 单个场景的风控处置策略。
type ScenePolicy struct {
	// Scene 场景标识
	Scene Scene `json:"scene"`
	// Enabled 是否启用该场景的自动风控
	Enabled bool `json:"enabled"`
	// ExemptAdmin 是否豁免管理员（持有审核/管理权限的账号）
	ExemptAdmin bool `json:"exempt_admin"`
	// ProhibitedAction 命中严禁词（severity=block）时的动作
	ProhibitedAction Action `json:"prohibited_action"`
	// SensitiveAction 命中高敏词（severity=review）时的动作
	SensitiveAction Action `json:"sensitive_action"`
	// MildAction 命中轻度词（severity=mask）时的动作
	MildAction Action `json:"mild_action"`
	// AdAction 命中广告特征（超外链上限或正则规则）时的动作
	AdAction Action `json:"ad_action"`
	// BlacklistAction 命中黑名单（IP/邮箱/域名）时的动作
	BlacklistAction Action `json:"blacklist_action"`
	// MaxLinks 允许的最大外链数；<0 表示不限制，0 表示禁止任何外链
	MaxLinks int `json:"max_links"`
	// TrustApprovedThreshold 登录用户历史已通过条数达到该值时可跳过人工审核；0 表示关闭
	TrustApprovedThreshold int `json:"trust_approved_threshold"`
	// LLMEnabled 是否开启 LLM 语义辅助复核（T3 消费）
	LLMEnabled bool `json:"llm_enabled"`
	// LLMFallbackAction LLM 超时或故障时的降级动作
	LLMFallbackAction Action `json:"llm_fallback_action"`
	// UpdatedAt 最近更新时间
	UpdatedAt time.Time `json:"updated_at"`
}

// Validate 校验场景策略内所有动作与阈值合法性。
func (p ScenePolicy) Validate() error {
	if !IsValidScene(p.Scene) {
		return shared.BadRequest("无效的风控场景")
	}
	checks := []struct {
		name   string
		action Action
	}{
		{"严禁词动作", p.ProhibitedAction},
		{"高敏词动作", p.SensitiveAction},
		{"轻度词动作", p.MildAction},
		{"广告特征动作", p.AdAction},
		{"黑名单动作", p.BlacklistAction},
		{"LLM 降级动作", p.LLMFallbackAction},
	}
	for _, c := range checks {
		if !IsActionAllowed(p.Scene, c.action) {
			return shared.BadRequest(c.name + " 不适用于当前场景")
		}
	}
	if p.AdAction == ActionMask || p.BlacklistAction == ActionMask {
		return shared.BadRequest("外链数量和黑名单没有可替换的文本范围，不能使用打码动作")
	}
	if p.MaxLinks < -1 || p.MaxLinks > 100 {
		return shared.BadRequest("外链上限必须在 -1 到 100 之间")
	}
	if p.TrustApprovedThreshold < 0 || p.TrustApprovedThreshold > 1000 {
		return shared.BadRequest("信任免审阈值必须在 0 到 1000 之间")
	}
	return nil
}

// WithEffectiveActions 读取存量策略时，无替换范围的打码映射按拦截执行。
func (p ScenePolicy) WithEffectiveActions() ScenePolicy {
	if p.AdAction == ActionMask {
		p.AdAction = ActionBlock
	}
	if p.BlacklistAction == ActionMask {
		p.BlacklistAction = ActionBlock
	}
	return p
}

// DefaultScenePolicies 返回 6 个场景的默认策略，用作初始化兜底。
func DefaultScenePolicies() map[Scene]ScenePolicy {
	return map[Scene]ScenePolicy{
		SceneComment: {
			Scene: SceneComment, Enabled: true, ExemptAdmin: true,
			ProhibitedAction: ActionBlock, SensitiveAction: ActionReview, MildAction: ActionMask,
			AdAction: ActionSpam, BlacklistAction: ActionSpam,
			MaxLinks: 2, TrustApprovedThreshold: 0, LLMEnabled: false, LLMFallbackAction: ActionReview,
		},
		SceneFriendLink: {
			Scene: SceneFriendLink, Enabled: true, ExemptAdmin: true,
			ProhibitedAction: ActionBlock, SensitiveAction: ActionReview, MildAction: ActionReview,
			AdAction: ActionBlock, BlacklistAction: ActionBlock,
			MaxLinks: 3, TrustApprovedThreshold: 0, LLMEnabled: false, LLMFallbackAction: ActionReview,
		},
		SceneChat: {
			Scene: SceneChat, Enabled: true, ExemptAdmin: true,
			ProhibitedAction: ActionBlock, SensitiveAction: ActionBlock, MildAction: ActionMask,
			AdAction: ActionBlock, BlacklistAction: ActionBlock,
			MaxLinks: 3, TrustApprovedThreshold: 0, LLMEnabled: false, LLMFallbackAction: ActionAllow,
		},
		SceneTweet: {
			Scene: SceneTweet, Enabled: true, ExemptAdmin: true,
			ProhibitedAction: ActionBlock, SensitiveAction: ActionBlock, MildAction: ActionMask,
			AdAction: ActionBlock, BlacklistAction: ActionBlock,
			MaxLinks: 4, TrustApprovedThreshold: 0, LLMEnabled: false, LLMFallbackAction: ActionAllow,
		},
		SceneProfile: {
			Scene: SceneProfile, Enabled: true, ExemptAdmin: true,
			ProhibitedAction: ActionBlock, SensitiveAction: ActionBlock, MildAction: ActionBlock,
			AdAction: ActionBlock, BlacklistAction: ActionBlock,
			MaxLinks: 1, TrustApprovedThreshold: 0, LLMEnabled: false, LLMFallbackAction: ActionAllow,
		},
		SceneCustomEmoji: {
			Scene: SceneCustomEmoji, Enabled: true, ExemptAdmin: true,
			ProhibitedAction: ActionBlock, SensitiveAction: ActionBlock, MildAction: ActionBlock,
			AdAction: ActionBlock, BlacklistAction: ActionBlock,
			MaxLinks: 0, TrustApprovedThreshold: 0, LLMEnabled: false, LLMFallbackAction: ActionAllow,
		},
	}
}

// Term 词库、白名单词或自定义正则条目。
type Term struct {
	// ID 唯一标识
	ID shared.ID `json:"id"`
	// Kind 条目类型：word / whitelist / regex
	Kind TermKind `json:"kind"`
	// Pattern 词条文本或 Go RE2 正则表达式
	Pattern string `json:"pattern"`
	// Category 分类标签：prohibited / ad / abuse / custom
	Category TermCategory `json:"category"`
	// Severity 严重度：block / review / mask / none（whitelist 固定为 none）
	Severity TermSeverity `json:"severity"`
	// Enabled 是否参与当前匹配
	Enabled bool `json:"enabled"`
	// Source 来源：builtin（内置精简种子）或 custom（后台维护）
	Source TermSource `json:"source"`
	// Note 管理员备注或命中说明
	Note string `json:"note"`
	// CreatedAt 创建时间
	CreatedAt time.Time `json:"created_at"`
	// UpdatedAt 更新时间
	UpdatedAt time.Time `json:"updated_at"`
}

// NormalizeAndValidate 规范化并校验 Term 字段；正则类型在保存前做 RE2 编译校验。
func (t *Term) NormalizeAndValidate() error {
	t.Pattern = strings.TrimSpace(t.Pattern)
	t.Note = strings.TrimSpace(t.Note)
	if t.Pattern == "" || len([]rune(t.Pattern)) > 256 {
		return shared.BadRequest("规则内容不能为空且不能超过 256 个字符")
	}
	switch t.Kind {
	case TermKindWord, TermKindRegex:
		if t.Category == "" {
			t.Category = CategoryCustom
		}
		if !isValidCategory(t.Category) {
			return shared.BadRequest("无效的规则分类")
		}
		if t.Severity == "" || t.Severity == SeverityNone {
			t.Severity = SeverityReview
		}
		if t.Severity != SeverityBlock && t.Severity != SeverityReview && t.Severity != SeverityMask {
			return shared.BadRequest("无效的规则严重度")
		}
		if t.Kind == TermKindRegex {
			if _, err := regexp.Compile(t.Pattern); err != nil {
				return shared.BadRequest("正则表达式语法无效：" + err.Error())
			}
		}
	case TermKindWhitelist:
		t.Category = CategoryCustom
		t.Severity = SeverityNone
	default:
		return shared.BadRequest("无效的规则类型")
	}
	if t.Source == "" {
		t.Source = SourceCustom
	}
	if t.Source != SourceBuiltin && t.Source != SourceCustom {
		return shared.BadRequest("无效的规则来源")
	}
	return nil
}

func isValidCategory(c TermCategory) bool {
	switch c {
	case CategoryProhibited, CategoryAd, CategoryAbuse, CategoryCustom:
		return true
	}
	return false
}

// BuiltinTerms 返回内置精简种子规则（与 177 迁移保持一致），供一键恢复默认使用。
func BuiltinTerms() []Term {
	type seed struct {
		id       string
		kind     TermKind
		pattern  string
		category TermCategory
		severity TermSeverity
		note     string
	}
	seeds := []seed{
		{"0195f000-0000-7000-8000-000000000001", TermKindWord, "办证刻章", CategoryAd, SeverityReview, "常见灰产广告词"},
		{"0195f000-0000-7000-8000-000000000002", TermKindWord, "代开发票", CategoryAd, SeverityReview, "常见灰产广告词"},
		{"0195f000-0000-7000-8000-000000000003", TermKindWord, "博彩娱乐城", CategoryProhibited, SeverityBlock, "赌博推广"},
		{"0195f000-0000-7000-8000-000000000004", TermKindWord, "澳门新葡京", CategoryProhibited, SeverityBlock, "赌博推广"},
		{"0195f000-0000-7000-8000-000000000005", TermKindWord, "刷单兼职", CategoryAd, SeverityReview, "兼职刷单引流"},
		{"0195f000-0000-7000-8000-000000000006", TermKindWord, "日赚千元", CategoryAd, SeverityReview, "引流广告话术"},
		{"0195f000-0000-7000-8000-000000000007", TermKindWord, "包过代考", CategoryProhibited, SeverityBlock, "作弊推广"},
		{"0195f000-0000-7000-8000-000000000008", TermKindWord, "傻逼", CategoryAbuse, SeverityMask, "基础辱骂词（可打码）"},
		{"0195f000-0000-7000-8000-000000000009", TermKindWord, "操你妈", CategoryAbuse, SeverityBlock, "严重人身攻击"},
		{"0195f000-0000-7000-8000-000000000010", TermKindWord, "妈卖批", CategoryAbuse, SeverityMask, "基础辱骂词（可打码）"},
		{"0195f000-0000-7000-8000-000000000011", TermKindRegex, `(?i)(?:加|联系|详询|咨询)[^\p{Han}a-z0-9]{0,3}(?:微信|vx|v信|威信|qq|扣扣|tg|telegram)[^\p{Han}a-z0-9]{0,3}[a-z0-9_-]{5,}`, CategoryAd, SeverityReview, "引流联系方式推广"},
		{"0195f000-0000-7000-8000-000000000012", TermKindRegex, `(?i)t\.me/[a-z0-9_]{4,}`, CategoryAd, SeverityReview, "Telegram 群组引流链接"},
	}
	out := make([]Term, 0, len(seeds))
	for _, s := range seeds {
		out = append(out, Term{
			ID:       shared.MustParseID(s.id),
			Kind:     s.kind,
			Pattern:  s.pattern,
			Category: s.category,
			Severity: s.severity,
			Enabled:  true,
			Source:   SourceBuiltin,
			Note:     s.note,
		})
	}
	return out
}

// BlacklistEntry 黑名单条目（IP Hash / 邮箱 / 邮箱域名 / 外链域名）。
type BlacklistEntry struct {
	// ID 唯一标识
	ID shared.ID `json:"id"`
	// Kind 黑名单维度
	Kind BlacklistKind `json:"kind"`
	// Value 归一化后的匹配值（小写，域名去协议与路径）
	Value string `json:"value"`
	// Reason 加入黑名单的原因说明
	Reason string `json:"reason"`
	// Enabled 是否启用
	Enabled bool `json:"enabled"`
	// CreatedAt 创建时间
	CreatedAt time.Time `json:"created_at"`
	// UpdatedAt 更新时间
	UpdatedAt time.Time `json:"updated_at"`
}

// NormalizeAndValidate 规范化并校验黑名单条目。
func (b *BlacklistEntry) NormalizeAndValidate() error {
	b.Value = strings.ToLower(strings.TrimSpace(b.Value))
	b.Reason = strings.TrimSpace(b.Reason)
	if b.Value == "" || len([]rune(b.Value)) > 256 {
		return shared.BadRequest("黑名单值不能为空且不能超过 256 个字符")
	}
	switch b.Kind {
	case BlacklistIPHash:
		if len(b.Value) < 8 {
			return shared.BadRequest("IP 哈希格式无效")
		}
	case BlacklistEmail:
		if !strings.Contains(b.Value, "@") {
			return shared.BadRequest("邮箱格式无效")
		}
	case BlacklistEmailDomain:
		b.Value = strings.TrimPrefix(b.Value, "@")
		if b.Value == "" || strings.ContainsAny(b.Value, " /@") {
			return shared.BadRequest("邮箱域名格式无效")
		}
	case BlacklistLinkDomain:
		b.Value = extractHost(b.Value)
		if b.Value == "" || strings.ContainsAny(b.Value, " /@") {
			return shared.BadRequest("外链域名格式无效")
		}
	default:
		return shared.BadRequest("无效的黑名单类型")
	}
	return nil
}

// ActorContext 提交者上下文，用于豁免、黑名单和信任阈值判定。
type ActorContext struct {
	// UserID 登录用户 ID（匿名可为空）
	UserID string `json:"user_id,omitempty"`
	// Exempt 是否管理员/豁免角色
	Exempt bool `json:"exempt,omitempty"`
	// Email 提交者邮箱（匿名或登录邮箱）
	Email string `json:"email,omitempty"`
	// IPHash 客户端 IP 的 SHA256 哈希
	IPHash string `json:"ip_hash,omitempty"`
	// ApprovedCount 该登录用户历史已过审条数（用于评论信任免审）
	ApprovedCount int64 `json:"approved_count,omitempty"`
}

// CheckInput 内容风控检查入参。
type CheckInput struct {
	// Scene 所属 UGC 场景
	Scene Scene `json:"scene"`
	// Fields 待检文本字段，key 为字段名（如 body / author_name / bio）
	Fields map[string]string `json:"fields"`
	// Links 显式附带的 URL（如评论 author_url、友链 url）
	Links []string `json:"links,omitempty"`
	// Actor 提交者身份上下文
	Actor ActorContext `json:"actor"`
}

// RuleHit 单条真实命中的风控规则摘要（可安全落库并在后台工作台展示）。
type RuleHit struct {
	// Source 触发来源：local（本地规则引擎）或 llm（语义模型）
	Source string `json:"source"`
	// RuleType 命中类型：word / regex / link_limit / blacklist
	RuleType string `json:"rule_type"`
	// Category 分类标签：prohibited / ad / abuse / blacklist / custom
	Category string `json:"category"`
	// Field 命中的输入字段名（黑名单 IP/邮箱维度可为空）
	Field string `json:"field,omitempty"`
	// Label 面向审核员的简明命中说明
	Label string `json:"label"`
	// Action 该条命中在该场景下对应的处置动作
	Action Action `json:"action"`
}

// Decision 风控引擎输出的完整判定结果。
type Decision struct {
	// Action 最终生效动作（按严格度取最大值）
	Action Action `json:"action"`
	// Sanitized 当 Action == mask 时返回打码后的字段副本；其余动作可为空
	Sanitized map[string]string `json:"sanitized,omitempty"`
	// Hits 全部真实命中的规则明细
	Hits []RuleHit `json:"hits"`
	// Reason 面向审核员的汇总原因（空串表示无风险命中）
	Reason string `json:"reason,omitempty"`
	// Trusted 未命中硬规则且满足信任阈值时为 true（供评论跳过人工审核）
	Trusted bool `json:"trusted,omitempty"`
	// Exempted 因管理员豁免直接放行时为 true
	Exempted bool `json:"exempted,omitempty"`
	// LinkCount 本次内容统计到的外链总数
	LinkCount int `json:"link_count"`
}

// TermFilter 后台查询词条列表的筛选条件。
type TermFilter struct {
	// Kind 按类型过滤，空串不过滤
	Kind TermKind
	// Category 按分类过滤，空串不过滤
	Category TermCategory
	// Source 按来源过滤，空串不过滤
	Source TermSource
	// Query 关键词模糊搜索（匹配 pattern / note）
	Query string
}

// BlacklistFilter 后台查询黑名单的筛选条件。
type BlacklistFilter struct {
	// Kind 按维度过滤，空串不过滤
	Kind BlacklistKind
	// Query 关键词模糊搜索（匹配 value / reason）
	Query string
}

// 领域错误
var (
	ErrTermNotFound      = shared.NotFound("风控规则")
	ErrBlacklistNotFound = shared.NotFound("黑名单记录")
)

// Repository 风控策略、词库与黑名单持久化仓储接口。
type Repository interface {
	ListScenePolicies(ctx context.Context) ([]ScenePolicy, error)
	UpsertScenePolicy(ctx context.Context, policy ScenePolicy) (ScenePolicy, error)

	ListTerms(ctx context.Context, filter TermFilter) ([]Term, error)
	FindTermByID(ctx context.Context, id shared.ID) (Term, error)
	SaveTerm(ctx context.Context, term Term) (Term, error)
	// UpsertTerms 未指定 Source 时，新建按自定义处理，更新保留原来源。
	UpsertTerms(ctx context.Context, terms []Term) (created int, updated int, err error)
	DeleteTerm(ctx context.Context, id shared.ID) error

	ListBlacklist(ctx context.Context, filter BlacklistFilter) ([]BlacklistEntry, error)
	FindBlacklistByID(ctx context.Context, id shared.ID) (BlacklistEntry, error)
	SaveBlacklist(ctx context.Context, entry BlacklistEntry) (BlacklistEntry, error)
	UpsertBlacklist(ctx context.Context, entry BlacklistEntry) (BlacklistEntry, error)
	DeleteBlacklist(ctx context.Context, id shared.ID) error
}
