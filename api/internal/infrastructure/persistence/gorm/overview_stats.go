package gorm

import (
	"context"
	"database/sql"
	"fmt"

	"github.com/lib/pq"
	"gorm.io/gorm"

	"violet-api/internal/domain/settings"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/stats"
)

const overviewDayCount = 60

// ReadOverview 固定一次只读快照的时钟和可见行，使日期边界、分布及其分母一致。
func (s *StatsStore) ReadOverview(ctx context.Context, scope stats.OverviewScope) (stats.OverviewStats, error) {
	var result stats.OverviewStats
	err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		days, err := readOverviewDays(tx, scope.Comments)
		if err != nil {
			return err
		}
		result.Days = days
		result.Today = days[len(days)-1].Date
		return readOverviewTotals(tx, scope.Posts, &result)
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return stats.OverviewStats{}, shared.Internal("读取后台概览失败", err)
	}
	return result, nil
}

func readOverviewDays(tx *gorm.DB, comments bool) ([]stats.OverviewDay, error) {
	// 未授权时不访问评论表。范围谓词保留原始时间列，使浏览与发布窗口可走索引。
	commentCount, commentJoin := "NULL::bigint", ""
	if comments {
		commentCount = "COALESCE(c.n, 0)"
		commentJoin = `LEFT JOIN (
			SELECT created_at::date AS day, count(*) AS n FROM comments, bounds
			WHERE created_at >= first_day AND created_at <= CURRENT_TIMESTAMP GROUP BY 1
		) c USING (day)`
	}
	rows, err := tx.Raw(`WITH bounds AS (
		SELECT CURRENT_DATE - ?::int AS first_day, CURRENT_DATE AS today
	), calendar AS (
		SELECT first_day + offset_day AS day FROM bounds,
		generate_series(0, today - first_day) AS offset_day
	), views AS (
		SELECT created_at::date AS day, count(*) AS n FROM post_views, bounds
		WHERE created_at >= first_day AND created_at <= CURRENT_TIMESTAMP GROUP BY 1
	), ranked AS (
		SELECT published_at::date AS day, title, kind,
			row_number() OVER (PARTITION BY published_at::date ORDER BY published_at DESC, kind, source_id DESC) AS rank
		FROM publication_entries, bounds
		WHERE published_at >= first_day AND published_at <= CURRENT_TIMESTAMP
	), publications AS (
		SELECT day, count(*) AS n, array_agg(
			(CASE kind WHEN 'article' THEN '文章' WHEN 'note' THEN '手记' WHEN 'gallery' THEN '图集' END) || ' · ' || title
			ORDER BY rank) FILTER (WHERE rank <= 3) AS titles
		FROM ranked GROUP BY day
	)
	SELECT to_char(day, 'YYYY-MM-DD'), COALESCE(v.n, 0), `+commentCount+`, COALESCE(p.n, 0), COALESCE(p.titles, '{}'::text[])
	FROM calendar LEFT JOIN views v USING (day) LEFT JOIN publications p USING (day) `+commentJoin+` ORDER BY day`, overviewDayCount-1).Rows()
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	days := make([]stats.OverviewDay, 0, overviewDayCount)
	for rows.Next() {
		var day stats.OverviewDay
		if err := rows.Scan(&day.Date, &day.Views, &day.Comments, &day.Published, pq.Array(&day.Titles)); err != nil {
			return nil, err
		}
		days = append(days, day)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return days, nil
}

func readOverviewTotals(tx *gorm.DB, posts bool, result *stats.OverviewStats) error {
	// 无文章权限时只读公开文章浏览总数；允许查看文章时同一次扫描计算状态与月增。
	const goal = `(SELECT NULLIF(NULLIF(trim(value), '')::bigint, 0) FROM site_settings WHERE key = ?)`
	var err error
	if !posts {
		err = tx.Raw(`SELECT COALESCE(sum(view_count), 0), `+goal+`
			FROM posts WHERE deleted_at IS NULL AND status = 'published'`, settings.OverviewViewGoalKey).
			Row().Scan(&result.TotalViews, &result.ViewGoal)
	} else {
		p := &stats.OverviewPosts{Top: make([]stats.OverviewTopPost, 0, 3)}
		err = tx.Raw(`SELECT COALESCE(sum(view_count) FILTER (WHERE status = 'published'), 0), `+goal+`,
			count(*), count(*) FILTER (WHERE status = 'draft'), count(*) FILTER (WHERE status = 'scheduled'),
			count(*) FILTER (WHERE status = 'published'), count(*) FILTER (
				WHERE created_at >= date_trunc('month', CURRENT_TIMESTAMP) AND created_at <= CURRENT_TIMESTAMP)
			FROM posts WHERE deleted_at IS NULL`, settings.OverviewViewGoalKey).
			Row().Scan(&result.TotalViews, &result.ViewGoal, &p.Total, &p.Draft, &p.Scheduled, &p.Published, &p.MonthNew)
		if err == nil {
			err = tx.Raw(`SELECT id, slug, title, view_count AS views FROM posts
				WHERE deleted_at IS NULL AND status = 'published' AND view_count > 0
				ORDER BY view_count DESC, id LIMIT 3`).Scan(&p.Top).Error
		}
		result.Posts = p
	}
	if err != nil {
		return err
	}
	if result.ViewGoal != nil && (*result.ViewGoal <= 0 || *result.ViewGoal > settings.MaxOverviewViewGoal) {
		return fmt.Errorf("%s 必须是有效的累计浏览目标", settings.OverviewViewGoalKey)
	}
	return nil
}
