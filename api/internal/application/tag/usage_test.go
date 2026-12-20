package tag

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
	domaintag "violet-api/internal/domain/tag"
)

// ListUsage 映射用量并据文章与手记关联推导 in_use；同名话题推文不算使用。
func TestService_ListUsage(t *testing.T) {
	svc, repo := newSvc()
	published := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)
	filter := domaintag.UsageFilter{Keyword: "go", Usage: domaintag.UsageAll}
	q := shared.PageQuery{Page: 1, Limit: 20}
	repo.On("FindUsagePage", mock.Anything, filter, q).Return(shared.NewPageResult(q, []domaintag.Usage{
		{Tag: domaintag.NewTag(1, "Go", "go"), PostCount: 2, NoteCount: 1, TopicTweetCount: 4, LastPublishedAt: &published},
		{Tag: domaintag.NewTag(2, "golang", "golang"), TopicTweetCount: 3},
	}, 2), nil)

	got, err := svc.ListUsage(context.Background(), filter, q)
	require.NoError(t, err)
	require.Len(t, got.Items, 2)
	assert.Equal(t, TagUsageDTO{ID: 1, Name: "Go", Slug: "go", PostCount: 2, NoteCount: 1, TopicTweetCount: 4, InUse: true, LastPublishedAt: &published}, got.Items[0])
	assert.False(t, got.Items[1].InUse)
	assert.Nil(t, got.Items[1].LastPublishedAt)
	assert.Equal(t, int64(2), got.Total)
}

func TestService_CountUsage(t *testing.T) {
	svc, repo := newSvc()
	repo.On("CountUsage", mock.Anything, "rust").Return(domaintag.UsageCounts{All: 3, InUse: 2, Idle: 1}, nil)
	got, err := svc.CountUsage(context.Background(), "rust")
	require.NoError(t, err)
	assert.Equal(t, TagUsageCountsDTO{All: 3, InUse: 2, Idle: 1}, got)
}
