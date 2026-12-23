package chat

import (
	"context"

	domainshared "violet-api/internal/domain/shared"
)

// BotRepository bot 聚合的持久化端口。
type BotRepository interface {
	// FindByID 按 bot ID 查找。不存在返回 ErrBotNotFound。
	FindByID(ctx context.Context, id domainshared.ID) (*Bot, error)
	// FindByUserID 按虚拟用户 ID 查找。不存在返回 ErrBotNotFound。
	FindByUserID(ctx context.Context, userID domainshared.ID) (*Bot, error)
	// ListByUserIDs 按虚拟用户 ID 批量查找 bot。
	// 一次查询判定会话成员里哪些是自动账号，避免逐个 FindByUserID 的 N+1。
	// 非 bot 成员直接跳过，不报错；userIDs 为空返回空切片。
	ListByUserIDs(ctx context.Context, userIDs []domainshared.ID) ([]*Bot, error)
	// Save 保存 bot（新增或全量更新）。
	Save(ctx context.Context, bot *Bot) error
	// Delete 删除 bot。关联的虚拟用户不在此处理（由调用方决定是否级联）。
	Delete(ctx context.Context, id domainshared.ID) error
}

// ErrBotNotFound bot 不存在。
var ErrBotNotFound = domainshared.NotFound("Bot")
