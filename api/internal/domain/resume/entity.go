package resume

import (
	"strings"
	"time"
	"unicode/utf8"

	"violet-api/internal/domain/shared"
)

const (
	// SettingKeyDefaultUsername 站点 /resume 快捷入口绑定的用户名配置键。
	SettingKeyDefaultUsername = "resume_default_username"
	// SettingKeyMaxPerUser 单用户最多可创建的简历份数配置键。
	SettingKeyMaxPerUser = "resume_max_per_user"
)

// 领域错误定义。
var (
	ErrNotFound            = shared.NotFound("简历")
	ErrRevisionNotFound    = shared.NotFound("历史版本")
	ErrVersionConflict     = shared.Conflict("简历已被其他窗口修改，请刷新后重试")
	ErrQuotaExceeded       = shared.BadRequest("已达到个人简历数量上限")
	ErrNotPublished        = shared.BadRequest("简历尚未发布，无法设为公开主简历")
	ErrCannotDeletePrimary = shared.Conflict("公开主简历不能直接删除，请先取消公开或切换其他主简历")
	ErrPublicNotFound      = shared.NotFound("公开简历")
)

// Presentation 随文档一起发布或恢复的简历展示元数据。
type Presentation struct {
	// Title 简历标题。
	Title string `json:"title"`
	// Locale 简历语言代码。
	Locale string `json:"locale"`
	// TemplateID 排版模板标识。
	TemplateID string `json:"template_id"`
	// ThemeConfig 主题与纸张配置。
	ThemeConfig ThemeConfig `json:"theme_config"`
}

// Snapshot 将同一次发布的文档与展示元数据绑定。
type Snapshot struct {
	// Presentation 发布时的标题、语言及排版配置。
	Presentation
	// Document 未脱敏的原始文档。
	Document Document `json:"document"`
}

// Resume 简历聚合根：封装工作稿、发布态、公开主简历开关与乐观锁不变量。
type Resume struct {
	shared.AggregateRoot
	// ownerID 简历归属用户 ID，创建后不可变。
	ownerID shared.ID
	// title 工作区内部管理标题（如「中文全栈版」）。
	title string
	// locale 简历主语言代码（BCP 47）。
	locale string
	// templateID 当前选择的 A4 排版模板标识。
	templateID string
	// themeConfig 主题样式与页边距配置。
	themeConfig ThemeConfig
	// draftDoc 工作稿结构化文档，仅本人可见。
	draftDoc Document
	// published 最近一次生效的发布快照，未发布或已下架时为 nil。
	published *Snapshot
	// publishedHash 生效快照的 SHA-256 摘要，未发布时为空串。
	publishedHash string
	// isPrimaryPublic 是否为该用户的唯一公开主简历（必有 publishedDoc）。
	isPrimaryPublic bool
	// publicPrivacyMask 公开主简历使用的服务端脱敏规则。
	publicPrivacyMask PrivacyMask
	// publicAllowPDF 公开主简历是否允许访客下载 PDF。
	publicAllowPDF bool
	// version 乐观锁版本号，每次写入递增。
	version int64
	// publishedAt 最近一次发布时间，未发布时为 nil。
	publishedAt *time.Time
	// createdAt 创建时间。
	createdAt time.Time
	// updatedAt 最近更新时间。
	updatedAt time.Time
}

// Revision 简历单次发布的不可变历史快照实体。
type Revision struct {
	// id 快照 UUID。
	id shared.ID
	// resumeID 所属简历 ID。
	resumeID shared.ID
	// revisionNo 递增版本号（从 1 开始）。
	revisionNo int
	// note 发布说明备注（可选）。
	note string
	// snapshot 本次发布的完整内容，与工作稿独立。
	snapshot Snapshot
	// contentHash 发布内容的 SHA-256 哈希。
	contentHash string
	// createdAt 发布时间。
	createdAt time.Time
}

// SiteConfig 站点级简历治理配置值对象。
type SiteConfig struct {
	// DefaultUsername 站点 /resume 入口默认展示的用户名；空串表示未配置。
	DefaultUsername string
	// MaxPerUser 每位注册用户最多可维护的简历份数。
	MaxPerUser int
}

// ResumeUnpublishedByAdmin 管理员紧急下架违规公开简历时发布的领域事件，用于审计留痕。
type ResumeUnpublishedByAdmin struct {
	shared.BaseEvent
	// OwnerID 被下架简历的归属用户 ID。
	OwnerID shared.ID
	// Title 被下架简历标题。
	Title string
	// Reason 管理员填写的下架原因。
	Reason string
}

// NewResumeUnpublishedByAdmin 构造管理员下架公开简历事件。
func NewResumeUnpublishedByAdmin(resumeID, ownerID shared.ID, title, reason string) ResumeUnpublishedByAdmin {
	return ResumeUnpublishedByAdmin{
		BaseEvent: shared.NewBaseEvent("resume.unpublished_by_admin", resumeID),
		OwnerID:   ownerID,
		Title:     title,
		Reason:    reason,
	}
}

// ResumeSettingsUpdated 管理员更新站点简历治理配置（默认绑定用户或配额上限）时发布的领域事件。
type ResumeSettingsUpdated struct {
	shared.BaseEvent
	// OldDefaultUsername 变更前站点 /resume 绑定的用户名（空串表示未绑定）。
	OldDefaultUsername string
	// NewDefaultUsername 变更后站点 /resume 绑定的用户名（空串表示未绑定）。
	NewDefaultUsername string
	// OldMaxPerUser 变更前的单用户最大简历份数。
	OldMaxPerUser int
	// NewMaxPerUser 变更后的单用户最大简历份数。
	NewMaxPerUser int
}

// NewResumeSettingsUpdated 构造站点简历治理配置更新事件。
func NewResumeSettingsUpdated(oldUser, newUser string, oldMax, newMax int) ResumeSettingsUpdated {
	return ResumeSettingsUpdated{
		BaseEvent:          shared.NewBaseEvent("resume.settings_updated", shared.NewID()),
		OldDefaultUsername: oldUser,
		NewDefaultUsername: newUser,
		OldMaxPerUser:      oldMax,
		NewMaxPerUser:      newMax,
	}
}

// ResumeRendererRestarted 管理员在后台手动触发 PDF 渲染服务平滑重启时发布的领域事件。
type ResumeRendererRestarted struct {
	shared.BaseEvent
	// RendererVersion 触发重启时配置的渲染器版本标识。
	RendererVersion string
}

// NewResumeRendererRestarted 构造 PDF 渲染服务平滑重启事件。
func NewResumeRendererRestarted(rendererVersion string) ResumeRendererRestarted {
	return ResumeRendererRestarted{
		BaseEvent:       shared.NewBaseEvent("resume.renderer_restarted", shared.NewID()),
		RendererVersion: rendererVersion,
	}
}

// NewResume 创建一份新的工作稿简历。
func NewResume(ownerID shared.ID, title, locale, templateID string, doc *Document, theme *ThemeConfig, now time.Time) (*Resume, error) {
	if ownerID.IsZero() {
		return nil, shared.BadRequest("简历归属用户 ID 不能为空")
	}
	cleanTitle, err := normalizeTitle(title)
	if err != nil {
		return nil, err
	}
	cleanLocale, err := ValidateLocale(locale)
	if err != nil {
		return nil, err
	}
	cleanTemplate, err := ValidateTemplateID(templateID)
	if err != nil {
		return nil, err
	}
	resolvedTheme := DefaultThemeConfig()
	if theme != nil {
		resolvedTheme, err = theme.NormalizeAndValidate()
		if err != nil {
			return nil, err
		}
	}
	resolvedDoc := DefaultDocument(cleanLocale)
	if doc != nil {
		resolvedDoc, err = doc.NormalizeAndValidate()
		if err != nil {
			return nil, err
		}
	}

	r := &Resume{
		ownerID:           ownerID,
		title:             cleanTitle,
		locale:            cleanLocale,
		templateID:        cleanTemplate,
		themeConfig:       resolvedTheme,
		draftDoc:          resolvedDoc,
		publicPrivacyMask: DefaultPublicPrivacyMask(),
		publicAllowPDF:    true,
		version:           1,
		createdAt:         now,
		updatedAt:         now,
	}
	r.SetID(shared.NewID())
	return r, nil
}

// ReconstructParams 从持久化层重建 Resume 聚合根的参数集合。
type ReconstructParams struct {
	// ID 简历唯一标识。
	ID shared.ID
	// OwnerID 归属用户 ID。
	OwnerID shared.ID
	// Title 简历管理标题。
	Title string
	// Locale 语言代码。
	Locale string
	// TemplateID 模板标识。
	TemplateID string
	// ThemeConfig 主题样式配置。
	ThemeConfig ThemeConfig
	// DraftDoc 工作稿文档。
	DraftDoc Document
	// Published 当前生效的历史快照（未发布为 nil）。
	Published *Snapshot
	// PublishedHash 发布内容哈希。
	PublishedHash string
	// IsPrimaryPublic 是否为本人公开主简历。
	IsPrimaryPublic bool
	// PublicPrivacyMask 公开脱敏规则。
	PublicPrivacyMask PrivacyMask
	// PublicAllowPDF 公开是否允许导出 PDF。
	PublicAllowPDF bool
	// Version 乐观锁版本号。
	Version int64
	// PublishedAt 最近发布时间。
	PublishedAt *time.Time
	// CreatedAt 创建时间。
	CreatedAt time.Time
	// UpdatedAt 更新时间。
	UpdatedAt time.Time
}

// Reconstruct 从仓储记录重建聚合根。
func Reconstruct(p ReconstructParams) *Resume {
	r := &Resume{
		ownerID:           p.OwnerID,
		title:             p.Title,
		locale:            p.Locale,
		templateID:        p.TemplateID,
		themeConfig:       p.ThemeConfig,
		draftDoc:          p.DraftDoc,
		published:         p.Published,
		publishedHash:     p.PublishedHash,
		isPrimaryPublic:   p.IsPrimaryPublic,
		publicPrivacyMask: p.PublicPrivacyMask.Normalize(),
		publicAllowPDF:    p.PublicAllowPDF,
		version:           p.Version,
		publishedAt:       p.PublishedAt,
		createdAt:         p.CreatedAt,
		updatedAt:         p.UpdatedAt,
	}
	r.SetID(p.ID)
	return r
}

// ReconstructRevision 从持久化记录重建历史快照实体。
func ReconstructRevision(id, resumeID shared.ID, revisionNo int, note string, snapshot Snapshot, hash string, createdAt time.Time) *Revision {
	return &Revision{
		id:          id,
		resumeID:    resumeID,
		revisionNo:  revisionNo,
		note:        note,
		snapshot:    snapshot,
		contentHash: hash,
		createdAt:   createdAt,
	}
}

// --- Getters ---

func (r *Resume) OwnerID() shared.ID             { return r.ownerID }
func (r *Resume) Title() string                  { return r.title }
func (r *Resume) Locale() string                 { return r.locale }
func (r *Resume) TemplateID() string             { return r.templateID }
func (r *Resume) ThemeConfig() ThemeConfig       { return r.themeConfig }
func (r *Resume) DraftDoc() Document             { return r.draftDoc }
func (r *Resume) Published() *Snapshot           { return r.published }
func (r *Resume) PublishedHash() string          { return r.publishedHash }
func (r *Resume) IsPublished() bool              { return r.published != nil }
func (r *Resume) IsPrimaryPublic() bool          { return r.isPrimaryPublic }
func (r *Resume) PublicPrivacyMask() PrivacyMask { return r.publicPrivacyMask }
func (r *Resume) PublicAllowPDF() bool           { return r.publicAllowPDF }
func (r *Resume) Version() int64                 { return r.version }
func (r *Resume) PublishedAt() *time.Time        { return r.publishedAt }
func (r *Resume) CreatedAt() time.Time           { return r.createdAt }
func (r *Resume) UpdatedAt() time.Time           { return r.updatedAt }

func (r *Resume) DraftPresentation() Presentation {
	return Presentation{Title: r.title, Locale: r.locale, TemplateID: r.templateID, ThemeConfig: r.themeConfig}
}

func (r *Resume) PublishedDoc() *Document {
	if r.published == nil {
		return nil
	}
	return &r.published.Document
}

// HasUnpublishedChanges 判断当前工作稿是否与已发布版本存在内容差异。
func (r *Resume) HasUnpublishedChanges() bool {
	if r.published == nil || r.DraftPresentation() != r.published.Presentation {
		return true
	}
	// 原有历史记录的摘要只覆盖文档、模板与主题，不能因升级改变旧快照的标识。
	content := ContentHash(r.draftDoc, r.templateID, r.themeConfig)
	return content != r.publishedHash && r.published.hashWithContent(content) != r.publishedHash
}

// PublicView 生成经服务端脱敏裁剪后的公开文档；未发布时返回 nil。
func (r *Resume) PublicView() *Document {
	if r.published == nil {
		return nil
	}
	masked := ApplyPrivacyMask(r.published.Document, r.publicPrivacyMask)
	return &masked
}

// SaveDraft 校验并更新工作稿、模板与主题配置，同时递增乐观锁版本；不触碰发布态。
func (r *Resume) SaveDraft(title, locale, templateID string, theme ThemeConfig, doc Document, now time.Time) error {
	cleanTitle, err := normalizeTitle(title)
	if err != nil {
		return err
	}
	cleanLocale, err := ValidateLocale(locale)
	if err != nil {
		return err
	}
	cleanTemplate, err := ValidateTemplateID(templateID)
	if err != nil {
		return err
	}
	cleanTheme, err := theme.NormalizeAndValidate()
	if err != nil {
		return err
	}
	cleanDoc, err := doc.NormalizeAndValidate()
	if err != nil {
		return err
	}

	r.title = cleanTitle
	r.locale = cleanLocale
	r.templateID = cleanTemplate
	r.themeConfig = cleanTheme
	r.draftDoc = cleanDoc
	r.version++
	r.updatedAt = now
	return nil
}

// Publish 校验当前工作稿完整性并原子冻结为发布版，返回本次对应的历史快照实体。
func (r *Resume) Publish(nextRevisionNo int, note string, now time.Time) (*Revision, error) {
	if err := r.draftDoc.ValidateForPublish(); err != nil {
		return nil, err
	}
	cleanNote := strings.TrimSpace(note)
	if utf8.RuneCountInString(cleanNote) > 200 {
		return nil, shared.Validation("发布说明不能超过 200 字符")
	}

	snapshot := Snapshot{Presentation: r.DraftPresentation(), Document: r.draftDoc}
	hash := snapshot.hashWithContent(ContentHash(snapshot.Document, snapshot.TemplateID, snapshot.ThemeConfig))
	r.publishedHash = hash
	publishedTime := now
	r.publishedAt = &publishedTime
	r.version++
	r.updatedAt = now

	rev := &Revision{
		id:          shared.NewID(),
		resumeID:    r.GetID(),
		revisionNo:  nextRevisionNo,
		note:        cleanNote,
		snapshot:    snapshot,
		contentHash: hash,
		createdAt:   now,
	}
	r.published = &rev.snapshot
	return rev, nil
}

// SetPrimaryPublic 设置或取消本人公开主简历状态及公开脱敏策略。
func (r *Resume) SetPrimaryPublic(enabled bool, mask *PrivacyMask, allowPDF *bool, now time.Time) error {
	if enabled && !r.IsPublished() {
		return ErrNotPublished
	}
	r.isPrimaryPublic = enabled
	if mask != nil {
		r.publicPrivacyMask = mask.Normalize()
	}
	if allowPDF != nil {
		r.publicAllowPDF = *allowPDF
	}
	r.version++
	r.updatedAt = now
	return nil
}

// RestoreFromRevision 将指定历史快照恢复到当前工作稿，不影响已发布态。
func (r *Resume) RestoreFromRevision(rev *Revision, now time.Time) {
	s := rev.snapshot
	r.title, r.locale = s.Title, s.Locale
	r.templateID, r.themeConfig, r.draftDoc = s.TemplateID, s.ThemeConfig, s.Document
	r.version++
	r.updatedAt = now
}

// UnpublishByAdmin 管理员紧急下架公开简历：清除发布态与主简历标记，并记录审计事件。
func (r *Resume) UnpublishByAdmin(reason string, now time.Time) error {
	cleanReason := strings.TrimSpace(reason)
	if utf8.RuneCountInString(cleanReason) > 300 {
		return shared.Validation("下架原因不能超过 300 字符")
	}
	r.isPrimaryPublic = false
	r.published = nil
	r.publishedHash = ""
	r.publishedAt = nil
	r.version++
	r.updatedAt = now
	r.RecordEvent(NewResumeUnpublishedByAdmin(r.GetID(), r.ownerID, r.title, cleanReason))
	return nil
}

// --- Revision getters ---

func (rv *Revision) ID() shared.ID        { return rv.id }
func (rv *Revision) ResumeID() shared.ID  { return rv.resumeID }
func (rv *Revision) RevisionNo() int      { return rv.revisionNo }
func (rv *Revision) Note() string         { return rv.note }
func (rv *Revision) Snapshot() Snapshot   { return rv.snapshot }
func (rv *Revision) ContentHash() string  { return rv.contentHash }
func (rv *Revision) CreatedAt() time.Time { return rv.createdAt }

func normalizeTitle(raw string) (string, error) {
	title := strings.TrimSpace(raw)
	if title == "" {
		title = "未命名简历"
	}
	if utf8.RuneCountInString(title) > MaxTitleLength {
		return "", shared.Validation("简历标题不能超过 120 字符")
	}
	return title, nil
}
