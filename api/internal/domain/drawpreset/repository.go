package drawpreset

import (
	"context"
	"time"
)

// Repository 抽签短链预设持久化端口。
type Repository interface {
	// Create 写入一条新的预设快照；短码冲突时返回 ErrCodeConflict。
	Create(ctx context.Context, preset *Preset) error
	// FindByCode 按短码查询预设；记录不存在时返回 shared.CodeNotFound 错误。
	FindByCode(ctx context.Context, code string) (*Preset, error)
	// DeleteExpired 批量清理截至 before（含）已过期的预设快照，返回删除行数。
	DeleteExpired(ctx context.Context, before time.Time) (int64, error)
}
