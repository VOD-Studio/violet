package post

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
)

// TestReconstructPost_PreservesCanonicalURL 验证 ReconstructPost 正确回填 canonical_url：
// nil（原创）与非 nil（转载）两种形态。
func TestReconstructPost_PreservesCanonicalURL(t *testing.T) {
	id, authorID := shared.NewID(), shared.NewID()
	now := time.Now()
	tags := []string{"a"}

	t.Run("nil 表示原创", func(t *testing.T) {
		p := ReconstructPost(id, authorID, "原创", "original",
			"", "", "", "", StatusDraft, 0, false, false, true, true, "", "",
			nil, nil, nil, tags, now, now)
		assert.Nil(t, p.CanonicalURL(), "原创文章 canonical_url 应为 nil")
	})

	t.Run("非 nil 表示转载", func(t *testing.T) {
		origin := "https://example.com/origin"
		p := ReconstructPost(id, authorID, "转载", "repost",
			"", "", "", "", StatusDraft, 0, false, false, true, true, "", "",
			nil, nil, &origin, tags, now, now)
		got := p.CanonicalURL()
		assert.NotNil(t, got, "转载文章 canonical_url 应非 nil")
		assert.Equal(t, origin, *got)
	})
}

// TestSetCanonicalURL 验证 setter 行为：从原创改转载、从转载改回原创。
func TestSetCanonicalURL(t *testing.T) {
	p, err := NewPost(shared.NewID(), shared.NewID(), "标题", "slug")
	assert.NoError(t, err)
	assert.Nil(t, p.CanonicalURL(), "NewPost 默认原创")

	// 改成转载
	origin := "https://example.com/o"
	p.SetCanonicalURL(&origin)
	assert.Equal(t, origin, *p.CanonicalURL())

	// 改回原创
	p.SetCanonicalURL(nil)
	assert.Nil(t, p.CanonicalURL())
}

func TestScheduledPostPublishesOnceAtRevisedTime(t *testing.T) {
	p, err := NewPost(shared.NewID(), shared.NewID(), "标题", "slug")
	require.NoError(t, err)
	now := time.Date(2026, 12, 1, 9, 0, 0, 0, time.FixedZone("UTC+8", 8*3600))
	first, revised := now.Add(time.Hour), now.Add(2*time.Hour)
	require.Error(t, p.Schedule(now, now))
	require.Error(t, p.Schedule(now.Add(-time.Second), now))
	require.False(t, p.HasEvents())

	require.NoError(t, p.Schedule(first, now))
	assert.False(t, p.IsPublished())
	assert.Nil(t, p.PublishedAt())
	require.NoError(t, p.Schedule(first.UTC(), now))
	require.NoError(t, p.Schedule(revised, now))
	events := p.PullEvents()
	require.Len(t, events, 2)
	assert.Nil(t, events[0].(PostScheduled).PreviousScheduledAt)
	assert.Equal(t, &first, events[1].(PostScheduled).PreviousScheduledAt)
	assert.Equal(t, revised, events[1].(PostScheduled).ScheduledAt)

	assert.False(t, p.PublishIfDue(first))
	assert.False(t, p.PublishIfDue(revised.Add(-time.Nanosecond)))
	assert.True(t, p.PublishIfDue(revised.Add(3*time.Hour)))
	assert.Equal(t, &revised, p.PublishedAt(), "补发不取扫描时刻")
	assert.Nil(t, p.ScheduledAt())
	assert.False(t, p.PublishIfDue(revised.Add(4*time.Hour)))
	events = p.PullEvents()
	require.Len(t, events, 1)
	assert.True(t, events[0].(PostPublished).Automatic)
	require.Error(t, p.Schedule(first, now))
}

func TestSubMicrosecondScheduleNeverPublishesEarly(t *testing.T) {
	p, err := NewPost(shared.NewID(), shared.NewID(), "标题", "slug")
	require.NoError(t, err)
	now := time.Unix(0, 0).UTC()
	at := now.Add(time.Nanosecond)
	require.NoError(t, p.Schedule(at, now))
	assert.False(t, p.PublishIfDue(now))
	assert.True(t, p.PublishIfDue(now.Add(time.Microsecond)))
	require.NotNil(t, p.PublishedAt())
	assert.True(t, p.PublishedAt().Equal(now.Add(time.Microsecond)))
}

func TestLeavingScheduledStateClearsPlan(t *testing.T) {
	newScheduled := func(t *testing.T) (*Post, time.Time) {
		t.Helper()
		p, err := NewPost(shared.NewID(), shared.NewID(), "标题", "slug")
		require.NoError(t, err)
		now := time.Now().Truncate(time.Microsecond)
		at := now.Add(time.Hour)
		require.NoError(t, p.Schedule(at, now))
		p.PullEvents()
		return p, at
	}
	t.Run("取消后到期也不发布", func(t *testing.T) {
		p, at := newScheduled(t)
		p.RevertToDraft()
		require.Nil(t, p.ScheduledAt())
		assert.Equal(t, StatusDraft, p.Status())
		assert.False(t, p.PublishIfDue(at))
		assert.Equal(t, &at, p.PullEvents()[0].(PostRevertedToDraft).PreviousScheduledAt)
	})
	t.Run("提前发布取操作时间", func(t *testing.T) {
		p, at := newScheduled(t)
		before := time.Now()
		p.Publish()
		require.NotNil(t, p.PublishedAt())
		assert.False(t, p.PublishedAt().Before(before))
		assert.False(t, p.PublishedAt().After(time.Now()))
		assert.Nil(t, p.ScheduledAt())
		e := p.PullEvents()[0].(PostPublished)
		assert.Equal(t, &at, e.PreviousScheduledAt)
		assert.False(t, e.Automatic)
		assert.False(t, p.PublishIfDue(at))
	})
	t.Run("归档后不可直接排期", func(t *testing.T) {
		p, at := newScheduled(t)
		p.Archive()
		require.Nil(t, p.ScheduledAt())
		assert.False(t, p.PublishIfDue(at))
		assert.Error(t, p.Schedule(at, at.Add(-time.Hour)))
	})
}
