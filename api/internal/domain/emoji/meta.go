package emoji

// EmojiSize 表情尺寸（B站 meta.size 语义）。
// 用 int 基础类型而非强类型转换：B站未来可能新增取值，按「容错存储」原则未知值照存。
type EmojiSize int

// B站已知的表情尺寸取值。
const (
	SizeSmall EmojiSize = 1 // 小
	SizeLarge EmojiSize = 2 // 大
)

// IsValid 判断尺寸是否为已知取值。仅用于业务校验，不用于拉取过滤。
func (s EmojiSize) IsValid() bool {
	switch s {
	case SizeSmall, SizeLarge:
		return true
	}
	return false
}

// EmojiType 表情获取门槛类型（B站 emote.type 语义）。
// 用 int 基础类型而非强类型转换：未知值容错存储，不阻断重拉取。
type EmojiType int

// B站已知的表情门槛取值。
const (
	TypeNormal     EmojiType = 1 // 普通
	TypeVIP        EmojiType = 2 // 会员专属
	TypePurchased  EmojiType = 3 // 购买所得
	TypeText       EmojiType = 4 // 颜文字
	TypeCombinable EmojiType = 8 // 可拼接组合表情
)

// IsValid 判断门槛类型是否为已知取值。仅用于业务校验，不用于拉取过滤。
func (t EmojiType) IsValid() bool {
	switch t {
	case TypeNormal, TypeVIP, TypePurchased, TypeText, TypeCombinable:
		return true
	}
	return false
}

// GroupType 表情分组类型（分组级，区别于单表情的 EmojiType）。
// 1=文字（颜文字组），2=图片。决定 EmojiPicker 的列数与渲染策略。
type GroupType int

// 分组类型已知取值。
const (
	GroupTypeText  GroupType = 1 // 文字组（颜文字）
	GroupTypeImage GroupType = 2 // 图片组
)

// IsValid 判断分组类型是否为已知取值。
func (g GroupType) IsValid() bool {
	switch g {
	case GroupTypeText, GroupTypeImage:
		return true
	}
	return false
}

// EmojiMeta 表情元数据值对象（不可变）。
// 源自 B站 emote 的 meta 子对象与顶层 type 字段，承载只读展示属性。
// 别名用于搜索/补全，尺寸/类型用于渲染与门槛展示；当前不参与过滤。
type EmojiMeta struct {
	// alias 别名（搜索/补全匹配用）
	alias string
	// size 尺寸（SizeSmall 小 / SizeLarge 大），picker 渲染列数依据
	size EmojiSize
	// typ 获取门槛类型（普通/会员专属/购买/颜文字/可拼接），仅展示与行为判定
	typ EmojiType
	// combinable 是否显式标记为可拼接行内表情（供自定义分组/表情启用无缝拼接）
	combinable bool
}

// ReconstructEmojiMeta 从持久化或拉取数据重建表情元数据。
func ReconstructEmojiMeta(alias string, size EmojiSize, typ EmojiType) EmojiMeta {
	return EmojiMeta{alias: alias, size: size, typ: typ}
}

// WithCombinable 返回附带可拼接标记的新 EmojiMeta 副本（值对象不可变）。
func (m EmojiMeta) WithCombinable(combinable bool) EmojiMeta {
	m.combinable = combinable
	return m
}

func (m EmojiMeta) Alias() string    { return m.alias }
func (m EmojiMeta) Size() EmojiSize  { return m.size }
func (m EmojiMeta) Type() EmojiType  { return m.typ }
func (m EmojiMeta) Combinable() bool { return m.combinable }

// IsCombinable 判断元数据自身是否表示可拼接行内表情（显式标记或 B站 type=8）。
func (m EmojiMeta) IsCombinable() bool {
	return m.typ != TypeText && (m.combinable || m.typ == TypeCombinable)
}

// IsCombinableInGroup 结合所属分组元数据判断是否按可拼接行内表情处理。
func (m EmojiMeta) IsCombinableInGroup(groupMeta EmojiMeta) bool {
	if m.typ == TypeText {
		return false
	}
	return m.IsCombinable() || groupMeta.IsCombinable()
}
