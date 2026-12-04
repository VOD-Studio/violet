// Package announcement 定义公告聚合的领域模型。
//
// 公告是简单的 CRUD 实体，业务逻辑简单（活跃区间、类型枚举、展示形态），
// 采用简化领域模型（不强制 CQRS 分离的复杂度，但保持四层架构）。
package announcement

import (
	"encoding/json"
	"net/url"
	"strings"
	"time"
	"unicode"

	"violet-api/internal/domain/shared"
)

// 严重程度枚举（DB 列名仍为 type，语义重定义为 severity）
const (
	SeverityInfo    = "info"
	SeverityWarning = "warning"
	SeveritySuccess = "success"
	SeverityError   = "error"
)

var validSeverities = map[string]bool{
	SeverityInfo: true, SeverityWarning: true, SeveritySuccess: true, SeverityError: true,
}

// IsValidSeverity 校验严重程度是否合法
func IsValidSeverity(s string) bool { return validSeverities[s] }

// 展示形态枚举
const (
	DisplayBanner  = "banner"
	DisplayCard    = "card"
	DisplayArticle = "article"
)

var validDisplays = map[string]bool{
	DisplayBanner: true, DisplayCard: true, DisplayArticle: true,
}

// IsValidDisplay 校验展示形态是否合法
func IsValidDisplay(d string) bool { return validDisplays[d] }

// AnnouncementCreated 公告已创建事件
//
// 订阅者：审计服务（记录公告创建操作）。
// 公告用 int32 主键，聚合根 ID 用占位（与 role 聚合一致），ID 字段承载实际主键。
type AnnouncementCreated struct {
	shared.BaseEvent
	// ID 公告主键
	ID int32
}

// NewAnnouncementCreated 构造公告创建事件
func NewAnnouncementCreated(id int32) AnnouncementCreated {
	return AnnouncementCreated{
		BaseEvent: shared.NewBaseEvent("announcement.created", shared.ID{}),
		ID:        id,
	}
}

// AnnouncementChange 公告单字段变更（before/after）
type AnnouncementChange struct {
	// Field 字段名（title/content/severity/is_active/...）
	Field string
	// From 变更前值
	From string
	// To 变更后值
	To string
}

// AnnouncementUpdated 公告已更新事件
//
// Title 为公告标题快照；Changes 为字段变更列表（before/after）。
type AnnouncementUpdated struct {
	shared.BaseEvent
	// ID 公告主键
	ID int32
	// Title 公告标题快照
	Title string
	// Changes 字段变更列表（before/after）
	Changes []AnnouncementChange
}

// NewAnnouncementUpdated 构造公告更新事件
func NewAnnouncementUpdated(id int32, title string, changes []AnnouncementChange) AnnouncementUpdated {
	return AnnouncementUpdated{
		BaseEvent: shared.NewBaseEvent("announcement.updated", shared.ID{}),
		ID:        id,
		Title:     title,
		Changes:   changes,
	}
}

// AnnouncementDeleted 公告已删除事件
//
// 删除后聚合根不可继续存在，事件由应用层手动构造发布。
type AnnouncementDeleted struct {
	shared.BaseEvent
	// ID 公告主键
	ID int32
}

// NewAnnouncementDeleted 构造公告删除事件
func NewAnnouncementDeleted(id int32) AnnouncementDeleted {
	return AnnouncementDeleted{
		BaseEvent: shared.NewBaseEvent("announcement.deleted", shared.ID{}),
		ID:        id,
	}
}

// Announcement 公告聚合根
type Announcement struct {
	shared.AggregateRoot

	// id 公告主键
	id int32
	// title 公告标题
	title string
	// content 纯文本内容（banner/card 形态展示；article 形态改用 contentMD/contentHTML）
	content string
	// severity 严重程度：info / warning / success / error
	//
	// DB 列名仍为 type，语义重定义为 severity。
	severity string
	// display 展示形态：banner（横幅）/ card（卡片）/ article（富文本文章）
	display string
	// isActive 是否启用（手动开关，与时间区间叠加判定是否生效，见 IsCurrentlyActive）
	isActive bool
	// startTime 生效开始时间（可空：空表示立即生效）
	startTime *time.Time
	// endTime 生效结束时间（可空：空表示永不失效）
	endTime *time.Time
	// sortOrder 排序值（越小越靠前）
	sortOrder int
	// affects 影响范围（受影响的页面/路由列表，以 JSON 数组持久化）
	affects []string
	// contentMD article 形态的 Markdown 正文
	contentMD string
	// contentHTML article 形态渲染后的 HTML（由 contentMD 预渲染，展示用）
	contentHTML string
	// coverImage article 形态的封面图 URL
	coverImage string
	// excerpt article 形态的摘要
	excerpt string
	// linkURL 可选行动链接，仅允许 http/https 绝对地址或单斜线开头的站内路径
	linkURL string
	// linkText 链接显示文字；没有 linkURL 时必须为空
	linkText string
	// createdBy 创建人用户 ID（可空：系统生成无创建人）
	createdBy *shared.ID
	// timestamps 创建/更新时间戳
	timestamps shared.Timestamps
}

// NewAnnouncement 创建新公告
func NewAnnouncement(id int32, title, content, severity string) (*Announcement, error) {
	if title == "" {
		return nil, shared.BadRequest("标题不能为空")
	}
	if content == "" {
		return nil, shared.BadRequest("内容不能为空")
	}
	if !IsValidSeverity(severity) {
		return nil, shared.BadRequest("无效的公告类型")
	}
	a := &Announcement{
		id: id, title: title, content: content, severity: severity,
		display: DisplayBanner, isActive: true,
	}
	// 不在此 RecordEvent：创建事件由应用层发布（需真实自增 ID，Save 前未知）
	return a, nil
}

// ReconstructAnnouncement 从持久化数据重建公告
func ReconstructAnnouncement(
	id int32, title, content, severity, display string, isActive bool,
	start, end *time.Time, sortOrder int, affects []string,
	contentMD, contentHTML, coverImage, excerpt, linkURL, linkText string,
	createdBy *shared.ID, createdAt, updatedAt time.Time,
) *Announcement {
	return &Announcement{
		id: id, title: title, content: content, severity: severity, display: display,
		isActive: isActive, startTime: start, endTime: end, sortOrder: sortOrder,
		affects: affects, contentMD: contentMD, contentHTML: contentHTML,
		coverImage: coverImage, excerpt: excerpt, createdBy: createdBy,
		timestamps: shared.Timestamps{CreatedAt: createdAt, UpdatedAt: updatedAt},
		linkURL:    linkURL, linkText: linkText,
	}
}

// SetID 回填公告主键（仅创建持久化后调用：Save 生成自增 ID，事件发布前必须回填）
func (a *Announcement) SetID(id int32) { a.id = id }

// SetActive 设置活跃状态
func (a *Announcement) SetActive(active bool) { a.isActive = active }

// SetTimeRange 设置生效时间区间
func (a *Announcement) SetTimeRange(start, end *time.Time) error {
	if start != nil && end != nil && start.After(*end) {
		return shared.BadRequest("开始时间不能晚于结束时间")
	}
	a.startTime = start
	a.endTime = end
	return nil
}

// SetDisplay 设置展示形态
func (a *Announcement) SetDisplay(display string) error {
	if !IsValidDisplay(display) {
		return shared.BadRequest("无效的展示形态")
	}
	a.display = display
	return nil
}

// SetSortOrder 设置排序值
func (a *Announcement) SetSortOrder(order int) { a.sortOrder = order }

// SetAffects 设置影响范围（JSON 数组源字符串由调用方解析为 []string 传入）
func (a *Announcement) SetAffects(affects []string) { a.affects = affects }

// SetRichContent 设置富文本内容（article 形态）
func (a *Announcement) SetRichContent(md, html, cover, excerpt string) {
	a.contentMD = md
	a.contentHTML = html
	a.coverImage = cover
	a.excerpt = excerpt
}

// SetLink 设置可选链接；空地址只允许搭配空文字。
func (a *Announcement) SetLink(address, text string) error {
	if address == "" {
		if text != "" {
			return shared.BadRequest("填写链接文字时必须提供链接地址")
		}
	} else if !validLink(address) {
		return shared.BadRequest("公告链接仅支持完整的 http/https 地址或单斜线开头的站内路径")
	}
	a.linkURL, a.linkText = address, text
	return nil
}

// UpdateLink 记录链接字段的实际变更，供现有审计订阅者消费。
func (a *Announcement) UpdateLink(address, text string) error {
	beforeURL, beforeText := a.linkURL, a.linkText
	if err := a.SetLink(address, text); err != nil {
		return err
	}
	var changes []AnnouncementChange
	if beforeURL != address {
		changes = append(changes, AnnouncementChange{Field: "link_url", From: beforeURL, To: address})
	}
	if beforeText != text {
		changes = append(changes, AnnouncementChange{Field: "link_text", From: beforeText, To: text})
	}
	if len(changes) > 0 {
		a.RecordEvent(NewAnnouncementUpdated(a.id, a.title, changes))
	}
	return nil
}

func validLink(raw string) bool {
	if strings.ContainsFunc(raw, unicode.IsSpace) {
		return false
	}
	decoded, err := url.PathUnescape(raw)
	if err != nil || strings.ContainsRune(decoded, '\\') || strings.ContainsFunc(decoded, unicode.IsControl) {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	if strings.HasPrefix(raw, "/") && !strings.HasPrefix(raw, "//") {
		return u.Scheme == "" && u.Host == "" && !strings.HasPrefix(u.Path, "//")
	}
	return (strings.EqualFold(u.Scheme, "http") || strings.EqualFold(u.Scheme, "https")) && u.Hostname() != ""
}

// IsCurrentlyActive 当前是否生效（考虑时间区间）
func (a *Announcement) IsCurrentlyActive(now time.Time) bool {
	if !a.isActive {
		return false
	}
	if a.startTime != nil && now.Before(*a.startTime) {
		return false
	}
	if a.endTime != nil && now.After(*a.endTime) {
		return false
	}
	return true
}

// Update 更新标题、内容、严重程度
func (a *Announcement) Update(title, content, severity string) error {
	if title == "" {
		return shared.BadRequest("标题不能为空")
	}
	if content == "" {
		return nil
	}
	if severity != "" && !IsValidSeverity(severity) {
		return shared.BadRequest("无效的公告类型")
	}
	// 收集实际变更（before/after），无变更不记事件
	changes := make([]AnnouncementChange, 0, 3)
	if a.title != title {
		changes = append(changes, AnnouncementChange{Field: "title", From: a.title, To: title})
		a.title = title
	}
	if content != "" && a.content != content {
		changes = append(changes, AnnouncementChange{Field: "content", From: a.content, To: content})
		a.content = content
	}
	if severity != "" && a.severity != severity {
		changes = append(changes, AnnouncementChange{Field: "severity", From: a.severity, To: severity})
		a.severity = severity
	}
	if len(changes) > 0 {
		a.RecordEvent(NewAnnouncementUpdated(a.id, a.title, changes))
	}
	return nil
}

// 访问器
func (a *Announcement) ID() int32             { return a.id }
func (a *Announcement) Title() string         { return a.title }
func (a *Announcement) Content() string       { return a.content }
func (a *Announcement) Severity() string      { return a.severity }
func (a *Announcement) Display() string       { return a.display }
func (a *Announcement) IsActive() bool        { return a.isActive }
func (a *Announcement) StartTime() *time.Time { return a.startTime }
func (a *Announcement) EndTime() *time.Time   { return a.endTime }
func (a *Announcement) SortOrder() int        { return a.sortOrder }
func (a *Announcement) Affects() []string     { return a.affects }
func (a *Announcement) ContentMD() string     { return a.contentMD }
func (a *Announcement) ContentHTML() string   { return a.contentHTML }
func (a *Announcement) CoverImage() string    { return a.coverImage }
func (a *Announcement) Excerpt() string       { return a.excerpt }
func (a *Announcement) LinkURL() string       { return a.linkURL }
func (a *Announcement) LinkText() string      { return a.linkText }
func (a *Announcement) CreatedBy() *shared.ID { return a.createdBy }
func (a *Announcement) CreatedAt() time.Time  { return a.timestamps.CreatedAt }
func (a *Announcement) UpdatedAt() time.Time  { return a.timestamps.UpdatedAt }

// AffectsJSON 将 affects 序列化为 JSON 字符串（持久化用）
func (a *Announcement) AffectsJSON() string {
	if len(a.affects) == 0 {
		return ""
	}
	b, _ := json.Marshal(a.affects)
	return string(b)
}

// ParseAffects 把 DB 的 JSON 字符串解析为 []string
func ParseAffects(raw string) []string {
	if raw == "" {
		return nil
	}
	var arr []string
	if err := json.Unmarshal([]byte(raw), &arr); err != nil {
		return nil
	}
	return arr
}
