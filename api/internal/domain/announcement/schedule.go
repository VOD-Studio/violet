package announcement

import (
	"strings"
	"time"
)

// 排期状态由启用开关与起止时间共同决定；未填开始视为立即，未填结束视为不限，
// 起止均含边界（与 IsCurrentlyActive、前台 /announcements 的生效规则一致）。
// 「未启用」只表示开关关闭，不区分从未发布与已撤下，后者没有独立的草稿生命周期。
const (
	// StateLive 已启用且当前在生效时段内
	StateLive = "live"
	// StateScheduled 已启用、开始时间在未来
	StateScheduled = "scheduled"
	// StateEnded 已启用、结束时间已过
	StateEnded = "ended"
	// StateInactive 启用开关关闭
	StateInactive = "inactive"
)

// ScheduleState 按给定时刻计算排期状态。
func (a *Announcement) ScheduleState(now time.Time) string {
	switch {
	case !a.isActive:
		return StateInactive
	case a.startTime != nil && now.Before(*a.startTime):
		return StateScheduled
	case a.endTime != nil && now.After(*a.endTime):
		return StateEnded
	default:
		return StateLive
	}
}

// IsValidState 校验排期状态筛选值。
func IsValidState(state string) bool {
	switch state {
	case StateLive, StateScheduled, StateEnded, StateInactive:
		return true
	default:
		return false
	}
}

// ListFilter 后台公告列表筛选条件。
type ListFilter struct {
	// State 排期状态；空串不过滤，未知值按空串处理
	State string
	// Keyword 标题或正文子串（大小写不敏感），空串不过滤
	Keyword string
	// Now 判定排期状态的参考时刻
	Now time.Time
}

// Normalize 去掉关键字首尾空白，并丢弃未知的状态值。
func (f ListFilter) Normalize() ListFilter {
	f.Keyword = strings.TrimSpace(f.Keyword)
	if !IsValidState(f.State) {
		f.State = ""
	}
	return f
}

// StateCounts 各排期状态的公告数。
type StateCounts struct {
	// All 全部公告数
	All int64
	// Live 进行中
	Live int64
	// Scheduled 计划中
	Scheduled int64
	// Ended 已结束
	Ended int64
	// Inactive 未启用
	Inactive int64
}
