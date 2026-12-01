package gorm

import (
	"context"
	"fmt"
	"strings"
	"time"

	"blog-api/internal/domain/shared"
	"blog-api/internal/domain/stats"
)

// 查询片段只取自固定白名单；拼接用户的面板名、权限或 SQL 标识符都不安全。
var navigationSources = map[stats.NavigationMetric]string{
	stats.TodayViews:    "post_views WHERE created_at >= ?",
	stats.Posts:         "posts WHERE deleted_at IS NULL",
	stats.Notes:         "notes",
	stats.Series:        "series",
	stats.Galleries:     "galleries",
	stats.Projects:      "projects",
	stats.Tags:          "tags",
	stats.Subscriptions: "subscriptions WHERE consecutive_failures > 0",
	stats.Comments:      "comments WHERE status = 'pending'",
	stats.FriendLinks:   "friendlinks WHERE status = 'pending'",
	stats.Announcements: "announcements WHERE is_active AND (start_time IS NULL OR start_time <= ?) AND (end_time IS NULL OR end_time >= ?)",
	stats.Media:         "files WHERE deleted_at IS NULL",
	stats.Emojis:        "emojis",
	stats.CustomEmojis:  "custom_emojis WHERE deleted_at IS NULL",
	stats.Music:         "music_featured_playlists",
	stats.Personas:      "personas",
	stats.Bots:          "chat_bots",
	stats.Users:         "users WHERE deleted_at IS NULL",
	stats.Roles:         "roles",
	stats.Permissions:   "permissions WHERE type = 'action'",
	stats.Presence:      "presence_devices",
	stats.Tokens:        "api_tokens WHERE user_id = ?",
	stats.Logs:          "audit_events",
}

// ReadNavigation 在同一条语句中读取已授权的计数和至多一篇可编辑草稿。
// UNION ALL 的每条计数分支只返回聚合结果；没有可见来源时无需访问数据库。
func (s *StatsStore) ReadNavigation(ctx context.Context, scope stats.NavigationScope) (map[stats.NavigationMetric]int64, *stats.NavigationDraft, error) {
	counts := make(map[stats.NavigationMetric]int64, len(scope.Metrics))
	if len(scope.Metrics) == 0 && !scope.IncludeDraft {
		return counts, nil, nil
	}
	var query strings.Builder
	args := make([]any, 0, len(scope.Metrics)+4)
	now := time.Now()
	for i, m := range scope.Metrics {
		source, ok := navigationSources[m]
		if !ok {
			return nil, nil, shared.Internal("未知的导航计数", fmt.Errorf("metric: %q", m))
		}
		if i != 0 {
			query.WriteString(" UNION ALL ")
		}
		query.WriteString("SELECT ?::text AS metric, COUNT(*) AS total, '' AS id, '' AS title FROM ")
		query.WriteString(source)
		args = append(args, string(m))
		switch m {
		case stats.TodayViews:
			args = append(args, time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()))
		case stats.Announcements:
			args = append(args, now, now)
		case stats.Tokens:
			args = append(args, scope.ActorID.UUID())
		}
	}
	if scope.IncludeDraft {
		if query.Len() > 0 {
			query.WriteString(" UNION ALL ")
		}
		query.WriteString("(SELECT '', 0, id::text, title FROM posts WHERE status = 'draft' AND deleted_at IS NULL ")
		if scope.EditOthers {
			query.WriteString("ORDER BY (author_id = ?) DESC, ")
		} else {
			query.WriteString("AND author_id = ? ORDER BY ")
		}
		query.WriteString("updated_at DESC, id DESC LIMIT 1)")
		args = append(args, scope.ActorID.UUID())
	}
	rows, err := s.db.WithContext(ctx).Raw(query.String(), args...).Rows()
	if err != nil {
		return nil, nil, shared.Internal("查询导航统计失败", err)
	}
	defer rows.Close()
	var draft *stats.NavigationDraft
	for rows.Next() {
		var metric stats.NavigationMetric
		var n int64
		var id, title string
		if err := rows.Scan(&metric, &n, &id, &title); err != nil {
			return nil, nil, shared.Internal("读取导航统计失败", err)
		}
		if id != "" {
			draft = &stats.NavigationDraft{ID: id, Title: title}
		} else {
			counts[metric] = n
		}
	}
	if err := rows.Err(); err != nil {
		return nil, nil, shared.Internal("读取导航统计失败", err)
	}
	return counts, draft, nil
}
