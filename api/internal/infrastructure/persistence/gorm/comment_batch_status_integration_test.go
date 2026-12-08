package gorm

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appcomment "violet-api/internal/application/comment"
	"violet-api/internal/domain/comment"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/eventbus"
)

func TestCommentBatchStatusIntegration_OnlyNotifiesTransitions(t *testing.T) {
	db := setupIntegrationDB(t)
	repo := NewCommentRepository(db)
	ctx := t.Context()
	postID := preseedPublicationPost(t, db, preseedAuthor(t, db))
	pending, approved := shared.NewID(), shared.NewID()
	original := time.Date(2020, 1, 2, 3, 4, 5, 0, time.UTC)
	for id, status := range map[shared.ID]string{pending: comment.StatusPending, approved: comment.StatusApproved} {
		require.NoError(t, db.Exec(`INSERT INTO comments (id, post_id, path, author_name, body, status, updated_at)
			VALUES (?, ?, ?, 'reader', '阅读笔记', ?, ?)`, id.UUID(), postID.UUID(), id.String()+"/", status, original).Error)
	}

	type notification struct {
		name string
		id   shared.ID
	}
	var mu sync.Mutex
	var notifications []notification
	bus := eventbus.NewInMemory()
	bus.Subscribe("", func(_ context.Context, e shared.DomainEvent) error {
		mu.Lock()
		defer mu.Unlock()
		notifications = append(notifications, notification{e.EventName(), e.AggregateID()})
		return nil
	})
	svc := appcomment.NewService(repo, nil, nil, nil, nil, nil, bus, nil)
	ids := []string{approved.String(), pending.String(), pending.String(), shared.NewID().String()}

	// 两个审核员同时提交相同混选批次。只有一人真正完成转换。
	var counts [2]int64
	var errs [2]error
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range counts {
		wg.Go(func() {
			<-start
			counts[i], errs[i] = svc.BatchUpdateStatus(ctx, ids, comment.StatusApproved)
		})
	}
	close(start)
	wg.Wait()
	for _, err := range errs {
		require.NoError(t, err)
	}
	assert.ElementsMatch(t, []int64{1, 0}, counts[:])
	want := []notification{{"comment.approved", pending}}
	assert.Equal(t, want, notifications)

	read := func(id shared.ID) *comment.Comment {
		t.Helper()
		c, err := repo.FindByID(ctx, id)
		require.NoError(t, err)
		return c
	}
	changed := read(pending)
	assert.Equal(t, comment.StatusApproved, changed.Status())
	assert.True(t, changed.UpdatedAt().After(original))
	assert.True(t, read(approved).UpdatedAt().Equal(original))

	count, err := svc.BatchUpdateStatus(ctx, ids, comment.StatusApproved)
	require.NoError(t, err)
	assert.Zero(t, count)
	assert.Equal(t, want, notifications)
	assert.True(t, read(pending).UpdatedAt().Equal(changed.UpdatedAt()))
	assert.True(t, read(approved).UpdatedAt().Equal(original))

	count, err = svc.BatchUpdateStatus(ctx, ids, comment.StatusSpam)
	require.NoError(t, err)
	assert.Equal(t, int64(2), count)
	assert.ElementsMatch(t, []notification{
		{"comment.approved", pending},
		{"comment.spammed", pending},
		{"comment.spammed", approved},
	}, notifications)
	assert.Equal(t, comment.StatusSpam, read(approved).Status())
	assert.Equal(t, comment.StatusSpam, read(pending).Status())
}
