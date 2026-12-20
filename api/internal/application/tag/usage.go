package tag

import (
	"context"
	"time"

	domainshared "violet-api/internal/domain/shared"
	domaintag "violet-api/internal/domain/tag"
)

// TagUsageDTO 后台标签用量读模型
type TagUsageDTO struct {
	ID   int32  `json:"id"`
	Name string `json:"name"`
	Slug string `json:"slug"`
	// PostCount 关联的已发布文章数
	PostCount int64 `json:"post_count"`
	// NoteCount 关联的已发布手记数
	NoteCount int64 `json:"note_count"`
	// TopicTweetCount 同名话题的公开推文数（话题文本，不是标签关联）
	TopicTweetCount int64 `json:"topic_tweet_count"`
	// InUse 是否有已发布文章或手记关联
	InUse bool `json:"in_use"`
	// LastPublishedAt 关联内容最近一次发布时间，无关联时为 null
	LastPublishedAt *time.Time `json:"last_published_at"`
}

// TagUsageCountsDTO 用量视图计数
type TagUsageCountsDTO struct {
	All   int64 `json:"all"`
	InUse int64 `json:"in_use"`
	Idle  int64 `json:"idle"`
}

// ListUsage 分页列出标签及其公开内容用量（后台）。
func (s *Service) ListUsage(ctx context.Context, filter domaintag.UsageFilter, q domainshared.PageQuery) (domainshared.PageResult[TagUsageDTO], error) {
	result, err := s.repo.FindUsagePage(ctx, filter, q)
	if err != nil {
		return domainshared.PageResult[TagUsageDTO]{}, err
	}
	dtos := make([]TagUsageDTO, 0, len(result.Items))
	for _, u := range result.Items {
		dtos = append(dtos, TagUsageDTO{
			ID:              u.Tag.ID(),
			Name:            u.Tag.Name(),
			Slug:            u.Tag.Slug(),
			PostCount:       u.PostCount,
			NoteCount:       u.NoteCount,
			TopicTweetCount: u.TopicTweetCount,
			InUse:           u.InUse(),
			LastPublishedAt: u.LastPublishedAt,
		})
	}
	return domainshared.NewPageResult(domainshared.PageQuery{Page: result.Page, Limit: result.Limit}, dtos, result.Total), nil
}

// CountUsage 统计全部、使用中与闲置标签数（后台）。
func (s *Service) CountUsage(ctx context.Context, keyword string) (TagUsageCountsDTO, error) {
	counts, err := s.repo.CountUsage(ctx, keyword)
	if err != nil {
		return TagUsageCountsDTO{}, err
	}
	return TagUsageCountsDTO{All: counts.All, InUse: counts.InUse, Idle: counts.Idle}, nil
}
