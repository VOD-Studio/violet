// Package emoji 定义表情聚合的领域模型。
package emoji

import "violet-api/internal/domain/shared"

// 表情来源类型
const (
	SourceSystem   = "system"
	SourceBilibili = "bilibili"
)

// EmojiGroup 表情分组聚合根
type EmojiGroup struct {
	shared.AggregateRoot
	// id 分组 id（来自 B站 emote 包 id）
	id int32
	// name 分组名称（picker 顶部展示）
	name string
	// source 表情来源标识（如 SourceCustom）
	source string
	// coverURL 分组封面图 URL
	coverURL string
	// sortOrder 排序序号（数值越小越靠前）
	sortOrder int
	// isEnabled 是否启用（禁用的分组不进 picker）
	isEnabled bool
	// groupType 分组类型（GroupTypeText 颜文字 / GroupTypeImage 图片），
	// 决定 EmojiPicker 的列数与渲染策略
	groupType GroupType
	// emojis 分组内的表情列表
	emojis []Emoji
	// meta 分组元数据（仅 size 有意义，picker 渲染用；alias/type 为零值）
	meta EmojiMeta
}

// Emoji 表情实体（属于分组）
type Emoji struct {
	// id 表情 id
	id int32
	// groupID 所属分组 id
	groupID int32
	// name 表情名称（B站 emote name，用于搜索/补全/语法 :name:）
	name string
	// url 表情静态图 URL
	url string
	// sourceURL 表情来源页 URL（B站 emote 详情页）
	sourceURL string
	// gifURL 表情动图 URL（hover 放大时用，图片组才有）
	gifURL string
	// textContent 颜文字纯文本内容（GroupTypeText 文字组用，复制时取此值）
	textContent string
	// sortOrder 组内排序序号
	sortOrder int
	// meta 表情元数据（别名/尺寸/门槛类型）
	meta EmojiMeta
}

// NewEmojiGroup 创建表情分组
func NewEmojiGroup(id int32, name, source string) (*EmojiGroup, error) {
	if name == "" {
		return nil, shared.BadRequest("分组名称不能为空")
	}
	if source == "" {
		source = SourceCustom
	}
	return &EmojiGroup{id: id, name: name, source: source, isEnabled: true, emojis: []Emoji{}}, nil
}

func ReconstructEmojiGroup(id int32, name, source, coverURL string, sortOrder int, isEnabled bool, groupType GroupType, emojis []Emoji, meta EmojiMeta) *EmojiGroup {
	if emojis == nil {
		emojis = []Emoji{}
	}
	return &EmojiGroup{id: id, name: name, source: source, coverURL: coverURL, sortOrder: sortOrder, isEnabled: isEnabled, groupType: groupType, emojis: emojis, meta: meta}
}

// 表情来源类型完整枚举
const (
	SourceCustom = "custom"
)

// SetEnabled 启用/禁用分组
func (g *EmojiGroup) SetEnabled(enabled bool) { g.isEnabled = enabled }

// SetGroupType 设置分组类型（文字/图片）。
func (g *EmojiGroup) SetGroupType(gt GroupType) { g.groupType = gt }

// SetSortOrder 设置排序
func (g *EmojiGroup) SetSortOrder(order int) { g.sortOrder = order }

// SetName 设置分组名称
func (g *EmojiGroup) SetName(name string) {
	if name != "" {
		g.name = name
	}
}

// SetSource 设置来源
func (g *EmojiGroup) SetSource(source string) {
	if source != "" {
		g.source = source
	}
}

// SetCoverURL 设置封面图 URL
func (g *EmojiGroup) SetCoverURL(coverURL string) {
	g.coverURL = coverURL
}

// SetEmojis 设置分组内表情列表
func (g *EmojiGroup) SetEmojis(emojis []Emoji) {
	if emojis == nil {
		emojis = []Emoji{}
	}
	g.emojis = emojis
}

// SetMeta 设置分组元数据。仅 size 有意义（picker 渲染用），alias/type 为零值。
func (g *EmojiGroup) SetMeta(meta EmojiMeta) {
	g.meta = meta
}

func (g *EmojiGroup) ID() int32            { return g.id }
func (g *EmojiGroup) Name() string         { return g.name }
func (g *EmojiGroup) Source() string       { return g.source }
func (g *EmojiGroup) CoverURL() string     { return g.coverURL }
func (g *EmojiGroup) SortOrder() int       { return g.sortOrder }
func (g *EmojiGroup) IsEnabled() bool      { return g.isEnabled }
func (g *EmojiGroup) GroupType() GroupType { return g.groupType }
func (g *EmojiGroup) Emojis() []Emoji      { return g.emojis }
func (g *EmojiGroup) Meta() EmojiMeta      { return g.meta }

// NewEmoji 创建表情（基础字段）
func NewEmoji(id, groupID int32, name, url string) Emoji {
	return Emoji{id: id, groupID: groupID, name: name, url: url}
}

// ReconstructEmoji 从持久化数据重建表情（完整字段）
func ReconstructEmoji(id, groupID int32, name, url, sourceURL, gifURL, textContent string, sortOrder int, meta EmojiMeta) Emoji {
	return Emoji{
		id: id, groupID: groupID, name: name, url: url,
		sourceURL: sourceURL, gifURL: gifURL,
		textContent: textContent, sortOrder: sortOrder,
		meta: meta,
	}
}

// Update 修改表情字段（空值不覆盖）
func (e *Emoji) Update(name, url, textContent, gifURL, sourceURL string, sortOrder int) {
	if name != "" {
		e.name = name
	}
	if url != "" {
		e.url = url
	}
	if textContent != "" {
		e.textContent = textContent
	}
	if gifURL != "" {
		e.gifURL = gifURL
	}
	if sourceURL != "" {
		e.sourceURL = sourceURL
	}
	e.sortOrder = sortOrder
}

// SetMeta 设置表情元数据。独立于 Update：meta 是结构化值对象，不适合走「空值不覆盖」。
func (e *Emoji) SetMeta(meta EmojiMeta) {
	e.meta = meta
}

func (e Emoji) ID() int32           { return e.id }
func (e Emoji) GroupID() int32      { return e.groupID }
func (e Emoji) Name() string        { return e.name }
func (e Emoji) URL() string         { return e.url }
func (e Emoji) SourceURL() string   { return e.sourceURL }
func (e Emoji) GifURL() string      { return e.gifURL }
func (e Emoji) TextContent() string { return e.textContent }
func (e Emoji) SortOrder() int      { return e.sortOrder }
func (e Emoji) Meta() EmojiMeta     { return e.meta }

// EnabledFirst 返回启用分组在前、停用分组在后的新切片，各自保持原有顺序。
// 渲染已有内容时停用分组的表情仍要能显示，但同名短码应优先取启用分组。
func EnabledFirst(groups []*EmojiGroup) []*EmojiGroup {
	out := make([]*EmojiGroup, 0, len(groups))
	for _, g := range groups {
		if g.IsEnabled() {
			out = append(out, g)
		}
	}
	for _, g := range groups {
		if !g.IsEnabled() {
			out = append(out, g)
		}
	}
	return out
}
