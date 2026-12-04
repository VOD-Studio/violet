package stats

import (
	"context"

	"violet-api/internal/domain/permission"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/stats"
)

// PermissionChecker 沿用后台路由的角色权限缓存与 root 通配语义。
type PermissionChecker interface {
	HasPermission(role string, isRoot bool, codes ...string) bool
}

// NavigationQuery 为一个会话裁剪统计范围，再向读侧请求实际需要的投影。
type NavigationQuery struct {
	reader stats.NavigationReader
	perms  PermissionChecker
}

// NewNavigationQuery 使用与路由一致的权限检查器为读侧限定可查询范围。
func NewNavigationQuery(reader stats.NavigationReader, perms PermissionChecker) *NavigationQuery {
	return &NavigationQuery{reader: reader, perms: perms}
}

// NavigationDTO 中缺少键表示该指标不适用或不可见，不等价于零。
type NavigationDTO struct {
	Counts  map[stats.NavigationMetric]int64  `json:"counts"`
	Pending map[stats.NavigationSection]int64 `json:"pending"`
	Draft   *stats.NavigationDraft            `json:"draft,omitempty"`
}

type navigationCounter struct {
	metric stats.NavigationMetric
	access permission.Code
}

var panelCounters = map[stats.NavigationSection][]navigationCounter{
	stats.Overview: {{stats.TodayViews, permission.AdminAccess}},
	stats.Content: {
		{stats.Posts, permission.PostView}, {stats.Notes, permission.NoteView}, {stats.Series, permission.SeriesView},
		{stats.Galleries, permission.GalleryView}, {stats.Projects, permission.ProjectView}, {stats.Tags, permission.TagView},
	},
	stats.Interaction: {{stats.Announcements, permission.AnnouncementView}},
	stats.Resources: {
		{stats.Media, permission.MediaView}, {stats.Emojis, permission.EmojiView},
		{stats.CustomEmojis, permission.CustomEmojiManage}, {stats.Music, permission.MusicView},
	},
	stats.Management: {
		{stats.Personas, permission.PersonaView}, {stats.Bots, permission.ChatBotManage}, {stats.Users, permission.UserView},
		{stats.Roles, permission.RoleView}, {stats.Permissions, permission.RoleView}, {stats.Presence, permission.PresenceView},
		{stats.Tokens, permission.MCPManageTokens}, {stats.Logs, permission.LogView},
	},
}

// 待办在所有面板都参与角标，仅概览与所属面板可见对应栏目明细。
var pendingCounters = [...]struct {
	navigationCounter
	section stats.NavigationSection
}{
	{navigationCounter{stats.Comments, permission.CommentView}, stats.Interaction},
	{navigationCounter{stats.FriendLinks, permission.FriendLinkView}, stats.Interaction},
	{navigationCounter{stats.Subscriptions, permission.SubscriptionManage}, stats.Content},
}

// Get 的身份参数仅取自已认证的会话；section 没有缺省值。
func (q *NavigationQuery) Get(ctx context.Context, section stats.NavigationSection, actorID, role string, root bool) (NavigationDTO, error) {
	counters, ok := panelCounters[section]
	if !ok {
		return NavigationDTO{}, shared.BadRequest("无效的导航分区")
	}
	id, err := shared.ParseID(actorID)
	if err != nil {
		return NavigationDTO{}, shared.Unauthorized("缺少有效的会话身份")
	}
	has := func(code permission.Code) bool { return q.perms.HasPermission(role, root, code.String()) }
	scope := stats.NavigationScope{ActorID: id, Metrics: make([]stats.NavigationMetric, 0, len(counters)+len(pendingCounters))}
	for _, c := range counters {
		if has(c.access) {
			scope.Metrics = append(scope.Metrics, c.metric)
			if c.metric == stats.Posts {
				scope.IncludeDraft = true
				scope.EditOthers = has(permission.PostUpdate)
			}
		}
	}
	for _, c := range pendingCounters {
		if has(c.access) {
			scope.Metrics = append(scope.Metrics, c.metric)
		}
	}
	counts, draft, err := q.reader.ReadNavigation(ctx, scope)
	if err != nil {
		return NavigationDTO{}, err
	}
	pending := make(map[stats.NavigationSection]int64, 2)
	for _, c := range pendingCounters {
		if n, visible := counts[c.metric]; visible {
			pending[c.section] += n
			if section != stats.Overview && section != c.section {
				delete(counts, c.metric)
			}
		}
	}
	if n, visible := counts[stats.CustomEmojis]; visible {
		counts[stats.Emojis] += n
		delete(counts, stats.CustomEmojis)
	}
	return NavigationDTO{Counts: counts, Pending: pending, Draft: draft}, nil
}
