package gorm

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"violet-api/internal/domain/shared"
	domaintweet "violet-api/internal/domain/tweet"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

var _ domaintweet.ModerationRepository = (*TweetRepository)(nil)

func tweetUUIDs(ids []shared.ID) []uuid.UUID {
	out := make([]uuid.UUID, len(ids))
	for i, id := range ids {
		out[i] = id.UUID()
	}
	return out
}

func tweetsToDomain(pos []model.Tweet) ([]*domaintweet.Tweet, error) {
	out := make([]*domaintweet.Tweet, 0, len(pos))
	for _, po := range pos {
		t, err := tweetToDomain(po)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, nil
}

// FindPinned 当前置顶且公开可见的推文。
func (r *TweetRepository) FindPinned(ctx context.Context) (*domaintweet.Tweet, error) {
	var po model.Tweet
	err := publicTweets(r.db.WithContext(ctx)).Select("tweets.*").
		Where("tweets.pinned_at IS NOT NULL").Take(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, shared.Internal("查询置顶推文失败", err)
	}
	return tweetToDomain(po)
}

// Pin 在一个事务里取消旧置顶并置顶目标；目标已隐藏时拒绝。
func (r *TweetRepository) Pin(ctx context.Context, id shared.ID, at time.Time) (*domaintweet.Tweet, error) {
	var replaced *domaintweet.Tweet
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var target model.Tweet
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&target, "id = ?", id.UUID()).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return domaintweet.ErrNotFound
			}
			return shared.Internal("查询推文失败", err)
		}
		if target.HiddenAt != nil {
			return domaintweet.ErrPinHidden
		}
		if target.PinnedAt != nil {
			return nil
		}
		var old []model.Tweet
		if err := tx.Clauses(clause.Returning{}).Model(&old).
			Where("pinned_at IS NOT NULL").Update("pinned_at", nil).Error; err != nil {
			return shared.Internal("取消原置顶失败", err)
		}
		if len(old) > 0 {
			t, err := tweetToDomain(old[0])
			if err != nil {
				return err
			}
			replaced = t
		}
		if err := tx.Model(&model.Tweet{}).Where("id = ?", id.UUID()).Update("pinned_at", at).Error; err != nil {
			return shared.Internal("置顶推文失败", err)
		}
		return nil
	})
	return replaced, err
}

// Unpin 取消置顶。
func (r *TweetRepository) Unpin(ctx context.Context, id shared.ID) (bool, error) {
	res := r.db.WithContext(ctx).Model(&model.Tweet{}).
		Where("id = ? AND pinned_at IS NOT NULL", id.UUID()).Update("pinned_at", nil)
	if res.Error != nil {
		return false, shared.Internal("取消置顶失败", res.Error)
	}
	return res.RowsAffected > 0, nil
}

// SetHidden 批量隐藏或恢复，只返回状态确实改变的推文；隐藏同时取消置顶。
func (r *TweetRepository) SetHidden(ctx context.Context, ids []shared.ID, hidden bool, at time.Time) ([]*domaintweet.Tweet, error) {
	if len(ids) == 0 {
		return []*domaintweet.Tweet{}, nil
	}
	var changed []model.Tweet
	query := r.db.WithContext(ctx).Clauses(clause.Returning{}).Model(&changed).Where("id IN ?", tweetUUIDs(ids))
	var err error
	if hidden {
		err = query.Where("hidden_at IS NULL").
			Updates(map[string]any{"hidden_at": at, "pinned_at": nil}).Error
	} else {
		err = query.Where("hidden_at IS NOT NULL").Update("hidden_at", nil).Error
	}
	if err != nil {
		return nil, shared.Internal("更新推文可见性失败", err)
	}
	return tweetsToDomain(changed)
}

// FindHiddenIDs 返回给定 ID 中已隐藏的推文。
func (r *TweetRepository) FindHiddenIDs(ctx context.Context, ids []shared.ID) (map[string]bool, error) {
	out := map[string]bool{}
	if len(ids) == 0 {
		return out, nil
	}
	var rows []uuid.UUID
	if err := r.db.WithContext(ctx).Model(&model.Tweet{}).
		Where("id IN ? AND hidden_at IS NOT NULL", tweetUUIDs(ids)).Pluck("id", &rows).Error; err != nil {
		return nil, shared.Internal("查询隐藏推文失败", err)
	}
	for _, id := range rows {
		out[id.String()] = true
	}
	return out, nil
}

// FindByAuthorIncludingHidden 作者本人看自己的主页时，包含已隐藏的推文。
func (r *TweetRepository) FindByAuthorIncludingHidden(ctx context.Context, authorID shared.ID, cursor *domaintweet.Cursor, limit int) ([]*domaintweet.Tweet, error) {
	query := r.db.WithContext(ctx).Model(&model.Tweet{}).Joins(publicTweetAuthorJoin).
		Where("tweets.author_id = ?", authorID.UUID())
	return findTweetPage(query, cursor, limit)
}

// adminTweets 后台列表数据源：包含已隐藏推文和已注销作者的推文，按关键词过滤。
func (r *TweetRepository) adminTweets(ctx context.Context, keyword string) *gorm.DB {
	query := r.db.WithContext(ctx).Model(&model.Tweet{}).
		Joins("LEFT JOIN users AS tweet_author ON tweet_author.id = tweets.author_id")
	if keyword != "" {
		like := "%" + likeEscaper.Replace(keyword) + "%"
		query = query.Where(
			"(tweets.content ILIKE ? ESCAPE '\\' OR tweet_author.username ILIKE ? ESCAPE '\\' OR COALESCE(tweet_author.display_name, '') ILIKE ? ESCAPE '\\')",
			like, like, like,
		)
	}
	return query
}

func adminTab(query *gorm.DB, tab domaintweet.AdminTab, viewer shared.ID) *gorm.DB {
	switch tab {
	case domaintweet.TabHidden:
		return query.Where("tweets.hidden_at IS NOT NULL")
	case domaintweet.TabMine:
		return query.Where("tweets.hidden_at IS NULL AND tweets.author_id = ?", viewer.UUID())
	case domaintweet.TabOthers:
		return query.Where("tweets.hidden_at IS NULL AND tweets.external_tweet_id IS NULL AND tweets.author_id <> ?", viewer.UUID())
	case domaintweet.TabExternal:
		return query.Where("tweets.hidden_at IS NULL AND tweets.external_tweet_id IS NOT NULL")
	default:
		return query.Where("tweets.hidden_at IS NULL")
	}
}

// FindAdminPage 后台推文列表；置顶的那条排在全部与我的分组最前。
func (r *TweetRepository) FindAdminPage(ctx context.Context, filter domaintweet.AdminFilter, q shared.PageQuery) (shared.PageResult[*domaintweet.Tweet], error) {
	q = q.Normalize()
	base := adminTab(r.adminTweets(ctx, filter.Keyword), filter.Tab, filter.ViewerID)
	var total int64
	if err := base.Session(&gorm.Session{}).Count(&total).Error; err != nil {
		return shared.PageResult[*domaintweet.Tweet]{}, shared.Internal("统计推文失败", err)
	}
	var pos []model.Tweet
	if err := base.Select("tweets.*").
		Order("tweets.pinned_at IS NULL, tweets.created_at DESC, tweets.id DESC").
		Offset(q.Offset()).Limit(q.Limit).Find(&pos).Error; err != nil {
		return shared.PageResult[*domaintweet.Tweet]{}, shared.Internal("查询推文列表失败", err)
	}
	items, err := tweetsToDomain(pos)
	if err != nil {
		return shared.PageResult[*domaintweet.Tweet]{}, err
	}
	return shared.NewPageResult(q, items, total), nil
}

// CountAdmin 一次聚合各分组数量。
func (r *TweetRepository) CountAdmin(ctx context.Context, filter domaintweet.AdminFilter) (domaintweet.AdminCounts, error) {
	var counts domaintweet.AdminCounts
	viewer := filter.ViewerID.UUID()
	err := r.adminTweets(ctx, filter.Keyword).Select(
		"COUNT(*) FILTER (WHERE tweets.hidden_at IS NULL) AS \"all\", "+
			"COUNT(*) FILTER (WHERE tweets.hidden_at IS NULL AND tweets.author_id = ?) AS mine, "+
			"COUNT(*) FILTER (WHERE tweets.hidden_at IS NULL AND tweets.external_tweet_id IS NULL AND tweets.author_id <> ?) AS others, "+
			"COUNT(*) FILTER (WHERE tweets.hidden_at IS NOT NULL) AS hidden, "+
			"COUNT(*) FILTER (WHERE tweets.hidden_at IS NULL AND tweets.external_tweet_id IS NOT NULL) AS external",
		viewer, viewer,
	).Scan(&counts).Error
	if err != nil {
		return domaintweet.AdminCounts{}, shared.Internal("统计推文分组失败", err)
	}
	return counts, nil
}
