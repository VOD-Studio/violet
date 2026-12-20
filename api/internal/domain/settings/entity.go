// Package settings 提供站点设置的领域模型。
//
// 站点设置以 key-value 表存储，本包定义配置读模型与更新入参，
// 并通过 SettingsStore 端口解耦基础设施实现。
package settings

import (
	"context"
	"encoding/json"
	"strconv"

	"violet-api/internal/domain/shared"
)

const (
	DefaultHomeFootprintAggregationDays = 7
	MinHomeFootprintAggregationDays     = 1
	MaxHomeFootprintAggregationDays     = 31
	// MaxOverviewViewGoal 是浏览器 JSON number 可精确往返的最大整数。
	MaxOverviewViewGoal = 1<<53 - 1
	// OverviewViewGoalKey 是后台基础设置与概览统计共用的站点配置键。
	OverviewViewGoalKey = "overview_view_goal"
)

// SettingsUpdated 站点配置已更新事件
//
// 配置以 key-value 存储无聚合根，事件由应用层在批量写入后构造发布。
// ChangedKeys 为本次实际变更的配置键列表（不含敏感值如 github_token/llm_api_key）。
type SettingsUpdated struct {
	shared.BaseEvent
	// ChangedKeys 本次变更的配置键
	ChangedKeys []string
}

// NewSettingsUpdated 构造配置更新事件
func NewSettingsUpdated(changedKeys []string) SettingsUpdated {
	return SettingsUpdated{
		BaseEvent:   shared.NewBaseEvent("settings.updated", shared.ID{}),
		ChangedKeys: changedKeys,
	}
}

// SiteSettings 站点配置读模型（聚合全部配置项）
type SiteSettings struct {
	// SiteName 站点名称
	SiteName string `json:"site_name"`
	// SiteURL 站点公开访问根 URL（用于生成绝对链接与 SEO canonical）
	SiteURL string `json:"site_url"`
	// PostsPerPage 列表页每页文章数（fromMap 默认 10）
	PostsPerPage int `json:"posts_per_page"`
	// OverviewViewGoal 是后台概览的累计浏览量目标；未配置或禁用时为 nil。
	OverviewViewGoal *int64 `json:"overview_view_goal"`
	// HomeFootprintEnabled 是否在公开首页显示发布足迹（未配置默认启用）
	HomeFootprintEnabled bool `json:"home_footprint_enabled"`
	// HomeFootprintAggregationDays 单个足迹节点聚合的连续天数，范围 1–31（未配置默认 7）
	HomeFootprintAggregationDays int `json:"home_footprint_aggregation_days"`
	// CommentsEnabled 是否全局开启评论
	CommentsEnabled bool `json:"comments_enabled"`
	// CommentsModeration 评论是否需人工审核后才公开
	CommentsModeration bool `json:"comments_moderation"`
	// GoogleLoginEnabled 是否启用 Google OAuth 登录（parseBoolDefaultTrue，未配置默认启用）
	GoogleLoginEnabled bool `json:"google_login_enabled"`
	// GithubLoginEnabled 是否启用 GitHub OAuth 登录（parseBoolDefaultTrue，未配置默认启用）
	GithubLoginEnabled bool `json:"github_login_enabled"`
	// RegistrationInviteOnly 仅限邀请注册（未配置默认关闭）；开启后新账号必须持有有效邀请链接。
	RegistrationInviteOnly bool `json:"registration_invite_only"`
	// GitHubUsername 站长 GitHub 用户名（releases 区块默认 owner、社交展示）
	GitHubUsername string `json:"github_username"`
	// GitHubToken GitHub 访问令牌（拉取 releases / OAuth 用，属敏感配置）
	GitHubToken string `json:"github_token"`
	// TechStack 站点技术栈描述
	TechStack string `json:"tech_stack"`
	// Bio 站长简介
	Bio string `json:"bio"`
	// FooterText 页脚文案
	FooterText string `json:"footer_text"`
	// ICPNumber 工信部 ICP 备案号（空串表示前台页脚不显示）
	ICPNumber string `json:"icp_number"`
	// PoliceBeian 公安联网备案号（空串表示前台页脚不显示）
	PoliceBeian string `json:"police_beian"`
	// AboutConfig 关于页区块版面配置（{sections:[{id,enabled,order,params}]}）。
	// 存储层为 JSON 字符串（site_settings key-value 表）；API 边界用 json.RawMessage
	// 使其序列化为原生 JSON 对象（空配置序列化为 null），前端无需二次 parse。
	AboutConfig json.RawMessage `json:"about_config"`
	// 关于博主（A 线）内容字段：头像/标语/名片/技能/社交矩阵

	// AvatarURL 关于页博主头像 URL
	AvatarURL string `json:"avatar_url"`
	// Tagline 博主标语/一句话介绍
	Tagline string `json:"tagline"`
	// ProfileRole 博主职业角色（如「后端工程师」）
	ProfileRole string `json:"profile_role"`
	// ProfileLocation 博主所在地
	ProfileLocation string `json:"profile_location"`
	// AvailableFor 求职/合作意向文案（如「开放工作机会」）
	AvailableFor string `json:"available_for"`
	// SkillsStrong 精通技能列表
	SkillsStrong string `json:"skills_strong"`
	// SkillsLearning 正在学习技能列表
	SkillsLearning string `json:"skills_learning"`
	// SkillsInterests 兴趣方向列表
	SkillsInterests string `json:"skills_interests"`
	// SocialTwitter Twitter 社交链接
	SocialTwitter string `json:"social_twitter"`
	// SocialMastodon Mastodon 社交链接
	SocialMastodon string `json:"social_mastodon"`
	// SocialEmail 公开联系邮箱
	SocialEmail string `json:"social_email"`
	// SocialRss RSS 订阅地址
	SocialRss string `json:"social_rss"`
	// SocialBilibili Bilibili 主页链接
	SocialBilibili string `json:"social_bilibili"`
	// ReleasesRepo 更新日志区块读取的 GitHub 仓库名（owner/repo 或 repo，配合 github_username）
	ReleasesRepo string `json:"releases_repo"`
	// LLM 配置（OpenAI 协议兼容端点，覆盖 OpenAI/DeepSeek/Moonshot/通义/智谱/Ollama/vLLM）

	// LLMAPIKey LLM API 密钥（属敏感配置）
	LLMAPIKey string `json:"llm_api_key"`
	// LLMAPIURL LLM API 端点 URL（OpenAI 协议兼容）
	LLMAPIURL string `json:"llm_api_url"`
	// LLMModel 默认调用的模型名
	LLMModel string `json:"llm_model"`
	// LLMProtocol LLM 协议标识（区分 OpenAI/DeepSeek 等厂商协议变体）
	LLMProtocol string `json:"llm_protocol"`
	// CustomEmojiMaxPerUser 单用户自定义表情份额上限（自传+收藏合计，0 表示未配置，
	// 消费方 fallback 到 env config）
	CustomEmojiMaxPerUser int `json:"custom_emoji_max_per_user"`
}

// UpdateInput 更新入参（指针字段表部分更新，nil 不更新）
type UpdateInput struct {
	// SiteName 站点名称（nil 不更新）
	SiteName *string
	// SiteURL 站点公开访问根 URL（nil 不更新）
	SiteURL *string
	// PostsPerPage 列表页每页文章数（nil 不更新）
	PostsPerPage *int
	// OverviewViewGoal 为 nil 时不更新，0 清除目标。
	OverviewViewGoal *int64
	// HomeFootprintEnabled 是否显示首页发布足迹（nil 不更新）
	HomeFootprintEnabled *bool
	// HomeFootprintAggregationDays 单个足迹节点聚合的连续天数（nil 不更新）
	HomeFootprintAggregationDays *int
	// CommentsEnabled 是否开启评论（nil 不更新）
	CommentsEnabled *bool
	// CommentsModeration 评论是否需审核（nil 不更新）
	CommentsModeration *bool
	// GoogleLoginEnabled 是否启用 Google 登录（nil 不更新）
	GoogleLoginEnabled *bool
	// GithubLoginEnabled 是否启用 GitHub 登录（nil 不更新）
	GithubLoginEnabled *bool
	// RegistrationInviteOnly 是否仅限邀请注册（nil 不更新）
	RegistrationInviteOnly *bool
	// GitHubUsername 站长 GitHub 用户名（nil 不更新）
	GitHubUsername *string
	// GitHubToken GitHub 访问令牌（nil 不更新）
	GitHubToken *string
	// TechStack 技术栈描述（nil 不更新）
	TechStack *string
	// Bio 站长简介（nil 不更新）
	Bio *string
	// FooterText 页脚文案（nil 不更新）
	FooterText *string
	// ICPNumber 工信部 ICP 备案号（nil 不更新；空串清除展示）
	ICPNumber *string
	// PoliceBeian 公安联网备案号（nil 不更新；空串清除展示）
	PoliceBeian *string
	// AboutConfig 关于页区块版面配置（nil 不更新；空 RawMessage 清空配置）
	AboutConfig *json.RawMessage
	// 关于博主（A 线）内容字段（nil 不更新）

	// AvatarURL 博主头像 URL（nil 不更新）
	AvatarURL *string
	// Tagline 博主标语（nil 不更新）
	Tagline *string
	// ProfileRole 博主职业角色（nil 不更新）
	ProfileRole *string
	// ProfileLocation 博主所在地（nil 不更新）
	ProfileLocation *string
	// AvailableFor 求职/合作意向文案（nil 不更新）
	AvailableFor *string
	// SkillsStrong 精通技能列表（nil 不更新）
	SkillsStrong *string
	// SkillsLearning 正在学习技能列表（nil 不更新）
	SkillsLearning *string
	// SkillsInterests 兴趣方向列表（nil 不更新）
	SkillsInterests *string
	// SocialTwitter Twitter 链接（nil 不更新）
	SocialTwitter *string
	// SocialMastodon Mastodon 链接（nil 不更新）
	SocialMastodon *string
	// SocialEmail 公开联系邮箱（nil 不更新）
	SocialEmail *string
	// SocialRss RSS 订阅地址（nil 不更新）
	SocialRss *string
	// SocialBilibili Bilibili 主页链接（nil 不更新）
	SocialBilibili *string
	// ReleasesRepo 更新日志区块的 GitHub 仓库名（nil 不更新）
	ReleasesRepo *string
	// LLM 配置（OpenAI 协议兼容端点，nil 不更新）

	// LLMAPIKey LLM API 密钥（nil 不更新）
	LLMAPIKey *string
	// LLMAPIURL LLM API 端点 URL（nil 不更新）
	LLMAPIURL *string
	// LLMModel 默认模型名（nil 不更新）
	LLMModel *string
	// LLMProtocol LLM 协议标识（nil 不更新）
	LLMProtocol *string
	// CustomEmojiMaxPerUser 单用户自定义表情份额上限（nil 不更新）
	CustomEmojiMaxPerUser *int
}

// SettingsStore 站点配置存储端口（infrastructure 层实现）
type SettingsStore interface {
	// GetAll 读取全部配置键值对
	GetAll(ctx context.Context) (map[string]string, error)
	// Upsert 写入或更新单个配置
	Upsert(ctx context.Context, key, value string) error
	// UpsertMany 批量写入或更新多个配置（单事务，原子）
	UpsertMany(ctx context.Context, kvs map[string]string) error
}

// MergeFrom 从键值对还原配置读模型
func (s SiteSettings) MergeFrom(m map[string]string) SiteSettings {
	return fromMap(m)
}

// 从 map 还原配置读模型
func fromMap(m map[string]string) SiteSettings {
	s := SiteSettings{
		PostsPerPage:                 10,
		HomeFootprintEnabled:         true,
		HomeFootprintAggregationDays: DefaultHomeFootprintAggregationDays,
	}
	s.SiteName = m["site_name"]
	s.SiteURL = m["site_url"]
	if v, ok := parseInt(m["posts_per_page"]); ok {
		s.PostsPerPage = v
	}
	if raw := m[OverviewViewGoalKey]; raw != "" {
		if v, err := strconv.ParseInt(raw, 10, 64); err == nil && v > 0 && v <= MaxOverviewViewGoal {
			s.OverviewViewGoal = &v
		}
	}
	s.HomeFootprintEnabled = parseBoolDefaultTrue(m["home_footprint_enabled"])
	if v, ok := parseInt(m["home_footprint_aggregation_days"]); ok &&
		v >= MinHomeFootprintAggregationDays && v <= MaxHomeFootprintAggregationDays {
		s.HomeFootprintAggregationDays = v
	}
	s.CommentsEnabled = m["comments_enabled"] == "true"
	s.CommentsModeration = m["comments_moderation"] == "true"
	s.GoogleLoginEnabled = parseBoolDefaultTrue(m["google_login_enabled"])
	s.GithubLoginEnabled = parseBoolDefaultTrue(m["github_login_enabled"])
	s.RegistrationInviteOnly = m["registration_invite_only"] == "true"
	s.GitHubUsername = m["github_username"]
	s.GitHubToken = m["github_token"]
	s.TechStack = m["tech_stack"]
	s.Bio = m["bio"]
	s.FooterText = m["footer_text"]
	s.ICPNumber = m["icp_number"]
	s.PoliceBeian = m["police_beian"]
	if raw := m["about_config"]; raw != "" {
		s.AboutConfig = json.RawMessage(raw)
	}
	// 关于博主（A 线）内容字段
	s.AvatarURL = m["avatar_url"]
	s.Tagline = m["tagline"]
	s.ProfileRole = m["profile_role"]
	s.ProfileLocation = m["profile_location"]
	s.AvailableFor = m["available_for"]
	s.SkillsStrong = m["skills_strong"]
	s.SkillsLearning = m["skills_learning"]
	s.SkillsInterests = m["skills_interests"]
	s.SocialTwitter = m["social_twitter"]
	s.SocialMastodon = m["social_mastodon"]
	s.SocialEmail = m["social_email"]
	s.SocialRss = m["social_rss"]
	s.SocialBilibili = m["social_bilibili"]
	s.ReleasesRepo = m["releases_repo"]
	s.LLMAPIKey = m["llm_api_key"]
	s.LLMAPIURL = m["llm_api_url"]
	s.LLMModel = m["llm_model"]
	s.LLMProtocol = m["llm_protocol"]
	// CustomEmojiMaxPerUser 为 0 表示未配置，消费方 fallback 到 env config
	// （见 application/customemoji.Service 的份额校验）。
	if v, ok := parseInt(m["custom_emoji_max_per_user"]); ok {
		s.CustomEmojiMaxPerUser = v
	}
	return s
}

// parseBoolDefaultTrue 解析布尔配置，未设置时默认启用。
// 键存在时按 "true"/"false" 解析；键不存在时返回 true，保证升级后已有功能不中断。
func parseBoolDefaultTrue(v string) bool {
	return v == "" || v == "true"
}

func parseInt(s string) (int, bool) {
	if s == "" {
		return 0, false
	}
	n := 0
	for _, c := range s {
		if c < '0' || c > '9' {
			return 0, false
		}
		n = n*10 + int(c-'0')
	}
	return n, true
}

// ErrInvalidSetting 无效配置
var ErrInvalidSetting = shared.BadRequest("无效的站点配置")

// ErrOAuthProviderDisabled OAuth 登录方式已被管理员禁用
var ErrOAuthProviderDisabled = shared.BadRequest("该登录方式已禁用")

// ErrOAuthNotConfigured OAuth 登录方式已开启但凭据未配置/不完整。
// 与 Disabled 区分：开关在管理端，凭据在环境/后台凭据写入，两者独立。
var ErrOAuthNotConfigured = shared.BadRequest("该登录方式未配置凭据，请在后台完成配置")
