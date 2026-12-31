// Package diary 定义莫芙日记聚合的领域模型。
//
// 日记是站内 AI 伙伴（MofuBot）的专属日常记录空间：按日期（YYYY-MM-DD）归档，
// 支持 Markdown 正文、可选标题、心情标签与最多 4 张配图。与站长个人笔记（Notes）
// 及全员社交推文广场（Tweets）彼此独立，公开只读、不支持前台匿名修改。
package diary

import (
	"strings"
	"time"
	"unicode/utf8"

	"violet-api/internal/domain/shared"
)

// 领域约束常量。
const (
	// MaxTitleRunes 日记标题最大 Unicode 字符数；空串表示无标题。
	MaxTitleRunes = 120
	// MaxMoodRunes 心情标签最大 Unicode 字符数；空串表示未标注心情。
	MaxMoodRunes = 40
	// MaxImages 单篇日记最多附带配图数量。
	MaxImages = 4
	// MaxContentRunes 单篇日记正文最大 Unicode 字符数，防异常超长输入撑爆页面。
	MaxContentRunes = 30000
)

// ErrNotFound 日记不存在。
var ErrNotFound = shared.NotFound("日记")

// Cursor 公开日记流稳定排序键（按 diary_date DESC, created_at DESC, id DESC）。
type Cursor struct {
	// DiaryDate 日记归属日期（YYYY-MM-DD）。
	DiaryDate string
	// CreatedAt 创建时间，用于同一日期多篇日记时的稳定排序。
	CreatedAt time.Time
	// ID 唯一排序兜底键。
	ID shared.ID
}

// ListFilter 公开日记列表筛选条件。
type ListFilter struct {
	// Year 可选年份筛选（4 位数字，如 2026）；0 表示不限。
	Year int
	// Month 可选月份筛选（1–12，仅在 Year > 0 时生效）；0 表示不限。
	Month int
	// Mood 可选心情精确筛选；空串表示不限。
	Mood string
}

// Diary 莫芙日记聚合根。
type Diary struct {
	shared.AggregateRoot

	// id 日记唯一标识（公开地址 /diary/{id}）。
	id shared.ID
	// authorID 发布该日记的账号 ID（通常为 MofuBot 自动账号）。
	authorID shared.ID
	// diaryDate 日记归属日期，固定格式 YYYY-MM-DD（站点时区）。
	diaryDate string
	// title 日记标题，可选，不超过 MaxTitleRunes 个字符。
	title string
	// contentMD 正文 Markdown 源文本，去空白后非空。
	contentMD string
	// contentHTML 经服务端 Markdown 管线预渲染的安全 HTML，供阅读端直接展示。
	contentHTML string
	// mood 心情标签，可选，不超过 MaxMoodRunes 个字符。
	mood string
	// images 附带图片 URL 列表，最多 MaxImages 张。
	images []string
	// createdAt 创建时间（UTC）。
	createdAt time.Time
	// updatedAt 最近更新时间（UTC）。
	updatedAt time.Time
}

// NewDiary 创建一篇新日记并校验全部业务不变量。
func NewDiary(
	id, authorID shared.ID,
	diaryDate, title, contentMD, contentHTML, mood string,
	images []string,
	now time.Time,
) (*Diary, error) {
	diaryDate = strings.TrimSpace(diaryDate)
	if !IsValidDate(diaryDate) {
		return nil, shared.BadRequest("日记日期格式无效，应为 YYYY-MM-DD")
	}
	title = strings.TrimSpace(title)
	if utf8.RuneCountInString(title) > MaxTitleRunes {
		return nil, shared.BadRequest("日记标题不能超过 120 个字符")
	}
	contentMD = strings.TrimSpace(contentMD)
	if contentMD == "" {
		return nil, shared.BadRequest("日记正文不能为空")
	}
	if utf8.RuneCountInString(contentMD) > MaxContentRunes {
		return nil, shared.BadRequest("日记正文过长")
	}
	mood = strings.TrimSpace(mood)
	if utf8.RuneCountInString(mood) > MaxMoodRunes {
		return nil, shared.BadRequest("心情标签不能超过 40 个字符")
	}
	cleanedImages := normalizeImages(images)
	if len(cleanedImages) > MaxImages {
		return nil, shared.BadRequest("日记最多附带 4 张图片")
	}
	ts := now.UTC()
	return &Diary{
		id:          id,
		authorID:    authorID,
		diaryDate:   diaryDate,
		title:       title,
		contentMD:   contentMD,
		contentHTML: contentHTML,
		mood:        mood,
		images:      cleanedImages,
		createdAt:   ts,
		updatedAt:   ts,
	}, nil
}

// Reconstruct 从持久层重建日记聚合，不校验、不发事件。
func Reconstruct(
	id, authorID shared.ID,
	diaryDate, title, contentMD, contentHTML, mood string,
	images []string,
	createdAt, updatedAt time.Time,
) *Diary {
	if images == nil {
		images = []string{}
	}
	return &Diary{
		id:          id,
		authorID:    authorID,
		diaryDate:   diaryDate,
		title:       title,
		contentMD:   contentMD,
		contentHTML: contentHTML,
		mood:        mood,
		images:      images,
		createdAt:   createdAt,
		updatedAt:   updatedAt,
	}
}

// IsValidDate 校验日期是否为合法的 YYYY-MM-DD 公历日期。
func IsValidDate(raw string) bool {
	if len(raw) != 10 {
		return false
	}
	parsed, err := time.Parse("2006-01-02", raw)
	return err == nil && parsed.Format("2006-01-02") == raw
}

func normalizeImages(images []string) []string {
	out := make([]string, 0, len(images))
	for _, img := range images {
		if trimmed := strings.TrimSpace(img); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

func (d *Diary) ID() shared.ID        { return d.id }
func (d *Diary) AuthorID() shared.ID  { return d.authorID }
func (d *Diary) DiaryDate() string    { return d.diaryDate }
func (d *Diary) Title() string        { return d.title }
func (d *Diary) ContentMD() string    { return d.contentMD }
func (d *Diary) ContentHTML() string  { return d.contentHTML }
func (d *Diary) Mood() string         { return d.mood }
func (d *Diary) Images() []string     { return d.images }
func (d *Diary) CreatedAt() time.Time { return d.createdAt }
func (d *Diary) UpdatedAt() time.Time { return d.updatedAt }
