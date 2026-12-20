package gorm

import (
	"context"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"

	appsub "violet-api/internal/application/subscription"
	domainshared "violet-api/internal/domain/shared"
)

// SubscriptionImportStats 从导入记录（subscription_entries.post_id）关联文章表，
// 按文章当前状态统计每个订阅导入的草稿与已发布数量；软删除的文章不计。
type SubscriptionImportStats struct {
	db *gorm.DB
}

// NewSubscriptionImportStats 构造导入统计读取器。
func NewSubscriptionImportStats(db *gorm.DB) *SubscriptionImportStats {
	return &SubscriptionImportStats{db: db}
}

type importStatRow struct {
	SubscriptionID uuid.UUID
	Drafts         int
	Published      int
}

type latestDraftRow struct {
	SubscriptionID uuid.UUID
	PostID         uuid.UUID
	Title          string
	CreatedAt      time.Time
}

// ImportStats 两条聚合查询，次数与本页订阅数无关。
func (r *SubscriptionImportStats) ImportStats(ctx context.Context, ids []domainshared.ID) (map[domainshared.ID]appsub.ImportStats, error) {
	result := make(map[domainshared.ID]appsub.ImportStats, len(ids))
	if len(ids) == 0 {
		return result, nil
	}
	keys := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		keys = append(keys, id.UUID())
	}
	var counts []importStatRow
	if err := r.db.WithContext(ctx).Raw(`
		SELECT e.subscription_id,
		       COUNT(*) FILTER (WHERE p.status = 'draft') AS drafts,
		       COUNT(*) FILTER (WHERE p.status = 'published') AS published
		FROM subscription_entries e
		JOIN posts p ON p.id = e.post_id AND p.deleted_at IS NULL
		WHERE e.subscription_id IN ?
		GROUP BY e.subscription_id`, keys).Scan(&counts).Error; err != nil {
		return nil, domainshared.Internal("统计订阅导入文章失败", err)
	}
	// 最新草稿按文章创建时间排序：条目可能先登记、重试后才导入成功，登记时间不代表导入时间。
	var latest []latestDraftRow
	if err := r.db.WithContext(ctx).Raw(`
		SELECT DISTINCT ON (e.subscription_id) e.subscription_id, p.id AS post_id, p.title, p.created_at
		FROM subscription_entries e
		JOIN posts p ON p.id = e.post_id AND p.deleted_at IS NULL AND p.status = 'draft'
		WHERE e.subscription_id IN ?
		ORDER BY e.subscription_id, p.created_at DESC, p.id DESC`, keys).Scan(&latest).Error; err != nil {
		return nil, domainshared.Internal("查询订阅最新草稿失败", err)
	}
	for _, row := range counts {
		id := domainshared.IDFromUUID(row.SubscriptionID)
		stat := result[id]
		stat.Drafts, stat.Published = row.Drafts, row.Published
		result[id] = stat
	}
	for _, row := range latest {
		id := domainshared.IDFromUUID(row.SubscriptionID)
		stat := result[id]
		stat.LatestDraftID, stat.LatestDraftTitle = row.PostID.String(), row.Title
		result[id] = stat
	}
	return result, nil
}

var _ appsub.ImportStatsReader = (*SubscriptionImportStats)(nil)
