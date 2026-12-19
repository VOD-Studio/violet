package tag

import (
	"strings"
	"time"
)

// 标签用量视图。文章与手记通过关联表真实引用标签；推文只有同名话题文本，
// 不是关联，因此不参与「使用中 / 闲置」判定，也不随标签改名而改写。
const (
	// UsageAll 全部标签
	UsageAll = "all"
	// UsageInUse 至少关联一篇已发布文章或一则已发布手记
	UsageInUse = "in_use"
	// UsageIdle 已发布文章与已发布手记的关联数都为零
	UsageIdle = "idle"
)

// UsageFilter 后台标签用量列表筛选条件。
type UsageFilter struct {
	// Keyword 名称或 slug 的子串（大小写不敏感），空串不过滤
	Keyword string
	// Usage 用量视图：UsageAll / UsageInUse / UsageIdle，非法值按 UsageAll 处理
	Usage string
}

// Normalize 去掉关键字首尾空白，并把未知用量视图收敛为 UsageAll。
func (f UsageFilter) Normalize() UsageFilter {
	f.Keyword = strings.TrimSpace(f.Keyword)
	switch f.Usage {
	case UsageInUse, UsageIdle:
	default:
		f.Usage = UsageAll
	}
	return f
}

// Usage 单个标签的公开内容用量。只统计访客能看到的内容，
// 与前台 /blog?tag= 与 /journal?tag= 的筛选结果口径一致。
type Usage struct {
	// Tag 标签本身
	Tag Tag
	// PostCount 关联的已发布且未删除文章数
	PostCount int64
	// NoteCount 关联的已发布手记数
	NoteCount int64
	// TopicTweetCount 话题文本与标签名（小写）相同的公开推文数；不是关联
	TopicTweetCount int64
	// LastPublishedAt 关联文章与手记中最近一次发布时间；无关联时为 nil
	LastPublishedAt *time.Time
}

// InUse 是否至少有一条真实关联的公开内容。
func (u Usage) InUse() bool { return u.PostCount+u.NoteCount > 0 }

// UsageCounts 用量视图计数，供页签展示。
type UsageCounts struct {
	// All 全部标签数
	All int64
	// InUse 使用中标签数
	InUse int64
	// Idle 闲置标签数
	Idle int64
}
