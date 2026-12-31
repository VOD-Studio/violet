package note

import "violet-api/internal/domain/shared"

// Type 为作者声明的笔记形态类别，与发布状态无关。
//
// 推荐形态：
//   - TypeQuick（随记）：轻记录、碎片、摘录与灵感，时间线直出正文
//   - TypeTopic（主题笔记）：结构化小文档，含小节目录（TOC）与更新日期
//   - TypePitfall（踩坑）：含现象/根因/修法/代码/解决状态的结构化排障记录
//
// 历史类型（TypeUnclassified / TypeIdea / TypeExcerpt）原样保留，在公开流按随记归类展示。
type Type string

const (
	TypeUnclassified Type = "unclassified"
	TypeQuick        Type = "quick"
	TypeTopic        Type = "topic"
	TypePitfall      Type = "pitfall"
	TypeIdea         Type = "idea"
	TypeExcerpt      Type = "excerpt"
)

func (t Type) IsValid() bool {
	switch t {
	case TypeUnclassified, TypeQuick, TypeTopic, TypePitfall, TypeIdea, TypeExcerpt:
		return true
	default:
		return false
	}
}

// IsQuickLike 判定该类型在公开筛选中是否归属「随记」大类（含历史未分类、想法、摘录）。
func (t Type) IsQuickLike() bool {
	switch t {
	case TypeQuick, TypeUnclassified, TypeIdea, TypeExcerpt:
		return true
	default:
		return false
	}
}

// QuickLikeTypes 返回公开「随记」筛选覆盖的全部底层类型值。
func QuickLikeTypes() []string {
	return []string{string(TypeQuick), string(TypeUnclassified), string(TypeIdea), string(TypeExcerpt)}
}

// Pitfall 是踩坑手记中独立于正文的记录。
type Pitfall struct {
	// Symptom 现象；空串表示未填写。
	Symptom string
	// Cause 根因；空串表示未查明或未填写。
	Cause string
	// Remedy 修法；空串表示未填写。
	Remedy string
	// Resolved 由作者明确标记是否解决，不根据修法推断。
	Resolved bool
	// Code 供阅读者复制的原始代码，保留空格和换行。
	Code string
}

// Journal 描述笔记的形态分类、所属笔记本、关联项目与踩坑结构化字段。
type Journal struct {
	// Type 笔记形态；历史记录与未分类记录使用 TypeUnclassified。
	Type Type
	// ProjectID nil 表示未关联公开项目。
	ProjectID *shared.ID
	// NotebookID nil 表示不属于任何笔记本。
	NotebookID *shared.ID
	// NotebookOrder 在所属笔记本中的顺序值（升序排列，默认 0）。
	NotebookOrder int
	// Pitfall 仅踩坑手记有值。
	Pitfall *Pitfall
}

func (j Journal) validate() error {
	if !j.Type.IsValid() {
		return shared.BadRequest("笔记类型无效")
	}
	if (j.Type == TypePitfall) != (j.Pitfall != nil) {
		return shared.BadRequest("仅踩坑类型必须包含踩坑信息")
	}
	return nil
}

// PublishedProject 是公开笔记允许展示的项目摘要。
type PublishedProject struct {
	// ID 与项目筛选使用同一标识。
	ID shared.ID
	// Title 项目公开名称，随项目改名更新。
	Title string
}

// PublishedNotebook 是公开笔记允许展示的所属笔记本摘要。
type PublishedNotebook struct {
	// ID 笔记本唯一标识（公开地址 /notes/book/{id}）。
	ID shared.ID
	// Title 笔记本名称。
	Title string
}
