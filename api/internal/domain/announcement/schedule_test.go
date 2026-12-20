package announcement

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestScheduleState(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	past, future := now.Add(-time.Hour), now.Add(time.Hour)
	build := func(active bool, start, end *time.Time) *Announcement {
		a, err := NewAnnouncement(1, "标题", "正文", SeverityInfo)
		require.NoError(t, err)
		a.SetActive(active)
		require.NoError(t, a.SetTimeRange(start, end))
		return a
	}
	assert.Equal(t, StateLive, build(true, nil, nil).ScheduleState(now), "不填起止即立即生效且不限期")
	assert.Equal(t, StateLive, build(true, &now, &now).ScheduleState(now), "起止含边界")
	assert.Equal(t, StateScheduled, build(true, &future, nil).ScheduleState(now))
	assert.Equal(t, StateEnded, build(true, nil, &past).ScheduleState(now))
	assert.Equal(t, StateInactive, build(false, &future, nil).ScheduleState(now), "开关优先于时间")
	for _, state := range []string{StateLive, StateScheduled, StateEnded, StateInactive} {
		a := build(true, nil, nil)
		assert.Equal(t, a.ScheduleState(now) == StateLive, a.IsCurrentlyActive(now), state)
	}
}

func TestListFilterNormalize(t *testing.T) {
	assert.Equal(t, ListFilter{Keyword: "更新", State: StateEnded}, ListFilter{Keyword: " 更新 ", State: StateEnded}.Normalize())
	assert.Empty(t, ListFilter{State: "draft"}.Normalize().State)
}
