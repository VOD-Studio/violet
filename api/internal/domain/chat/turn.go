package chat

import (
	"context"
	"fmt"
	"math"
	"time"

	"violet-api/internal/domain/shared"
)

type turnContextKey struct{}

type turn struct {
	userID   shared.ID
	interval time.Duration
}

// WithTurn 要求保存 userID 的下一条消息时，和他在同一会话的上一条至少隔 interval。
// 保存时在事务里核对，同时发出的几条只有一条能通过。
func WithTurn(ctx context.Context, userID shared.ID, interval time.Duration) context.Context {
	return context.WithValue(ctx, turnContextKey{}, turn{userID: userID, interval: interval})
}

// TurnInterval 返回 userID 发言要隔的时间，没有要求时为 0。
func TurnInterval(ctx context.Context, userID shared.ID) time.Duration {
	t, _ := ctx.Value(turnContextKey{}).(turn)
	if t.interval == 0 || !t.userID.Equal(userID) {
		return 0
	}
	return t.interval
}

// CheckTurn 判断 now 离上一次发言 last 够不够 interval。
func CheckTurn(last, now time.Time, interval time.Duration) error {
	wait := min(last.Add(interval).Sub(now), interval)
	if wait <= 0 {
		return nil
	}
	return shared.Forbidden(fmt.Sprintf("慢速模式，%d 秒后能再发", int(math.Ceil(wait.Seconds()))))
}
