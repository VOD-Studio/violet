package gorm

import (
	"context"
	"time"

	"gorm.io/gorm"

	"violet-api/internal/domain/shared"
	domaintag "violet-api/internal/domain/tag"
)

// tagUsageSelect 把每个标签与三类公开内容的聚合结果左连接。
// 文章与手记只计已发布内容（文章另排除回收站），与前台按标签筛选的结果一致；
// 推文按话题文本与标签名小写相等匹配，作者已注销或被隐藏的推文不公开，因此不计。
const tagUsageSelect = `
SELECT tags.id, tags.name, tags.slug,
	COALESCE(pu.cnt, 0) AS post_count, pu.last_at AS post_last_at,
	COALESCE(nu.cnt, 0) AS note_count, nu.last_at AS note_last_at,
	COALESCE(tu.cnt, 0) AS topic_tweet_count
FROM tags
LEFT JOIN (
	SELECT post_tags.tag_id, COUNT(*) AS cnt, MAX(posts.published_at) AS last_at
	FROM post_tags
	JOIN posts ON posts.id = post_tags.post_id
	WHERE posts.status = 'published' AND posts.deleted_at IS NULL
	GROUP BY post_tags.tag_id
) pu ON pu.tag_id = tags.id
LEFT JOIN (
	SELECT note_tags.tag_id, COUNT(*) AS cnt, MAX(notes.published_at) AS last_at
	FROM note_tags
	JOIN notes ON notes.id = note_tags.note_id
	WHERE notes.status = 'published'
	GROUP BY note_tags.tag_id
) nu ON nu.tag_id = tags.id
LEFT JOIN (
	SELECT tweet_hashtags.tag, COUNT(*) AS cnt
	FROM tweet_hashtags
	JOIN tweets ON tweets.id = tweet_hashtags.tweet_id
	` + publicTweetAuthorJoin + `
	WHERE tweets.hidden_at IS NULL
	GROUP BY tweet_hashtags.tag
) tu ON tu.tag = LOWER(tags.name)`

// tagUsageRow 用量查询的扫描行。
type tagUsageRow struct {
	ID              int32
	Name            string
	Slug            string
	PostCount       int64
	PostLastAt      *time.Time
	NoteCount       int64
	NoteLastAt      *time.Time
	TopicTweetCount int64
}

func (row tagUsageRow) toDomain() domaintag.Usage {
	last := row.PostLastAt
	if row.NoteLastAt != nil && (last == nil || row.NoteLastAt.After(*last)) {
		last = row.NoteLastAt
	}
	return domaintag.Usage{
		Tag:             domaintag.NewTag(row.ID, row.Name, row.Slug),
		PostCount:       row.PostCount,
		NoteCount:       row.NoteCount,
		TopicTweetCount: row.TopicTweetCount,
		LastPublishedAt: last,
	}
}

// tagUsageBase 以聚合子查询为数据源，按关键字过滤。
func (r *TagRepository) tagUsageBase(ctx context.Context, keyword string) *gorm.DB {
	query := r.db.WithContext(ctx).Table("(" + tagUsageSelect + ") AS tag_usage")
	if keyword != "" {
		like := "%" + likeEscaper.Replace(keyword) + "%"
		query = query.Where("(LOWER(tag_usage.name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(tag_usage.slug) LIKE LOWER(?) ESCAPE '\\')", like, like)
	}
	return query
}

// FindUsagePage 分页查找标签及其公开内容用量。
func (r *TagRepository) FindUsagePage(ctx context.Context, filter domaintag.UsageFilter, q shared.PageQuery) (shared.PageResult[domaintag.Usage], error) {
	filter = filter.Normalize()
	q = q.Normalize()
	query := r.tagUsageBase(ctx, filter.Keyword)
	switch filter.Usage {
	case domaintag.UsageInUse:
		query = query.Where("tag_usage.post_count + tag_usage.note_count > 0")
	case domaintag.UsageIdle:
		query = query.Where("tag_usage.post_count + tag_usage.note_count = 0")
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return shared.PageResult[domaintag.Usage]{}, shared.Internal("统计标签用量总数失败", err)
	}
	var rows []tagUsageRow
	if err := query.Order("tag_usage.id ASC").Offset(q.Offset()).Limit(q.Limit).Scan(&rows).Error; err != nil {
		return shared.PageResult[domaintag.Usage]{}, shared.Internal("查询标签用量失败", err)
	}
	items := make([]domaintag.Usage, 0, len(rows))
	for _, row := range rows {
		items = append(items, row.toDomain())
	}
	return shared.NewPageResult(q, items, total), nil
}

// CountUsage 按关键字统计全部、使用中与闲置标签数。
func (r *TagRepository) CountUsage(ctx context.Context, keyword string) (domaintag.UsageCounts, error) {
	var row struct {
		All   int64
		InUse int64
	}
	err := r.tagUsageBase(ctx, keyword).
		Select("COUNT(*) AS \"all\", COALESCE(SUM(CASE WHEN tag_usage.post_count + tag_usage.note_count > 0 THEN 1 ELSE 0 END), 0) AS in_use").
		Scan(&row).Error
	if err != nil {
		return domaintag.UsageCounts{}, shared.Internal("统计标签用量失败", err)
	}
	return domaintag.UsageCounts{All: row.All, InUse: row.InUse, Idle: row.All - row.InUse}, nil
}
