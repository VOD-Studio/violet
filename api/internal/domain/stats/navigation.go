package stats

import (
	"context"

	"violet-api/internal/domain/shared"
)

// NavigationSection 限定一次读取的面板；待办角标不随面板切换。
type NavigationSection string

const (
	Overview    NavigationSection = "overview"
	Content     NavigationSection = "content"
	Interaction NavigationSection = "interaction"
	Resources   NavigationSection = "resources"
	Management  NavigationSection = "management"
)

// NavigationMetric 标识独立统计口径。两类表情分别授权，展示时才相加。
type NavigationMetric string

const (
	TodayViews    NavigationMetric = "today_views"
	Posts         NavigationMetric = "/admin/posts"
	Notes         NavigationMetric = "/admin/notes"
	Series        NavigationMetric = "/admin/series"
	Galleries     NavigationMetric = "/admin/galleries"
	Projects      NavigationMetric = "/admin/projects"
	Tags          NavigationMetric = "/admin/tags"
	Subscriptions NavigationMetric = "/admin/subscriptions"
	Comments      NavigationMetric = "/admin/comments"
	FriendLinks   NavigationMetric = "/admin/friend-links"
	Announcements NavigationMetric = "/admin/announcements"
	Media         NavigationMetric = "/admin/media"
	Emojis        NavigationMetric = "/admin/emojis"
	CustomEmojis  NavigationMetric = "custom_emojis"
	Music         NavigationMetric = "/admin/music"
	Personas      NavigationMetric = "/admin/personas"
	Bots          NavigationMetric = "/admin/chat-bots"
	Users         NavigationMetric = "/admin/users"
	Roles         NavigationMetric = "/admin/roles"
	Permissions   NavigationMetric = "/admin/permissions"
	Presence      NavigationMetric = "/admin/presence"
	Tokens        NavigationMetric = "/admin/mcp"
	Logs          NavigationMetric = "/admin/logs"
)

// NavigationScope 只包含已经鉴权的统计投影，不接受客户端传入的计数键。
type NavigationScope struct {
	// ActorID 限制本人令牌并参与草稿所有权判断。
	ActorID shared.ID
	// Metrics 是当前面板和跨面板角标所需的唯一计数来源。
	Metrics []NavigationMetric
	// IncludeDraft 为假时不得查询草稿。
	IncludeDraft bool
	// EditOthers 允许在没有本人草稿时回退到他人草稿。
	EditOthers bool
}

// NavigationDraft 是继续编辑所需的最小文章摘要，不读取正文。
type NavigationDraft struct {
	// ID 是文章编辑路由的标识。
	ID string `json:"id"`
	// Title 是当前工作稿的标题。
	Title string `json:"title"`
}

// NavigationReader 在同一快照读取指定统计；零条记录返回真实 0，失败返回错误。
type NavigationReader interface {
	ReadNavigation(context.Context, NavigationScope) (map[NavigationMetric]int64, *NavigationDraft, error)
}
