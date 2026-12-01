package system

import (
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestHTTPOverviewWindowAndWeightedP95(t *testing.T) {
	now := time.Date(2026, 8, 9, 12, 17, 20, 0, time.UTC)
	s := &Service{}
	// 19 个快请求与另一个小时的一个慢请求。总体 P95 是第 19 个，不是小时 P95 的平均值。
	fast := now.Add(-24*time.Hour + time.Minute)
	for range 19 {
		s.ObserveHTTP(fast, 4300*time.Microsecond)
	}
	s.ObserveHTTP(now, 43*time.Second)
	s.ObserveHTTP(now.Add(-24*time.Hour), time.Hour) // 同槽迟到的旧请求不能覆盖新样本。
	got := s.http.snapshot(now)
	require.EqualValues(t, 20, got.Samples)
	require.Equal(t, 43_000.0, *got.LastMs)
	require.Equal(t, 5.0, *got.P95Ms)
	require.Equal(t, []HTTPHour{
		{At: fast.Truncate(time.Hour), P95Ms: 4.3},
		{At: now.Truncate(time.Hour), P95Ms: 43_000},
	}, got.Hourly)

	s.ObserveHTTP(now.Add(-time.Second), time.Millisecond)
	require.Equal(t, 43_000.0, *s.http.snapshot(now).LastMs, "并发完成时保留真正最后的请求")
	require.EqualValues(t, 2, s.http.snapshot(now.Add(time.Minute)).Samples)
	empty := s.http.snapshot(now.Add(24 * time.Hour))
	require.Zero(t, empty.Samples)
	require.Nil(t, empty.P95Ms)
	require.Nil(t, empty.LastMs)
	require.NotNil(t, empty.Hourly)
	require.Empty(t, empty.Hourly)
}

func TestHTTPOverviewDependencyStatusExpires(t *testing.T) {
	now := time.Now()
	o := &httpObservations{}
	require.Equal(t, "unknown", o.snapshot(now).Status)
	for _, test := range []struct {
		pg, redis bool
		status    string
	}{{true, true, "ok"}, {true, false, "degraded"}, {false, true, "degraded"}, {false, false, "degraded"}} {
		o.dependencyHealth(now, DepStatus{Postgres: DependencyCheck{Connected: test.pg}, Redis: DependencyCheck{Connected: test.redis}})
		require.Equal(t, test.status, o.snapshot(now).Status)
		require.Equal(t, "unknown", o.snapshot(now.Add(2*sampleInterval)).Status)
	}
}

func TestHTTPObservationsConcurrentAndAllocationFree(t *testing.T) {
	s := &Service{}
	now := time.Now()
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			for range 200 {
				s.ObserveHTTP(now, 150*time.Microsecond)
			}
			_ = s.http.snapshot(now)
		})
	}
	wg.Wait()
	got := s.http.snapshot(now)
	require.EqualValues(t, 1600, got.Samples)
	require.Equal(t, 0.15, *got.LastMs)
	require.Zero(t, testing.AllocsPerRun(100, func() { s.ObserveHTTP(now, time.Millisecond) }))
}
