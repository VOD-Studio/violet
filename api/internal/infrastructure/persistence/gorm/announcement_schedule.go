package gorm

import (
	"context"
	"time"

	"gorm.io/gorm"

	"violet-api/internal/domain/announcement"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// 排期状态谓词，与 Announcement.ScheduleState 一一对应；起止均含边界。
// 每个 ? 都是判定时刻，参数个数见 announcementStateArgs。
const (
	announcementLiveSQL      = "is_active = TRUE AND (start_time IS NULL OR start_time <= ?) AND (end_time IS NULL OR end_time >= ?)"
	announcementScheduledSQL = "is_active = TRUE AND start_time IS NOT NULL AND start_time > ?"
	announcementEndedSQL     = "is_active = TRUE AND (start_time IS NULL OR start_time <= ?) AND end_time IS NOT NULL AND end_time < ?"
	announcementInactiveSQL  = "is_active = FALSE"
)

// announcementStateClause 返回状态谓词及其参数；未知状态返回空串。
func announcementStateClause(state string, now time.Time) (string, []any) {
	switch state {
	case announcement.StateLive:
		return announcementLiveSQL, []any{now, now}
	case announcement.StateScheduled:
		return announcementScheduledSQL, []any{now}
	case announcement.StateEnded:
		return announcementEndedSQL, []any{now, now}
	case announcement.StateInactive:
		return announcementInactiveSQL, nil
	default:
		return "", nil
	}
}

func (r *AnnouncementRepository) keywordScope(ctx context.Context, keyword string) *gorm.DB {
	query := r.db.WithContext(ctx).Model(&model.Announcement{})
	if keyword != "" {
		like := "%" + likeEscaper.Replace(keyword) + "%"
		// 文章型公告的正文在 content_md 或 content_html（编辑器只存 HTML），content 为空；
		// 几种存法都要能按正文搜到。
		query = query.Where("(LOWER(title) LIKE LOWER(?) ESCAPE '\\' OR LOWER(content) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(content_md, '')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(content_html, '')) LIKE LOWER(?) ESCAPE '\\')", like, like, like, like)
	}
	return query
}

// FindFilteredPage 按排期状态与关键字分页查找公告。
func (r *AnnouncementRepository) FindFilteredPage(ctx context.Context, filter announcement.ListFilter, q domainshared.PageQuery) (domainshared.PageResult[*announcement.Announcement], error) {
	filter = filter.Normalize()
	q = q.Normalize()
	query := r.keywordScope(ctx, filter.Keyword)
	if clause, args := announcementStateClause(filter.State, filter.Now); clause != "" {
		query = query.Where(clause, args...)
	}
	var pos []model.Announcement
	total, err := countAndFind(query.Order("sort_order ASC, created_at DESC, id ASC"), q, &pos, "公告")
	if err != nil {
		return domainshared.PageResult[*announcement.Announcement]{}, err
	}
	result := make([]*announcement.Announcement, 0, len(pos))
	for _, po := range pos {
		result = append(result, announcementPOToDomain(po))
	}
	return domainshared.NewPageResult(q, result, total), nil
}

// CountByState 按关键字统计各排期状态的公告数。
func (r *AnnouncementRepository) CountByState(ctx context.Context, keyword string, now time.Time) (announcement.StateCounts, error) {
	var row announcement.StateCounts
	err := r.keywordScope(ctx, keyword).
		Select(`COUNT(*) AS "all",
			COALESCE(SUM(CASE WHEN `+announcementLiveSQL+` THEN 1 ELSE 0 END), 0) AS live,
			COALESCE(SUM(CASE WHEN `+announcementScheduledSQL+` THEN 1 ELSE 0 END), 0) AS scheduled,
			COALESCE(SUM(CASE WHEN `+announcementEndedSQL+` THEN 1 ELSE 0 END), 0) AS ended,
			COALESCE(SUM(CASE WHEN `+announcementInactiveSQL+` THEN 1 ELSE 0 END), 0) AS inactive`,
			now, now, now, now, now).
		Scan(&row).Error
	if err != nil {
		return announcement.StateCounts{}, domainshared.Internal("统计公告排期状态失败", err)
	}
	return row, nil
}
