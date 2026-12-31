// Package tweet 定义推文聚合的领域模型（PRD-0013）。
//
// 本站正文按 Twitter/X 权重计字（标准短推 280，长推上限 25000，URL 固定 23，自定义表情 2）、
// 上传图片上限 4 张；也可仅引用本站推文或共享 X 原文。
// 三条领域规则：
//   - 即发即出：无先审后发状态机，创建即对公众可见
//   - 不可编辑：聚合根无 Update 路径，反悔 = 删除重发
//   - 物理删除：无软删，删除后点赞/评论由 DB 级联清理
package tweet

import (
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"violet-api/internal/domain/shared"
)

// 内容不变量上限
const (
	// MaxImages 图片数量上限
	MaxImages = 4
)

// TweetCreated 推文已创建事件
//
// 订阅者：审计服务。Excerpt 供审计列表可读展示（截断的前缀，非全文）。
type TweetCreated struct {
	shared.BaseEvent
	// AuthorID 作者 ID
	AuthorID shared.ID
	// Excerpt 正文前缀快照
	Excerpt string
}

// NewTweetCreated 构造推文创建事件
func NewTweetCreated(t *Tweet) TweetCreated {
	return TweetCreated{
		BaseEvent: shared.NewBaseEvent("tweet.created", t.id),
		AuthorID:  t.authorID,
		Excerpt:   t.NotificationExcerpt(),
	}
}

// TweetDeleted 推文已删除事件
//
// 物理删除后聚合根不复存在，事件由应用层手动构造发布。
// AuthorID 记录原作者（管理员删他人推文时与操作者不同），Excerpt 供审计追溯。
type TweetDeleted struct {
	shared.BaseEvent
	// AuthorID 原作者 ID
	AuthorID shared.ID
	// Excerpt 正文前缀快照
	Excerpt string
}

// NewTweetDeleted 构造推文删除事件
func NewTweetDeleted(t *Tweet) TweetDeleted {
	return TweetDeleted{
		BaseEvent: shared.NewBaseEvent("tweet.deleted", t.id),
		AuthorID:  t.authorID,
		Excerpt:   t.NotificationExcerpt(),
	}
}

// excerptLen 审计快照的正文截断长度（rune）
const excerptLen = 50

var hashtagRegex = regexp.MustCompile(`#([^#\r\n]{1,50})#`)

// ExtractHashtags 从正文中提取 #话题# 标签，规范化为小写并按首次出现顺序去重。
func ExtractHashtags(content string) []string {
	matches := hashtagRegex.FindAllStringSubmatch(content, -1)
	if len(matches) == 0 {
		return []string{}
	}
	result := make([]string, 0, len(matches))
	seen := make(map[string]bool, len(matches))
	for _, m := range matches {
		if len(m) < 2 {
			continue
		}
		raw := strings.TrimSpace(m[1])
		if raw == "" {
			continue
		}
		normalized := strings.ToLower(raw)
		if !seen[normalized] {
			seen[normalized] = true
			result = append(result, normalized)
		}
	}
	return result
}

// excerpt 取正文前缀快照（rune 安全截断）
func excerpt(content string) string {
	runes := []rune(content)
	if len(runes) <= excerptLen {
		return content
	}
	return string(runes[:excerptLen]) + "…"
}

// ImageRef 推文图片引用：发布时快照的访问 URL 与尺寸。
//
// 尺寸来自 uploads 表（上传时已解码），随推文一起快照——推文不可编辑，
// 后续文件替换不改变已发推文的展示；历史数据可能缺尺寸（nil），展示层退方格。
type ImageRef struct {
	// url 上传文件的访问 URL（/uploads/...），发布时校验归属作者
	url string
	// width 图片宽度像素；历史数据可能为 nil
	width *int
	// height 图片高度像素；历史数据可能为 nil
	height *int
}

// NewImageRef 构造带尺寸的图片引用。
func NewImageRef(url string, width, height *int) ImageRef {
	return ImageRef{url: url, width: width, height: height}
}

// URL 图片访问地址。
func (r ImageRef) URL() string { return r.url }

// Width 图片宽度像素，可为 nil。
func (r ImageRef) Width() *int { return r.width }

// Height 图片高度像素，可为 nil。
func (r ImageRef) Height() *int { return r.height }

// ImageURLs 提取图片引用的 URL 列表（归属校验等只关心地址的场景）。
func ImageURLs(images []ImageRef) []string {
	urls := make([]string, 0, len(images))
	for _, img := range images {
		urls = append(urls, img.url)
	}
	return urls
}

// Tweet 推文聚合根。
//
// 不变量：
//   - content trim 后权重长度 ≤MaxWeightedLength（25000，Twitter/X 标准）且原始字符 ≤MaxRawRunes；与 images 及 quoteOf 至少其一非空
//   - images ≤4 张，元素为上传文件的访问 URL（/uploads/...）
//   - authorID 创建时固定，无 setter（无变更路径）
//   - 无 Update 方法：不可编辑由聚合根层面保证（编译期无法改内容）
type Tweet struct {
	shared.AggregateRoot
	// id 推文唯一标识
	id shared.ID
	// authorID 作者用户 ID（创建时固定，不可变）
	authorID shared.ID
	// content 纯文本正文（trim 后存储；可与 images/quoteOf 其一为空）
	content string
	// images 图片引用列表（≤4 张；URL 与尺寸在发布时快照，归属校验在应用层）
	images []ImageRef
	// quoteOf 转发引用的推文 ID（可选）
	quoteOf *shared.ID
	// publication 外部来源关联与本次发布的幂等标识，创建后固定。
	publication Publication
	// likeCount 点赞冗余计数（tweet_likes 表是唯一数据源，此列服务列表性能）
	likeCount int
	// viewCount 公开浏览计数，由仓储原子自增。
	viewCount int64
	// timestamps 创建/更新时间（无 Update 路径，updated_at 实际恒等于 created_at）
	timestamps shared.Timestamps
	// hiddenAt 隐藏时刻；非空时只有作者本人与管理员能看到。
	hiddenAt *time.Time
	// pinnedAt 置顶时刻；全站同时最多一条。
	pinnedAt *time.Time
}

// NewTweet 创建新推文。
//
// content 先 trim 再校验：纯空白正文视为空，无图片无引用时拒绝。
// 创建成功记录 TweetCreated 事件（应用层 Save 后发布）。
func NewTweet(authorID shared.ID, content string, images []ImageRef, quoteOf *shared.ID, publication ...Publication) (*Tweet, error) {
	var pub Publication
	if len(publication) > 0 {
		pub = publication[0]
	}
	if quoteOf != nil && pub.ExternalTweetID != nil {
		return nil, shared.Validation("本站引用与 X 原文不能同时指定")
	}
	content = strings.TrimSpace(content)
	if content == "" && len(images) == 0 && quoteOf == nil && pub.ExternalTweetID == nil {
		return nil, shared.Validation("推文内容、图片、引用与 X 原文至少包含一项")
	}
	if WeightedLength(content) > MaxWeightedLength || utf8.RuneCountInString(content) > MaxRawRunes {
		return nil, shared.Validation(fmt.Sprintf("推文内容不能超过 %d 权重字符", MaxWeightedLength))
	}
	if len(images) > MaxImages {
		return nil, shared.Validation("推文图片最多 4 张")
	}
	for _, img := range images {
		if strings.TrimSpace(img.url) == "" {
			return nil, shared.Validation("推文图片 URL 不能为空")
		}
	}
	if images == nil {
		images = []ImageRef{}
	}

	now := time.Now()
	t := &Tweet{
		id:          shared.NewID(),
		authorID:    authorID,
		content:     content,
		images:      images,
		quoteOf:     quoteOf,
		publication: pub,
		timestamps:  shared.Timestamps{CreatedAt: now, UpdatedAt: now},
	}
	t.RecordEvent(NewTweetCreated(t))
	return t, nil
}

// ReconstructTweet 从持久化数据重建推文（无校验、无副作用、不记录事件）。
func ReconstructTweet(
	id, authorID shared.ID,
	content string,
	images []ImageRef,
	quoteOf *shared.ID,
	likeCount int,
	viewCount int64,
	createdAt, updatedAt time.Time,
	publication ...Publication,
) *Tweet {
	var pub Publication
	if len(publication) > 0 {
		pub = publication[0]
	}
	if images == nil {
		images = []ImageRef{}
	}
	return &Tweet{
		id:          id,
		authorID:    authorID,
		content:     content,
		images:      images,
		quoteOf:     quoteOf,
		publication: pub,
		likeCount:   likeCount,
		viewCount:   viewCount,
		timestamps:  shared.Timestamps{CreatedAt: createdAt, UpdatedAt: updatedAt},
	}
}

// 访问器（无 setter：不可编辑）
func (t *Tweet) ID() shared.ID               { return t.id }
func (t *Tweet) AuthorID() shared.ID         { return t.authorID }
func (t *Tweet) Content() string             { return t.content }
func (t *Tweet) Images() []ImageRef          { return t.images }
func (t *Tweet) QuoteOf() *shared.ID         { return t.quoteOf }
func (t *Tweet) LikeCount() int              { return t.likeCount }
func (t *Tweet) ViewCount() int64            { return t.viewCount }
func (t *Tweet) CreatedAt() time.Time        { return t.timestamps.CreatedAt }
func (t *Tweet) UpdatedAt() time.Time        { return t.timestamps.UpdatedAt }
func (t *Tweet) Hashtags() []string          { return ExtractHashtags(t.content) }
func (t *Tweet) Publication() Publication    { return t.publication }
func (t *Tweet) ExternalTweetID() *shared.ID { return t.publication.ExternalTweetID }

// NotificationExcerpt 不在通知中保存外部正文，保证撤回后没有遗留摘录。
func (t *Tweet) NotificationExcerpt() string {
	if t.content == "" && t.ExternalTweetID() != nil {
		return "转发了一条 X 推文"
	}
	return excerpt(t.content)
}

// TweetLiked 推文被点赞事件。
//
// 仅首次点赞发布（重复点赞幂等不再发事件），供通知订阅者提醒作者。
// AuthorID 是被通知人，ActorID 是点赞者；自赞由订阅者过滤。
type TweetLiked struct {
	shared.BaseEvent
	// AuthorID 推文作者 ID（通知接收者）
	AuthorID shared.ID
	// ActorID 点赞者 ID
	ActorID shared.ID
	// Excerpt 推文正文前缀快照（通知正文用，不实时回查推文）
	Excerpt string
}

// NewTweetLiked 构造推文点赞事件。
func NewTweetLiked(t *Tweet, actorID shared.ID) TweetLiked {
	return TweetLiked{
		BaseEvent: shared.NewBaseEvent("tweet.liked", t.id),
		AuthorID:  t.authorID,
		ActorID:   actorID,
		Excerpt:   t.NotificationExcerpt(),
	}
}

// TweetQuoted 推文被引用转发事件。
//
// 被引用推文的作者是接收者，AggregateID 指向被引用推文（通知点开落到原推文）。
type TweetQuoted struct {
	shared.BaseEvent
	// AuthorID 被引用推文作者 ID（通知接收者）
	AuthorID shared.ID
	// ActorID 发起引用转发的用户 ID
	ActorID shared.ID
	// QuoteTweetID 新产生的引用推文 ID
	QuoteTweetID shared.ID
	// Excerpt 被引用推文正文前缀快照
	Excerpt string
	// QuoteExcerpt 引用推文自身的正文前缀快照（纯转发无评论语时为空串）
	QuoteExcerpt string
}

// NewTweetQuoted 构造推文被引用事件。
// quoted 是被引用的原推文，quote 是刚创建的引用推文。
func NewTweetQuoted(quoted, quote *Tweet) TweetQuoted {
	return TweetQuoted{
		BaseEvent:    shared.NewBaseEvent("tweet.quoted", quoted.id),
		AuthorID:     quoted.authorID,
		ActorID:      quote.authorID,
		QuoteTweetID: quote.id,
		Excerpt:      quoted.NotificationExcerpt(),
		QuoteExcerpt: quote.NotificationExcerpt(),
	}
}
