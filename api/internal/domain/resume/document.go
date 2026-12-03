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

	"blog-api/internal/domain/shared"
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
	MaxSections = 12
	// MaxItemsPerSection 单个区块最多包含的条目数。
	MaxItemsPerSection = 30
	// MaxLinksPerBasics 基本信息最多包含的社交/作品链接数。
	MaxLinksPerBasics = 10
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
	SectionExperience   SectionType = "experience"
	SectionProjects     SectionType = "projects"
	SectionEducation    SectionType = "education"
	SectionSkills       SectionType = "skills"
	SectionAwards       SectionType = "awards"
	SectionPublications SectionType = "publications"
	SectionCustom       SectionType = "custom"
)

var allowedSectionTypes = map[SectionType]bool{
	SectionExperience:   true,
	SectionProjects:     true,
	SectionEducation:    true,
	SectionSkills:       true,
	SectionAwards:       true,
	SectionPublications: true,
	SectionCustom:       true,
}

var allowedTemplates = map[string]bool{
	"classic-mono":    true,
	"editorial-split": true,
	"compact-ats":     true,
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
	// AccentColor 强调色十六进制值（如 #18181b），空串走模板默认色。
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
		AccentColor:  "#18181b",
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
		out.AccentColor = "#18181b"
	}
	if !accentColorPattern.MatchString(out.AccentColor) {
		return ThemeConfig{}, shared.Validation("主题强调色必须是 6 位十六进制色值（如 #18181b）")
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

// Basics 简历头部个人信息值对象。
type Basics struct {
	// Name 姓名或对外署名（发布前必填）。
	Name string `json:"name"`
	// Headline 求职意向或职业头衔。
	Headline string `json:"headline"`
	// AvatarMediaID 本站媒体库素材 ID（可选）。
	AvatarMediaID string `json:"avatar_media_id,omitempty"`
	// AvatarURL 头像地址，仅允许本站相对上传路径（/uploads/...）或空串。
	AvatarURL string `json:"avatar_url,omitempty"`
	// Email 联系邮箱。
	Email string `json:"email"`
	// Phone 联系电话（公开主简历默认脱敏隐藏）。
	Phone string `json:"phone"`
	// Location 所在城市或工作地点偏好。
	Location string `json:"location"`
	// Website 个人网站 URL。
	Website string `json:"website"`
	// Links 有序外部链接列表。
	Links []Link `json:"links"`
	// SummaryMD 个人简介（安全 Markdown 子集）。
	SummaryMD string `json:"summary_md"`
}

// SectionItem 简历区块内的单条经历、项目、教育或技能分组。
type SectionItem struct {
	// ID 条目稳定标识。
	ID string `json:"id"`
	// Visible 为 false 时在公开页、分享页与 PDF 中省略。
	Visible bool `json:"visible"`
	// Title 主标题（公司/学校/项目名/技能分组/荣誉名）。
	Title string `json:"title"`
	// Subtitle 副标题（职位/专业与学历/角色/颁发机构）。
	Subtitle string `json:"subtitle"`
	// Location 地点（可选）。
	Location string `json:"location,omitempty"`
	// URL 相关链接（项目主页/仓库/论文链接，可选）。
	URL string `json:"url,omitempty"`
	// StartDate 起止时间字符串（如 2023-04）。
	StartDate string `json:"start_date,omitempty"`
	// EndDate 结束时间字符串；IsCurrent 为 true 时留空。
	EndDate string `json:"end_date,omitempty"`
	// IsCurrent 是否至今仍在进行。
	IsCurrent bool `json:"is_current,omitempty"`
	// DescriptionMD 详细描述（安全 Markdown 子集）。
	DescriptionMD string `json:"description_md"`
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
	// Type 区块语义类型（experience / projects / education / skills / awards / publications / custom）。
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
			{ID: "sec-projects", Type: SectionProjects, Title: "项目经历", Visible: true, Items: []SectionItem{}},
			{ID: "sec-education", Type: SectionEducation, Title: "教育背景", Visible: true, Items: []SectionItem{}},
			{ID: "sec-skills", Type: SectionSkills, Title: "专业技能", Visible: true, Items: []SectionItem{}},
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
	out.Basics.Headline = strings.TrimSpace(out.Basics.Headline)
	out.Basics.Email = strings.TrimSpace(out.Basics.Email)
	out.Basics.Phone = strings.TrimSpace(out.Basics.Phone)
	out.Basics.Location = strings.TrimSpace(out.Basics.Location)
	out.Basics.Website = strings.TrimSpace(out.Basics.Website)
	out.Basics.AvatarMediaID = strings.TrimSpace(out.Basics.AvatarMediaID)
	out.Basics.AvatarURL = strings.TrimSpace(out.Basics.AvatarURL)

	if utf8.RuneCountInString(out.Basics.Name) > 80 {
		return Document{}, shared.Validation("姓名长度不能超过 80 字符")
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
			item.ID = strings.TrimSpace(item.ID)
			if item.ID == "" {
				item.ID = fmt.Sprintf("%s-item-%d", sec.ID, j+1)
			}
			if seenItemIDs[item.ID] {
				return Document{}, shared.Validation("区块内条目 ID 重复：" + item.ID)
			}
			seenItemIDs[item.ID] = true

			item.Title = strings.TrimSpace(item.Title)
			item.Subtitle = strings.TrimSpace(item.Subtitle)
			item.Location = strings.TrimSpace(item.Location)
			item.URL = strings.TrimSpace(item.URL)
			item.StartDate = strings.TrimSpace(item.StartDate)
			item.EndDate = strings.TrimSpace(item.EndDate)
			if item.IsCurrent {
				item.EndDate = ""
			}
			if utf8.RuneCountInString(item.Title) > 160 {
				return Document{}, shared.Validation("条目标题长度不能超过 160 字符")
			}
			if utf8.RuneCountInString(item.Subtitle) > 160 {
				return Document{}, shared.Validation("条目副标题长度不能超过 160 字符")
			}
			if item.URL != "" {
				if err := validateSafeURL(item.URL); err != nil {
					return Document{}, shared.Validation("条目链接格式无效：" + err.Error())
				}
			}
			if err := validateSafeMarkdown(item.DescriptionMD); err != nil {
				return Document{}, shared.Validation("条目描述包含不允许的内容：" + err.Error())
			}
			if len(item.Tags) > MaxTagsPerItem {
				return Document{}, shared.Validation(fmt.Sprintf("单条记录最多包含 %d 个标签", MaxTagsPerItem))
			}
			cleanTags := make([]string, 0, len(item.Tags))
			for _, tag := range item.Tags {
				tag = strings.TrimSpace(tag)
				if tag == "" {
					continue
				}
				if utf8.RuneCountInString(tag) > 40 {
					return Document{}, shared.Validation("技能/技术标签不能超过 40 字符")
				}
				cleanTags = append(cleanTags, tag)
			}
			item.Tags = cleanTags
			cleanItems = append(cleanItems, item)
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
			if item.Title != "" || strings.TrimSpace(item.DescriptionMD) != "" || len(item.Tags) > 0 {
				return nil
			}
		}
	}
	return shared.Validation("发布前请至少填写个人简介或一条可见经历内容")
}

// ContentHash 计算文档 + 模板 + 主题的确定性 SHA-256 哈希，用于版本比对与 PDF 缓存键。
func ContentHash(doc Document, templateID string, theme ThemeConfig) string {
	payload := struct {
		TemplateID string      `json:"template_id"`
		Theme      ThemeConfig `json:"theme"`
		Doc        Document    `json:"doc"`
	}{
		TemplateID: templateID,
		Theme:      theme,
		Doc:        doc,
	}
	b, _ := json.Marshal(payload)
	sum := sha256.Sum256(b)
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
