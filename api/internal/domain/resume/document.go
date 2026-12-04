// Package resume 定义多用户简历聚合、结构化文档契约与服务端隐私脱敏规则。
//
// 本包处于领域层，零框架依赖（不引入 GORM / HTTP / Redis）。
// 简历采用工作稿（Draft）与发布版（Published）分离模型：修改草稿不影响对外公开内容，
// 服务端脱敏（ApplyPrivacyMask）保证被隐藏字段不会离开后端边界。
package resume

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"violet-api/internal/domain/shared"
)

const (
	// CurrentSchemaVersion 当前结构化简历文档 Schema 版本号。
	CurrentSchemaVersion = 1
	// DefaultLocale 新建简历默认语言代码。
	DefaultLocale = "zh-CN"
	// DefaultTemplateID 首期默认 A4 排版模板标识。
	DefaultTemplateID = "classic-mono"
	// DefaultMaxPerUser 单用户默认最多创建的简历份数（未配置站点值时兜底）。
	DefaultMaxPerUser = 10
	// MaxAllowedQuota 后台可配置的单用户最大简历配额上限。
	MaxAllowedQuota = 100
	// MaxRevisionsPerResume 每份简历最多保留的历史发布快照数。
	MaxRevisionsPerResume = 20

	// MaxTitleLength 简历标题最大字符数。
	MaxTitleLength = 120
	// MaxSections 单份简历最多包含的区块数。
	MaxSections = 16
	// MaxItemsPerSection 单个区块最多包含的条目数。
	MaxItemsPerSection = 30
	// MaxLinksPerBasics 基本信息最多包含的社交/作品链接数。
	MaxLinksPerBasics = 10
	// MaxPersonalInfoItems 个人信息自定义键值最多条数。
	MaxPersonalInfoItems = 12
	// MaxRolesPerItem 单家公司最多包含的职位数。
	MaxRolesPerItem = 12
	// MaxSubProjectsPerEntry 单条经历/职位下最多包含的子项目数。
	MaxSubProjectsPerEntry = 10
	// MaxBulletsPerEntry 单条经历/职位/子项目最多包含的要点数。
	MaxBulletsPerEntry = 30
	// MaxLinksPerItem 单条项目/经历最多包含的带类型链接数。
	MaxLinksPerItem = 10
	// MaxTagsPerItem 单条经历最多包含的技能/标签数。
	MaxTagsPerItem = 20
	// MaxMarkdownRunes 单个 Markdown 描述字段最大字符数。
	MaxMarkdownRunes = 4000
	// MaxDocumentBytes 整份文档序列化 JSON 的硬体量上限（防 DoS 与渲染器 OOM）。
	MaxDocumentBytes = 128 * 1024
)

// SectionType 简历区块类型受控枚举。
type SectionType string

const (
	SectionExperience     SectionType = "experience"
	SectionProjects       SectionType = "projects"
	SectionEducation      SectionType = "education"
	SectionSkills         SectionType = "skills"
	SectionAwards         SectionType = "awards"
	SectionPublications   SectionType = "publications"
	SectionCertifications SectionType = "certifications"
	SectionLanguages      SectionType = "languages"
	SectionResearch       SectionType = "research"
	SectionPortfolio      SectionType = "portfolio"
	SectionCustom         SectionType = "custom"
)

var allowedSectionTypes = map[SectionType]bool{
	SectionExperience:     true,
	SectionProjects:       true,
	SectionEducation:      true,
	SectionSkills:         true,
	SectionAwards:         true,
	SectionPublications:   true,
	SectionCertifications: true,
	SectionLanguages:      true,
	SectionResearch:       true,
	SectionPortfolio:      true,
	SectionCustom:         true,
}

// BulletKind 经历/项目要点的语义类型。
type BulletKind string

const (
	BulletDo   BulletKind = "do"
	BulletRes  BulletKind = "res"
	BulletBg   BulletKind = "bg"
	BulletHard BulletKind = "hard"
	BulletSol  BulletKind = "sol"
)

var allowedBulletKinds = map[BulletKind]bool{
	BulletDo:   true,
	BulletRes:  true,
	BulletBg:   true,
	BulletHard: true,
	BulletSol:  true,
}

// TypedLinkKind 项目/经历证据链接的分类标识。
type TypedLinkKind string

const (
	LinkKindRepo    TypedLinkKind = "repo"
	LinkKindLive    TypedLinkKind = "live"
	LinkKindDemo    TypedLinkKind = "demo"
	LinkKindDoc     TypedLinkKind = "doc"
	LinkKindArticle TypedLinkKind = "article"
	LinkKindVideo   TypedLinkKind = "video"
	LinkKindStore   TypedLinkKind = "store"
	LinkKindOther   TypedLinkKind = "other"
)

var allowedLinkKinds = map[TypedLinkKind]bool{
	LinkKindRepo:    true,
	LinkKindLive:    true,
	LinkKindDemo:    true,
	LinkKindDoc:     true,
	LinkKindArticle: true,
	LinkKindVideo:   true,
	LinkKindStore:   true,
	LinkKindOther:   true,
}

var allowedTemplates = map[string]bool{
	"classic-mono":    true,
	"editorial-split": true,
	"compact-ats":     true,
	"airy-grid":       true,
	"timeline":        true,
	"soft-band":       true,
	"serif-center":    true,
}

var allowedFontScales = map[string]bool{
	"compact": true,
	"normal":  true,
	"relaxed": true,
}

var allowedPaperSizes = map[string]bool{
	"A4":     true,
	"Letter": true,
}

var (
	htmlTagPattern        = regexp.MustCompile(`(?i)<\s*/?\s*[a-z][a-z0-9-]*(\s[^>]*)?>`)
	markdownImagePattern  = regexp.MustCompile(`!\[[^\]]*\]\([^)]+\)`)
	markdownLinkPattern   = regexp.MustCompile(`\[[^\]]*\]\(([^)]+)\)`)
	markdownTableSepRegex = regexp.MustCompile(`(?m)^\s*\|?\s*:?-{3,}:?\s*\|`)
	accentColorPattern    = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	localePattern         = regexp.MustCompile(`^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$`)
)

// ThemeConfig 简历排版主题配置值对象。
type ThemeConfig struct {
	// AccentColor 强调色十六进制值（如 #2f5d8a），空串走模板默认色。
	AccentColor string `json:"accent_color"`
	// FontScale 字号档位：compact / normal / relaxed。
	FontScale string `json:"font_scale"`
	// PaperSize 导出纸张规格：A4 / Letter。
	PaperSize string `json:"paper_size"`
	// PageMarginMM 页边距（毫米），范围 8–24。
	PageMarginMM int `json:"page_margin_mm"`
}

// DefaultThemeConfig 返回默认排版主题配置。
func DefaultThemeConfig() ThemeConfig {
	return ThemeConfig{
		AccentColor:  "#2f5d8a",
		FontScale:    "normal",
		PaperSize:    "A4",
		PageMarginMM: 14,
	}
}

// NormalizeAndValidate 规范化并校验主题配置。
func (t ThemeConfig) NormalizeAndValidate() (ThemeConfig, error) {
	out := t
	out.AccentColor = strings.TrimSpace(out.AccentColor)
	if out.AccentColor == "" {
		out.AccentColor = "#2f5d8a"
	}
	if !accentColorPattern.MatchString(out.AccentColor) {
		return ThemeConfig{}, shared.Validation("主题强调色必须是 6 位十六进制色值（如 #2f5d8a）")
	}
	out.FontScale = strings.TrimSpace(out.FontScale)
	if out.FontScale == "" {
		out.FontScale = "normal"
	}
	if !allowedFontScales[out.FontScale] {
		return ThemeConfig{}, shared.Validation("字号档位仅支持 compact、normal 或 relaxed")
	}
	out.PaperSize = strings.TrimSpace(out.PaperSize)
	if out.PaperSize == "" {
		out.PaperSize = "A4"
	}
	if !allowedPaperSizes[out.PaperSize] {
		return ThemeConfig{}, shared.Validation("纸张规格仅支持 A4 或 Letter")
	}
	if out.PageMarginMM == 0 {
		out.PageMarginMM = 14
	}
	if out.PageMarginMM < 8 || out.PageMarginMM > 24 {
		return ThemeConfig{}, shared.Validation("页边距需在 8 到 24 毫米之间")
	}
	return out, nil
}

// Link 简历头部的外部链接值对象（GitHub / 个人主页 / 作品集等）。
type Link struct {
	// ID 条目稳定标识，用于前端拖拽与 diff。
	ID string `json:"id"`
	// Label 链接显示名称（如 GitHub）。
	Label string `json:"label"`
	// URL 目标链接，仅允许 http/https/mailto。
	URL string `json:"url"`
}

// KeyValueItem 个人信息自定义键值项（如 性别 / 出生年月 / 籍贯），默认不对公开页展示。
type KeyValueItem struct {
	// ID 键值项稳定标识。
	ID string `json:"id"`
	// Label 字段名称（如「出生」「籍贯」）。
	Label string `json:"label"`
	// Value 字段内容。
	Value string `json:"value"`
}

// JobIntent 独立的求职意向值对象，其中期望薪资默认在公开页脱敏隐藏。
type JobIntent struct {
	// Role 期望岗位名称。
	Role string `json:"role,omitempty"`
	// City 期望工作城市。
	City string `json:"city,omitempty"`
	// Salary 期望薪资（公开主简历默认脱敏隐藏，可按私密链接单独放开）。
	Salary string `json:"salary,omitempty"`
	// Availability 到岗时间（如「在职 · 一个月内」）。
	Availability string `json:"availability,omitempty"`
	// WorkType 工作形式（如「全职 · 可混合办公」）。
	WorkType string `json:"work_type,omitempty"`
}

// IsEmpty 判断求职意向所有字段是否均为空。
func (j *JobIntent) IsEmpty() bool {
	if j == nil {
		return true
	}
	return j.Role == "" && j.City == "" && j.Salary == "" && j.Availability == "" && j.WorkType == ""
}

// Bullet 经历或项目内的单条结构化要点，支持类型标签与按条隐藏/挑选。
type Bullet struct {
	// ID 要点稳定标识（供 PrivacyMask.HiddenBulletIDs 引用）。
	ID string `json:"id"`
	// Kind 要点语义类型：do（做法）/ res（结果）/ bg（背景）/ hard（难点）/ sol（方案）。
	Kind BulletKind `json:"kind"`
	// Text 要点正文（安全 Markdown 子集）。
	Text string `json:"text"`
	// Hidden 为 true 时在公开页、分享页与 PDF 中省略；零值 false 表示显示。
	Hidden bool `json:"hidden,omitempty"`
}

// TypedLink 项目或经历附带的分类链接值对象。
type TypedLink struct {
	// ID 链接稳定标识。
	ID string `json:"id"`
	// Kind 链接类型：repo / live / demo / doc / article / video / store / other。
	Kind TypedLinkKind `json:"kind"`
	// Label 链接显示名称。
	Label string `json:"label"`
	// URL 目标链接（IsPrivate 为 true 时对外隐藏真实地址）。
	URL string `json:"url,omitempty"`
	// IsPrivate 标记为私有仓库或内网地址，对外只显示类型与名称而不暴露 URL。
	IsPrivate bool `json:"is_private,omitempty"`
}

// SubProject 工作职位下的子项目结构。
type SubProject struct {
	// ID 子项目稳定标识。
	ID string `json:"id"`
	// Title 子项目名称。
	Title string `json:"title"`
	// Subtitle 子项目角色与团队规模（如「技术负责人 · 3 人」）。
	Subtitle string `json:"subtitle,omitempty"`
	// StartDate 开始时间。
	StartDate string `json:"start_date,omitempty"`
	// EndDate 结束时间；IsCurrent 为 true 时留空。
	EndDate string `json:"end_date,omitempty"`
	// IsCurrent 是否至今仍在进行。
	IsCurrent bool `json:"is_current,omitempty"`
	// Bullets 子项目要点列表。
	Bullets []Bullet `json:"bullets,omitempty"`
	// Hidden 为 true 时对外隐藏该子项目。
	Hidden bool `json:"hidden,omitempty"`
}

// ExperienceRole 同一家公司下的单个职位记录（用于表达晋升、转岗等嵌套经历）。
type ExperienceRole struct {
	// ID 职位稳定标识。
	ID string `json:"id"`
	// Title 职位名称（如「高级后端工程师」）。
	Title string `json:"title"`
	// Department 所属部门或小组（如「支付中台 · 对账组」）。
	Department string `json:"department,omitempty"`
	// EmploymentType 雇佣类型（如「全职」「实习」「兼职」「外包」）。
	EmploymentType string `json:"employment_type,omitempty"`
	// Location 办公地点。
	Location string `json:"location,omitempty"`
	// TeamInfo 团队规模或汇报对象说明（如「带 4 人」「2024 年 4 月晋升」）。
	TeamInfo string `json:"team_info,omitempty"`
	// StartDate 起始时间。
	StartDate string `json:"start_date,omitempty"`
	// EndDate 结束时间；IsCurrent 为 true 时留空。
	EndDate string `json:"end_date,omitempty"`
	// IsCurrent 是否在职至今。
	IsCurrent bool `json:"is_current,omitempty"`
	// SummaryMD 一句话职责概述（安全 Markdown 子集）。
	SummaryMD string `json:"summary_md,omitempty"`
	// Bullets 该职位的结构化要点列表。
	Bullets []Bullet `json:"bullets,omitempty"`
	// SubProjects 挂在该职位下的子项目列表。
	SubProjects []SubProject `json:"sub_projects,omitempty"`
	// Tags 该职位使用的技术栈/技能关键词。
	Tags []string `json:"tags,omitempty"`
	// Hidden 为 true 时对外隐藏该职位。
	Hidden bool `json:"hidden,omitempty"`
}

// Basics 简历头部个人信息值对象。
type Basics struct {
	// Name 姓名或对外署名（发布前必填）。
	Name string `json:"name"`
	// EnglishName 英文名或拼音署名（可选）。
	EnglishName string `json:"english_name,omitempty"`
	// Headline 一句话职业定位或头衔。
	Headline string `json:"headline"`
	// AvatarMediaID 本站媒体库素材 ID（可选）。
	AvatarMediaID string `json:"avatar_media_id,omitempty"`
	// AvatarURL 头像地址，仅允许本站相对上传路径（/uploads/...）或空串。
	AvatarURL string `json:"avatar_url,omitempty"`
	// Email 联系邮箱。
	Email string `json:"email"`
	// Phone 联系电话（公开主简历默认脱敏隐藏）。
	Phone string `json:"phone"`
	// Wechat 微信号（公开主简历默认脱敏隐藏）。
	Wechat string `json:"wechat,omitempty"`
	// Location 所在城市或工作地点偏好。
	Location string `json:"location"`
	// Website 个人网站 URL。
	Website string `json:"website"`
	// Links 有序外部链接列表。
	Links []Link `json:"links"`
	// PersonalInfo 自定义个人信息键值列表（默认不对公开页展示）。
	PersonalInfo []KeyValueItem `json:"personal_info,omitempty"`
	// Intent 独立求职意向块（可选，期望薪资默认隐藏）。
	Intent *JobIntent `json:"intent,omitempty"`
	// SummaryMD 个人简介（安全 Markdown 子集）。
	SummaryMD string `json:"summary_md"`
}

// SectionItem 简历区块内的单条经历、项目、教育、技能分组或成果条目。
type SectionItem struct {
	// ID 条目稳定标识。
	ID string `json:"id"`
	// Visible 为 false 时在公开页、分享页与 PDF 中省略。
	Visible bool `json:"visible"`
	// Title 主标题（公司/学校/项目名/技能分组/语言/荣誉名）。
	Title string `json:"title"`
	// PublicAlias 对外代称（如「某头部支付公司」），启用 AliasOrg 脱敏时替换 Title。
	PublicAlias string `json:"public_alias,omitempty"`
	// OrgNote 机构补充说明（如「金融科技 · 约 2,000 人」）。
	OrgNote string `json:"org_note,omitempty"`
	// Subtitle 副标题（职位/专业与学历/项目性质与角色/颁发机构）。
	Subtitle string `json:"subtitle"`
	// EmploymentType 雇佣或参与性质（全职/实习/兼职/外包/开源等）。
	EmploymentType string `json:"employment_type,omitempty"`
	// TeamInfo 团队规模或一句话说明。
	TeamInfo string `json:"team_info,omitempty"`
	// Metrics 项目量化指标/亮点（如「★ 1.2k · 月下载 8,000+」）。
	Metrics string `json:"metrics,omitempty"`
	// Location 地点（可选）。
	Location string `json:"location,omitempty"`
	// URL 相关链接（项目主页/仓库/论文链接，可选）。
	URL string `json:"url,omitempty"`
	// StartDate 起止时间字符串（如 2023.04）。
	StartDate string `json:"start_date,omitempty"`
	// EndDate 结束时间字符串；IsCurrent 为 true 时留空。
	EndDate string `json:"end_date,omitempty"`
	// IsCurrent 是否至今仍在进行。
	IsCurrent bool `json:"is_current,omitempty"`
	// DescriptionMD 详细描述（安全 Markdown 子集；与结构化 Bullets 兼容共存）。
	DescriptionMD string `json:"description_md"`
	// Bullets 结构化要点列表（带类型标签与单条显隐控制）。
	Bullets []Bullet `json:"bullets,omitempty"`
	// Roles 同一机构下的多职位列表（主要用于工作经历的晋升/转岗结构）。
	Roles []ExperienceRole `json:"roles,omitempty"`
	// SubProjects 条目下的子项目列表（单职位或项目条目可选使用）。
	SubProjects []SubProject `json:"sub_projects,omitempty"`
	// Links 带类型的多链接列表（仓库/线上/演示/文档等）。
	Links []TypedLink `json:"links,omitempty"`
	// Tags 技能关键词或技术栈标签列表。
	Tags []string `json:"tags"`
	// SourceProjectID 快照导入自站内项目时的来源项目 ID（可选）。
	SourceProjectID string `json:"source_project_id,omitempty"`
	// SourceRepo 快照导入自 GitHub 时的 owner/repo 标识（可选）。
	SourceRepo string `json:"source_repo,omitempty"`
	// SourceSyncedAt 最近一次同步来源快照的 RFC3339 时间戳（可选）。
	SourceSyncedAt string `json:"source_synced_at,omitempty"`
}

// Section 简历的单个有序区块。
type Section struct {
	// ID 区块稳定标识（同时供 PrivacyMask.HiddenSectionIDs 引用）。
	ID string `json:"id"`
	// Type 区块语义类型（experience / projects / education / skills / awards / publications / certifications / languages / research / portfolio / custom）。
	Type SectionType `json:"type"`
	// Title 区块显示标题。
	Title string `json:"title"`
	// Visible 为 false 时对外不展示整个区块。
	Visible bool `json:"visible"`
	// Items 区块内有序条目列表。
	Items []SectionItem `json:"items"`
}

// Document 强 Schema 版本化的完整简历内容值对象。
type Document struct {
	// SchemaVersion 结构版本号，当前固定为 1。
	SchemaVersion int `json:"schema_version"`
	// Basics 个人信息头部。
	Basics Basics `json:"basics"`
	// Sections 有序区块数组。
	Sections []Section `json:"sections"`
}

// DefaultDocument 返回一份预置标准空区块的初始工作稿。
func DefaultDocument(locale string) Document {
	if strings.HasPrefix(strings.ToLower(locale), "en") {
		return Document{
			SchemaVersion: CurrentSchemaVersion,
			Basics:        Basics{Links: []Link{}},
			Sections: []Section{
				{ID: "sec-experience", Type: SectionExperience, Title: "Experience", Visible: true, Items: []SectionItem{}},
				{ID: "sec-projects", Type: SectionProjects, Title: "Projects", Visible: true, Items: []SectionItem{}},
				{ID: "sec-education", Type: SectionEducation, Title: "Education", Visible: true, Items: []SectionItem{}},
				{ID: "sec-skills", Type: SectionSkills, Title: "Skills", Visible: true, Items: []SectionItem{}},
			},
		}
	}
	return Document{
		SchemaVersion: CurrentSchemaVersion,
		Basics:        Basics{Links: []Link{}},
		Sections: []Section{
			{ID: "sec-experience", Type: SectionExperience, Title: "工作经历", Visible: true, Items: []SectionItem{}},
			{ID: "sec-projects", Type: SectionProjects, Title: "项目", Visible: true, Items: []SectionItem{}},
			{ID: "sec-education", Type: SectionEducation, Title: "教育", Visible: true, Items: []SectionItem{}},
			{ID: "sec-skills", Type: SectionSkills, Title: "技能", Visible: true, Items: []SectionItem{}},
		},
	}
}

// ValidateTemplateID 校验模板标识是否在允许集合内。
func ValidateTemplateID(templateID string) (string, error) {
	t := strings.TrimSpace(templateID)
	if t == "" {
		return DefaultTemplateID, nil
	}
	if !allowedTemplates[t] {
		return "", shared.Validation("不支持的简历模板类型")
	}
	return t, nil
}

// ValidateLocale 校验 BCP 47 风格语言代码。
func ValidateLocale(locale string) (string, error) {
	l := strings.TrimSpace(locale)
	if l == "" {
		return DefaultLocale, nil
	}
	if len(l) > 35 || !localePattern.MatchString(l) {
		return "", shared.Validation("语言代码格式无效（示例：zh-CN、en-US）")
	}
	return l, nil
}

// IsAllowedAvatarURL 校验头像路径是否为安全的本站相对上传路径。
func IsAllowedAvatarURL(raw string) bool {
	return isAllowedAvatarURL(raw)
}

// NormalizeAndValidate 校验并规范化整份简历结构化文档。
func (d Document) NormalizeAndValidate() (Document, error) {
	out := d
	if out.SchemaVersion == 0 {
		out.SchemaVersion = CurrentSchemaVersion
	}
	if out.SchemaVersion != CurrentSchemaVersion {
		return Document{}, shared.Validation(fmt.Sprintf("不支持的简历文档版本 schema_version=%d", out.SchemaVersion))
	}

	out.Basics.Name = strings.TrimSpace(out.Basics.Name)
	out.Basics.EnglishName = strings.TrimSpace(out.Basics.EnglishName)
	out.Basics.Headline = strings.TrimSpace(out.Basics.Headline)
	out.Basics.Email = strings.TrimSpace(out.Basics.Email)
	out.Basics.Phone = strings.TrimSpace(out.Basics.Phone)
	out.Basics.Wechat = strings.TrimSpace(out.Basics.Wechat)
	out.Basics.Location = strings.TrimSpace(out.Basics.Location)
	out.Basics.Website = strings.TrimSpace(out.Basics.Website)
	out.Basics.AvatarMediaID = strings.TrimSpace(out.Basics.AvatarMediaID)
	out.Basics.AvatarURL = strings.TrimSpace(out.Basics.AvatarURL)

	if utf8.RuneCountInString(out.Basics.Name) > 80 {
		return Document{}, shared.Validation("姓名长度不能超过 80 字符")
	}
	if utf8.RuneCountInString(out.Basics.EnglishName) > 80 {
		return Document{}, shared.Validation("英文名长度不能超过 80 字符")
	}
	if utf8.RuneCountInString(out.Basics.Headline) > 160 {
		return Document{}, shared.Validation("职业头衔长度不能超过 160 字符")
	}
	if utf8.RuneCountInString(out.Basics.Email) > 160 {
		return Document{}, shared.Validation("邮箱长度不能超过 160 字符")
	}
	if utf8.RuneCountInString(out.Basics.Phone) > 40 {
		return Document{}, shared.Validation("电话长度不能超过 40 字符")
	}
	if utf8.RuneCountInString(out.Basics.Wechat) > 64 {
		return Document{}, shared.Validation("微信号长度不能超过 64 字符")
	}
	if utf8.RuneCountInString(out.Basics.Location) > 100 {
		return Document{}, shared.Validation("所在地长度不能超过 100 字符")
	}
	if out.Basics.Website != "" {
		if err := validateSafeURL(out.Basics.Website); err != nil {
			return Document{}, shared.Validation("个人网站链接无效：" + err.Error())
		}
	}
	if out.Basics.AvatarURL != "" && !isAllowedAvatarURL(out.Basics.AvatarURL) {
		return Document{}, shared.Validation("头像仅支持使用本站已上传的媒体路径（/uploads/...）")
	}
	if err := validateSafeMarkdown(out.Basics.SummaryMD); err != nil {
		return Document{}, shared.Validation("个人简介包含不允许的内容：" + err.Error())
	}

	if len(out.Basics.Links) > MaxLinksPerBasics {
		return Document{}, shared.Validation(fmt.Sprintf("个人链接最多包含 %d 条", MaxLinksPerBasics))
	}
	cleanLinks := make([]Link, 0, len(out.Basics.Links))
	for i, l := range out.Basics.Links {
		l.ID = strings.TrimSpace(l.ID)
		if l.ID == "" {
			l.ID = fmt.Sprintf("link-%d", i+1)
		}
		l.Label = strings.TrimSpace(l.Label)
		l.URL = strings.TrimSpace(l.URL)
		if utf8.RuneCountInString(l.Label) > 60 {
			return Document{}, shared.Validation("链接名称不能超过 60 字符")
		}
		if l.URL != "" {
			if err := validateSafeURL(l.URL); err != nil {
				return Document{}, shared.Validation("外部链接格式无效：" + err.Error())
			}
		}
		cleanLinks = append(cleanLinks, l)
	}
	out.Basics.Links = cleanLinks

	if len(out.Basics.PersonalInfo) > MaxPersonalInfoItems {
		return Document{}, shared.Validation(fmt.Sprintf("个人信息自定义项最多包含 %d 条", MaxPersonalInfoItems))
	}
	if len(out.Basics.PersonalInfo) > 0 {
		cleanPI := make([]KeyValueItem, 0, len(out.Basics.PersonalInfo))
		for i, kv := range out.Basics.PersonalInfo {
			kv.ID = strings.TrimSpace(kv.ID)
			if kv.ID == "" {
				kv.ID = fmt.Sprintf("pi-%d", i+1)
			}
			kv.Label = strings.TrimSpace(kv.Label)
			kv.Value = strings.TrimSpace(kv.Value)
			if utf8.RuneCountInString(kv.Label) > 40 {
				return Document{}, shared.Validation("个人信息名称不能超过 40 字符")
			}
			if utf8.RuneCountInString(kv.Value) > 120 {
				return Document{}, shared.Validation("个人信息内容不能超过 120 字符")
			}
			cleanPI = append(cleanPI, kv)
		}
		out.Basics.PersonalInfo = cleanPI
	}

	if out.Basics.Intent != nil {
		intent := JobIntent{
			Role:         strings.TrimSpace(out.Basics.Intent.Role),
			City:         strings.TrimSpace(out.Basics.Intent.City),
			Salary:       strings.TrimSpace(out.Basics.Intent.Salary),
			Availability: strings.TrimSpace(out.Basics.Intent.Availability),
			WorkType:     strings.TrimSpace(out.Basics.Intent.WorkType),
		}
		if utf8.RuneCountInString(intent.Role) > 120 ||
			utf8.RuneCountInString(intent.City) > 100 ||
			utf8.RuneCountInString(intent.Salary) > 80 ||
			utf8.RuneCountInString(intent.Availability) > 80 ||
			utf8.RuneCountInString(intent.WorkType) > 80 {
			return Document{}, shared.Validation("求职意向字段超出长度上限")
		}
		if intent.IsEmpty() {
			out.Basics.Intent = nil
		} else {
			out.Basics.Intent = &intent
		}
	}

	if len(out.Sections) > MaxSections {
		return Document{}, shared.Validation(fmt.Sprintf("简历区块数量不能超过 %d 个", MaxSections))
	}
	seenSectionIDs := make(map[string]bool, len(out.Sections))
	cleanSections := make([]Section, 0, len(out.Sections))
	for i, sec := range out.Sections {
		sec.ID = strings.TrimSpace(sec.ID)
		if sec.ID == "" {
			sec.ID = fmt.Sprintf("sec-%d", i+1)
		}
		if seenSectionIDs[sec.ID] {
			return Document{}, shared.Validation("简历区块 ID 重复：" + sec.ID)
		}
		seenSectionIDs[sec.ID] = true

		if !allowedSectionTypes[sec.Type] {
			return Document{}, shared.Validation("不支持的区块类型：" + string(sec.Type))
		}
		sec.Title = strings.TrimSpace(sec.Title)
		if utf8.RuneCountInString(sec.Title) > 80 {
			return Document{}, shared.Validation("区块标题长度不能超过 80 字符")
		}
		if len(sec.Items) > MaxItemsPerSection {
			return Document{}, shared.Validation(fmt.Sprintf("单个区块最多包含 %d 条记录", MaxItemsPerSection))
		}

		cleanItems := make([]SectionItem, 0, len(sec.Items))
		seenItemIDs := make(map[string]bool, len(sec.Items))
		for j, item := range sec.Items {
			cleanItem, err := normalizeSectionItem(item, sec.ID, j+1, seenItemIDs)
			if err != nil {
				return Document{}, err
			}
			cleanItems = append(cleanItems, cleanItem)
		}
		sec.Items = cleanItems
		cleanSections = append(cleanSections, sec)
	}
	out.Sections = cleanSections

	encoded, err := json.Marshal(out)
	if err != nil {
		return Document{}, shared.Internal("序列化简历文档失败", err)
	}
	if len(encoded) > MaxDocumentBytes {
		return Document{}, shared.Validation("简历文档体积超过 128KB 上限，请精简内容")
	}
	return out, nil
}

func normalizeSectionItem(item SectionItem, secID string, idx int, seenItemIDs map[string]bool) (SectionItem, error) {
	item.ID = strings.TrimSpace(item.ID)
	if item.ID == "" {
		item.ID = fmt.Sprintf("%s-item-%d", secID, idx)
	}
	if seenItemIDs[item.ID] {
		return SectionItem{}, shared.Validation("区块内条目 ID 重复：" + item.ID)
	}
	seenItemIDs[item.ID] = true

	item.Title = strings.TrimSpace(item.Title)
	item.PublicAlias = strings.TrimSpace(item.PublicAlias)
	item.OrgNote = strings.TrimSpace(item.OrgNote)
	item.Subtitle = strings.TrimSpace(item.Subtitle)
	item.EmploymentType = strings.TrimSpace(item.EmploymentType)
	item.TeamInfo = strings.TrimSpace(item.TeamInfo)
	item.Metrics = strings.TrimSpace(item.Metrics)
	item.Location = strings.TrimSpace(item.Location)
	item.URL = strings.TrimSpace(item.URL)
	item.StartDate = strings.TrimSpace(item.StartDate)
	item.EndDate = strings.TrimSpace(item.EndDate)
	if item.IsCurrent {
		item.EndDate = ""
	}
	if utf8.RuneCountInString(item.Title) > 160 {
		return SectionItem{}, shared.Validation("条目标题长度不能超过 160 字符")
	}
	if utf8.RuneCountInString(item.PublicAlias) > 120 {
		return SectionItem{}, shared.Validation("对外代称长度不能超过 120 字符")
	}
	if utf8.RuneCountInString(item.OrgNote) > 120 {
		return SectionItem{}, shared.Validation("机构说明长度不能超过 120 字符")
	}
	if utf8.RuneCountInString(item.Subtitle) > 160 {
		return SectionItem{}, shared.Validation("条目副标题长度不能超过 160 字符")
	}
	if utf8.RuneCountInString(item.EmploymentType) > 40 {
		return SectionItem{}, shared.Validation("雇佣类型长度不能超过 40 字符")
	}
	if utf8.RuneCountInString(item.TeamInfo) > 160 {
		return SectionItem{}, shared.Validation("团队与范围说明长度不能超过 160 字符")
	}
	if utf8.RuneCountInString(item.Metrics) > 200 {
		return SectionItem{}, shared.Validation("项目指标长度不能超过 200 字符")
	}
	if item.URL != "" {
		if err := validateSafeURL(item.URL); err != nil {
			return SectionItem{}, shared.Validation("条目链接格式无效：" + err.Error())
		}
	}
	if err := validateSafeMarkdown(item.DescriptionMD); err != nil {
		return SectionItem{}, shared.Validation("条目描述包含不允许的内容：" + err.Error())
	}

	tags, err := normalizeTags(item.Tags)
	if err != nil {
		return SectionItem{}, err
	}
	item.Tags = tags

	if len(item.Bullets) > 0 {
		bullets, bErr := normalizeBullets(item.Bullets, item.ID)
		if bErr != nil {
			return SectionItem{}, bErr
		}
		item.Bullets = bullets
	}
	if len(item.SubProjects) > 0 {
		subs, sErr := normalizeSubProjects(item.SubProjects, item.ID)
		if sErr != nil {
			return SectionItem{}, sErr
		}
		item.SubProjects = subs
	}
	if len(item.Roles) > 0 {
		roles, rErr := normalizeRoles(item.Roles, item.ID)
		if rErr != nil {
			return SectionItem{}, rErr
		}
		item.Roles = roles
	}
	if len(item.Links) > 0 {
		links, lErr := normalizeTypedLinks(item.Links, item.ID)
		if lErr != nil {
			return SectionItem{}, lErr
		}
		item.Links = links
	}
	return item, nil
}

func normalizeTags(raw []string) ([]string, error) {
	if len(raw) > MaxTagsPerItem {
		return nil, shared.Validation(fmt.Sprintf("单条记录最多包含 %d 个标签", MaxTagsPerItem))
	}
	clean := make([]string, 0, len(raw))
	for _, tag := range raw {
		tag = strings.TrimSpace(tag)
		if tag == "" {
			continue
		}
		if utf8.RuneCountInString(tag) > 40 {
			return nil, shared.Validation("技能/技术标签不能超过 40 字符")
		}
		clean = append(clean, tag)
	}
	return clean, nil
}

func normalizeBullets(raw []Bullet, parentID string) ([]Bullet, error) {
	if len(raw) > MaxBulletsPerEntry {
		return nil, shared.Validation(fmt.Sprintf("单条记录最多包含 %d 条要点", MaxBulletsPerEntry))
	}
	out := make([]Bullet, 0, len(raw))
	seen := make(map[string]bool, len(raw))
	for i, b := range raw {
		b.ID = strings.TrimSpace(b.ID)
		if b.ID == "" {
			b.ID = fmt.Sprintf("%s-b-%d", parentID, i+1)
		}
		if seen[b.ID] {
			return nil, shared.Validation("要点 ID 重复：" + b.ID)
		}
		seen[b.ID] = true
		if b.Kind == "" {
			b.Kind = BulletDo
		}
		if !allowedBulletKinds[b.Kind] {
			return nil, shared.Validation("不支持的要点类型：" + string(b.Kind))
		}
		b.Text = strings.TrimSpace(b.Text)
		if err := validateSafeMarkdown(b.Text); err != nil {
			return nil, shared.Validation("要点内容包含不允许的格式：" + err.Error())
		}
		out = append(out, b)
	}
	return out, nil
}

func normalizeSubProjects(raw []SubProject, parentID string) ([]SubProject, error) {
	if len(raw) > MaxSubProjectsPerEntry {
		return nil, shared.Validation(fmt.Sprintf("单条经历最多包含 %d 个子项目", MaxSubProjectsPerEntry))
	}
	out := make([]SubProject, 0, len(raw))
	seen := make(map[string]bool, len(raw))
	for i, sp := range raw {
		sp.ID = strings.TrimSpace(sp.ID)
		if sp.ID == "" {
			sp.ID = fmt.Sprintf("%s-sub-%d", parentID, i+1)
		}
		if seen[sp.ID] {
			return nil, shared.Validation("子项目 ID 重复：" + sp.ID)
		}
		seen[sp.ID] = true
		sp.Title = strings.TrimSpace(sp.Title)
		sp.Subtitle = strings.TrimSpace(sp.Subtitle)
		sp.StartDate = strings.TrimSpace(sp.StartDate)
		sp.EndDate = strings.TrimSpace(sp.EndDate)
		if sp.IsCurrent {
			sp.EndDate = ""
		}
		if utf8.RuneCountInString(sp.Title) > 160 {
			return nil, shared.Validation("子项目名称长度不能超过 160 字符")
		}
		if utf8.RuneCountInString(sp.Subtitle) > 160 {
			return nil, shared.Validation("子项目说明长度不能超过 160 字符")
		}
		if len(sp.Bullets) > 0 {
			bs, err := normalizeBullets(sp.Bullets, sp.ID)
			if err != nil {
				return nil, err
			}
			sp.Bullets = bs
		}
		out = append(out, sp)
	}
	return out, nil
}

func normalizeRoles(raw []ExperienceRole, parentID string) ([]ExperienceRole, error) {
	if len(raw) > MaxRolesPerItem {
		return nil, shared.Validation(fmt.Sprintf("单家公司最多包含 %d 个职位", MaxRolesPerItem))
	}
	out := make([]ExperienceRole, 0, len(raw))
	seen := make(map[string]bool, len(raw))
	for i, role := range raw {
		role.ID = strings.TrimSpace(role.ID)
		if role.ID == "" {
			role.ID = fmt.Sprintf("%s-role-%d", parentID, i+1)
		}
		if seen[role.ID] {
			return nil, shared.Validation("职位 ID 重复：" + role.ID)
		}
		seen[role.ID] = true
		role.Title = strings.TrimSpace(role.Title)
		role.Department = strings.TrimSpace(role.Department)
		role.EmploymentType = strings.TrimSpace(role.EmploymentType)
		role.Location = strings.TrimSpace(role.Location)
		role.TeamInfo = strings.TrimSpace(role.TeamInfo)
		role.StartDate = strings.TrimSpace(role.StartDate)
		role.EndDate = strings.TrimSpace(role.EndDate)
		if role.IsCurrent {
			role.EndDate = ""
		}
		if utf8.RuneCountInString(role.Title) > 160 {
			return nil, shared.Validation("职位名称长度不能超过 160 字符")
		}
		if utf8.RuneCountInString(role.Department) > 120 {
			return nil, shared.Validation("部门名称长度不能超过 120 字符")
		}
		if utf8.RuneCountInString(role.EmploymentType) > 40 {
			return nil, shared.Validation("雇佣类型长度不能超过 40 字符")
		}
		if utf8.RuneCountInString(role.TeamInfo) > 160 {
			return nil, shared.Validation("团队说明长度不能超过 160 字符")
		}
		if err := validateSafeMarkdown(role.SummaryMD); err != nil {
			return nil, shared.Validation("职位概述包含不允许的内容：" + err.Error())
		}
		if len(role.Bullets) > 0 {
			bs, err := normalizeBullets(role.Bullets, role.ID)
			if err != nil {
				return nil, err
			}
			role.Bullets = bs
		}
		if len(role.SubProjects) > 0 {
			subs, err := normalizeSubProjects(role.SubProjects, role.ID)
			if err != nil {
				return nil, err
			}
			role.SubProjects = subs
		}
		if len(role.Tags) > 0 {
			tags, err := normalizeTags(role.Tags)
			if err != nil {
				return nil, err
			}
			role.Tags = tags
		}
		out = append(out, role)
	}
	return out, nil
}

func normalizeTypedLinks(raw []TypedLink, parentID string) ([]TypedLink, error) {
	if len(raw) > MaxLinksPerItem {
		return nil, shared.Validation(fmt.Sprintf("单条项目最多包含 %d 条链接", MaxLinksPerItem))
	}
	out := make([]TypedLink, 0, len(raw))
	for i, l := range raw {
		l.ID = strings.TrimSpace(l.ID)
		if l.ID == "" {
			l.ID = fmt.Sprintf("%s-lk-%d", parentID, i+1)
		}
		if l.Kind == "" {
			l.Kind = LinkKindOther
		}
		if !allowedLinkKinds[l.Kind] {
			return nil, shared.Validation("不支持的链接分类：" + string(l.Kind))
		}
		l.Label = strings.TrimSpace(l.Label)
		l.URL = strings.TrimSpace(l.URL)
		if utf8.RuneCountInString(l.Label) > 60 {
			return nil, shared.Validation("链接显示名称不能超过 60 字符")
		}
		if l.URL != "" {
			if err := validateSafeURL(l.URL); err != nil {
				return nil, shared.Validation("项目链接格式无效：" + err.Error())
			}
		}
		out = append(out, l)
	}
	return out, nil
}

// ValidateForPublish 校验简历是否满足公开发布的完整性底线。
//
// 发布态必须包含非空姓名，且至少有一段简介或一个可见非空条目，避免公开空白半成品。
func (d Document) ValidateForPublish() error {
	if strings.TrimSpace(d.Basics.Name) == "" {
		return shared.Validation("发布前请先填写姓名")
	}
	if strings.TrimSpace(d.Basics.SummaryMD) != "" {
		return nil
	}
	for _, sec := range d.Sections {
		if !sec.Visible {
			continue
		}
		for _, item := range sec.Items {
			if !item.Visible {
				continue
			}
			if itemHasContent(item) {
				return nil
			}
		}
	}
	return shared.Validation("发布前请至少填写个人简介或一条可见经历内容")
}

func itemHasContent(item SectionItem) bool {
	if item.Title != "" || strings.TrimSpace(item.DescriptionMD) != "" || len(item.Tags) > 0 {
		return true
	}
	for _, b := range item.Bullets {
		if !b.Hidden && strings.TrimSpace(b.Text) != "" {
			return true
		}
	}
	for _, r := range item.Roles {
		if r.Hidden {
			continue
		}
		if r.Title != "" || strings.TrimSpace(r.SummaryMD) != "" || len(r.Bullets) > 0 || len(r.SubProjects) > 0 {
			return true
		}
	}
	return false
}

// ContentHash 计算结构化文档、模板与主题的确定性摘要；兼容历史快照标识。
func ContentHash(doc Document, templateID string, theme ThemeConfig) string {
	payload := struct {
		TemplateID string      `json:"template_id"`
		Theme      ThemeConfig `json:"theme"`
		Doc        Document    `json:"doc"`
	}{templateID, theme, doc}
	b, _ := json.Marshal(payload)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// hashWithContent 将语言与标题纳入发布标识，使只改语言的再发布也能使渲染缓存失效。
func (p Presentation) hashWithContent(content string) string {
	sum := sha256.Sum256([]byte(content + "\x00" + p.Locale + "\x00" + p.Title))
	return hex.EncodeToString(sum[:])
}

func validateSafeURL(raw string) error {
	if len(raw) > 512 {
		return fmt.Errorf("链接长度不能超过 512 字符")
	}
	u, err := url.Parse(raw)
	if err != nil {
		return fmt.Errorf("URL 解析失败")
	}
	scheme := strings.ToLower(u.Scheme)
	switch scheme {
	case "http", "https":
		if u.Host == "" {
			return fmt.Errorf("缺少主机名")
		}
		return nil
	case "mailto":
		if u.Opaque == "" {
			return fmt.Errorf("邮箱地址为空")
		}
		return nil
	default:
		return fmt.Errorf("仅支持 http、https 或 mailto 链接")
	}
}

func isAllowedAvatarURL(raw string) bool {
	if len(raw) > 512 {
		return false
	}
	return strings.HasPrefix(raw, "/uploads/") && !strings.Contains(raw, "..")
}

// validateSafeMarkdown 校验简历 Markdown 安全子集：
// 禁用 raw HTML 标签、外链图片语法、嵌套表格以及非 http/https/mailto 协议链接。
func validateSafeMarkdown(md string) error {
	if md == "" {
		return nil
	}
	if utf8.RuneCountInString(md) > MaxMarkdownRunes {
		return fmt.Errorf("单段描述不能超过 %d 字符", MaxMarkdownRunes)
	}
	if htmlTagPattern.MatchString(md) {
		return fmt.Errorf("不允许嵌入原始 HTML 标签")
	}
	if markdownImagePattern.MatchString(md) {
		return fmt.Errorf("描述正文中不允许嵌入图片")
	}
	if markdownTableSepRegex.MatchString(md) {
		return fmt.Errorf("描述正文中不允许嵌入 Markdown 表格")
	}
	matches := markdownLinkPattern.FindAllStringSubmatch(md, -1)
	for _, m := range matches {
		if len(m) < 2 {
			continue
		}
		target := strings.TrimSpace(m[1])
		if err := validateSafeURL(target); err != nil {
			return fmt.Errorf("包含非法链接协议（%s）", err.Error())
		}
	}
	return nil
}
