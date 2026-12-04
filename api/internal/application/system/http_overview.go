package system

import (
	"slices"
	"sync"
	"time"

	"violet-api/internal/version"
)

// HTTPOverview 描述当前 API 实例；重启会清空请求观测，不合并其他副本。
type HTTPOverview struct {
	Version    string     `json:"version"`
	DeployedAt *time.Time `json:"deployedAt,omitempty"` // 无部署事务记录时省略，不回退到构建或启动时刻。
	Status     string     `json:"status"`               // 最近两轮采样内双依赖均通为 ok，任一不通为 degraded，无新鲜探测为 unknown。
	LastMs     *float64   `json:"lastMs"`               // 最近完成请求的实际处理耗时；空窗口为 null。
	P95Ms      *float64   `json:"p95Ms"`                // 按全部完成请求合并直方图，不取各小时 P95 的平均值；空窗口为 null。
	Samples    uint64     `json:"samples"`
	Hourly     []HTTPHour `json:"hourly"` // 仅有样本的 UTC 自然小时，按时间升序。
}

type HTTPHour struct {
	At    time.Time `json:"at"` // UTC 小时起点；窗口两端可能仅覆盖部分小时。
	P95Ms float64   `json:"p95Ms"`
}

const httpMinutes = 24 * 60

// 桶界（微秒）加一个溢出桶；P95 取包含最近秩的桶上界，最高不超过实际最大值。
var latencyBoundsUs = [...]int64{
	100, 250, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 8000,
	10_000, 12_500, 16_000, 20_000, 25_000, 32_000, 40_000, 50_000, 63_000, 80_000,
	100_000, 125_000, 160_000, 200_000, 250_000, 320_000, 400_000, 500_000, 630_000, 800_000,
	1_000_000, 1_250_000, 1_600_000, 2_000_000, 2_500_000, 3_200_000, 4_000_000, 5_000_000,
	8_000_000, 12_000_000, 20_000_000, 30_000_000, 60_000_000, 120_000_000,
}

type latencyHistogram struct {
	bins  [len(latencyBoundsUs) + 1]uint64
	count uint64
	max   time.Duration
}

func (h *latencyHistogram) merge(other *latencyHistogram) {
	h.count += other.count
	h.max = max(h.max, other.max)
	for i := range h.bins {
		h.bins[i] += other.bins[i]
	}
}

// 调用方只对有样本的窗口取分位数。
func (h *latencyHistogram) p95Ms() float64 {
	rank := h.count - h.count/20
	for i, upper := range latencyBoundsUs {
		if rank <= h.bins[i] {
			return float64(min(time.Duration(upper)*time.Microsecond, h.max)) / float64(time.Millisecond)
		}
		rank -= h.bins[i]
	}
	return float64(h.max) / float64(time.Millisecond)
}

type minuteLatencies struct {
	minute       int64
	lastAt       time.Time
	lastDuration time.Duration
	latencyHistogram
}

type httpObservations struct {
	mu       sync.Mutex
	minutes  [httpMinutes]minuteLatencies
	healthAt time.Time
	healthOK bool
}

// ObserveHTTP 在请求处理返回后按完成时间记账；每请求只写一个预分配的分钟直方图。
func (s *Service) ObserveHTTP(at time.Time, duration time.Duration) {
	minute := at.Unix() / 60
	us := duration.Microseconds()
	if duration%time.Microsecond != 0 {
		us++
	}
	bin, _ := slices.BinarySearch(latencyBoundsUs[:], us)
	o := &s.http
	o.mu.Lock()
	defer o.mu.Unlock()
	slot := &o.minutes[minute%httpMinutes]
	if slot.minute != minute {
		if slot.minute > minute { // 延后获得锁的旧请求不能覆盖新一轮槽位。
			return
		}
		*slot = minuteLatencies{minute: minute}
	}
	slot.bins[bin]++
	slot.count++
	slot.max = max(slot.max, duration)
	if !at.Before(slot.lastAt) {
		slot.lastAt, slot.lastDuration = at, duration
	}
}

func (o *httpObservations) dependencyHealth(at time.Time, deps DepStatus) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.healthAt = at
	o.healthOK = deps.Postgres.Connected && deps.Redis.Connected
}

// GetHTTPOverview 不重跑探活，也不访问 Redis 历史；探活过期与请求窗口为空各自独立。
func (s *Service) GetHTTPOverview() HTTPOverview {
	result := s.http.snapshot(time.Now())
	result.Version = version.Version
	result.DeployedAt = s.deployedAt
	return result
}

func (o *httpObservations) snapshot(now time.Time) HTTPOverview {
	result := HTTPOverview{Status: "unknown", Hourly: make([]HTTPHour, 0, 25)}
	end := now.Unix() / 60
	start := max(int64(0), end-httpMinutes+1)
	var total, hour latencyHistogram
	o.mu.Lock()
	defer o.mu.Unlock()
	if age := now.Sub(o.healthAt); !o.healthAt.IsZero() && age >= 0 && age < 2*sampleInterval {
		result.Status = "degraded"
		if o.healthOK {
			result.Status = "ok"
		}
	}
	var lastDuration time.Duration
	for minute := start; minute <= end; minute++ {
		slot := &o.minutes[minute%httpMinutes]
		if slot.minute == minute && slot.count != 0 {
			hour.merge(&slot.latencyHistogram)
			lastDuration = slot.lastDuration
		}
		if (minute%60 == 59 || minute == end) && hour.count != 0 {
			at := time.Unix(minute/60*3600, 0).UTC()
			result.Hourly = append(result.Hourly, HTTPHour{At: at, P95Ms: hour.p95Ms()})
			total.merge(&hour)
			hour = latencyHistogram{}
		}
	}
	result.Samples = total.count
	if total.count != 0 {
		last := float64(lastDuration) / float64(time.Millisecond)
		result.LastMs = &last
		p95 := total.p95Ms()
		result.P95Ms = &p95
	}
	return result
}
