package stats

import (
	"context"

	"violet-api/internal/domain/permission"
	"violet-api/internal/domain/stats"
)

// OverviewQuery 在聚合前裁剪资源范围；基础门禁由后台路由负责。
type OverviewQuery struct {
	reader stats.OverviewReader
	perms  PermissionChecker
}

func NewOverviewQuery(reader stats.OverviewReader, perms PermissionChecker) *OverviewQuery {
	return &OverviewQuery{reader: reader, perms: perms}
}

// Get 仅接受会话角色及 root 标记，不接受客户端指定要查询的资源。
func (q *OverviewQuery) Get(ctx context.Context, role string, root bool) (stats.OverviewStats, error) {
	return q.reader.ReadOverview(ctx, stats.OverviewScope{
		Comments: q.perms.HasPermission(role, root, permission.CommentView.String()),
		Posts:    q.perms.HasPermission(role, root, permission.PostView.String()),
	})
}
