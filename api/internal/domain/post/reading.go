package post

import (
	"context"

	"violet-api/internal/domain/shared"
)

// readingCharsPerMinute 中文技术文章的阅读速度，Markdown 标记与代码也计入字数。
const readingCharsPerMinute = 400

// ReadingRepository 供列表估算阅读时长，不读取正文。
type ReadingRepository interface {
	// FindContentLengths 返回以文章 ID 为键的正文字符数；不存在的文章不在结果里。
	FindContentLengths(ctx context.Context, postIDs []shared.ID) (map[string]int, error)
}

// ReadingMinutes 按正文字符数估算阅读分钟数，不足一分钟按一分钟计。
func ReadingMinutes(chars int) int {
	return max(1, (chars+readingCharsPerMinute-1)/readingCharsPerMinute)
}
