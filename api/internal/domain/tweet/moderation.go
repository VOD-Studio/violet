package tweet

import (
	"context"
	"time"

	"violet-api/internal/domain/shared"
)

// 推文的置顶与隐藏是站点运营状态，不改变「不可编辑、物理删除」的内容规则：
//   - 隐藏：对他人不可见，作者本人仍可见，可以恢复；隐藏会同时取消置顶。
//   - 置顶：全站同时最多一条，新置顶替换旧的；已隐藏的推文不能置顶。

// ErrPinHidden 已隐藏的推文不能置顶。
var ErrPinHidden = shared.Conflict("已隐藏的推文不能置顶，请先恢复显示")

// WithModeration 由仓储在重建时附上运营状态。
func (t *Tweet) WithModeration(hiddenAt, pinnedAt *time.Time) *Tweet {
	t.hiddenAt = hiddenAt
	t.pinnedAt = pinnedAt
	return t
}

// HiddenAt 隐藏时刻；未隐藏为 nil。
func (t *Tweet) HiddenAt() *time.Time { return t.hiddenAt }

// PinnedAt 置顶时刻；未置顶为 nil。
func (t *Tweet) PinnedAt() *time.Time { return t.pinnedAt }

// IsHidden 推文是否已隐藏。
func (t *Tweet) IsHidden() bool { return t.hiddenAt != nil }

// IsPinned 推文是否置顶。
func (t *Tweet) IsPinned() bool { return t.pinnedAt != nil }

// VisibleTo 隐藏的推文只对作者本人可见；moderator 表示操作者有隐藏权限。
func (t *Tweet) VisibleTo(viewerID string, moderator bool) bool {
	return !t.IsHidden() || moderator || (viewerID != "" && viewerID == t.authorID.String())
}

// ModerationAction 运营操作类型，供审计区分。
type ModerationAction string

const (
	ActionPin     ModerationAction = "pin"
	ActionUnpin   ModerationAction = "unpin"
	ActionHide    ModerationAction = "hide"
	ActionRestore ModerationAction = "restore"
)

// TweetModerated 推文被置顶、取消置顶、隐藏或恢复。订阅者：审计服务。
type TweetModerated struct {
	shared.BaseEvent
	Action   ModerationAction
	AuthorID shared.ID
	Excerpt  string
}

// NewTweetModerated 构造运营事件。
func NewTweetModerated(t *Tweet, action ModerationAction) TweetModerated {
	return TweetModerated{
		BaseEvent: shared.NewBaseEvent("tweet."+string(action), t.id),
		Action:    action,
		AuthorID:  t.authorID,
		Excerpt:   t.NotificationExcerpt(),
	}
}

// AdminTab 后台推文列表的分组。
type AdminTab string

const (
	TabAll      AdminTab = "all"      // 未隐藏的全部推文
	TabMine     AdminTab = "mine"     // 操作者本人发的、未隐藏
	TabOthers   AdminTab = "others"   // 读者发的本站推文、未隐藏
	TabHidden   AdminTab = "hidden"   // 已隐藏
	TabExternal AdminTab = "external" // 共享的 X 原文，未隐藏
)

// ParseAdminTab 解析分组；空串视为全部。
func ParseAdminTab(raw string) (AdminTab, bool) {
	switch AdminTab(raw) {
	case "", TabAll:
		return TabAll, true
	case TabMine, TabOthers, TabHidden, TabExternal:
		return AdminTab(raw), true
	}
	return "", false
}

// AdminFilter 后台推文列表条件。
type AdminFilter struct {
	Tab      AdminTab
	ViewerID shared.ID // 「我的 / 读者的」以操作者区分
	Keyword  string    // 匹配正文与作者用户名、昵称
}

// AdminCounts 各分组数量，忽略分组本身但遵循关键词。
type AdminCounts struct {
	All      int64 `json:"all"`
	Mine     int64 `json:"mine"`
	Others   int64 `json:"others"`
	Hidden   int64 `json:"hidden"`
	External int64 `json:"external"`
}

// ModerationRepository 推文运营状态的读写端口。
type ModerationRepository interface {
	// FindPinned 返回当前置顶且未隐藏的推文；没有时返回 nil。
	FindPinned(ctx context.Context) (*Tweet, error)
	// Pin 置顶一条推文并取消原置顶，返回被替换的推文（可能为 nil）。
	Pin(ctx context.Context, id shared.ID, at time.Time) (*Tweet, error)
	// Unpin 取消置顶；未置顶时返回 false。
	Unpin(ctx context.Context, id shared.ID) (bool, error)
	// SetHidden 批量隐藏或恢复，返回状态确实改变的推文；隐藏同时取消置顶。
	SetHidden(ctx context.Context, ids []shared.ID, hidden bool, at time.Time) ([]*Tweet, error)
	// FindHiddenIDs 返回给定 ID 中已隐藏的那些。
	FindHiddenIDs(ctx context.Context, ids []shared.ID) (map[string]bool, error)
	// FindByAuthorIncludingHidden 作者本人看自己的主页时包含已隐藏的推文。
	FindByAuthorIncludingHidden(ctx context.Context, authorID shared.ID, cursor *Cursor, limit int) ([]*Tweet, error)
	// FindAdminPage 后台列表，按发布时间倒序分页。
	FindAdminPage(ctx context.Context, filter AdminFilter, q shared.PageQuery) (shared.PageResult[*Tweet], error)
	// CountAdmin 后台各分组数量。
	CountAdmin(ctx context.Context, filter AdminFilter) (AdminCounts, error)
}
