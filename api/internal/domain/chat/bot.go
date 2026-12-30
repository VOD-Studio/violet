package chat

import (
	"strings"
	"time"

	domainshared "violet-api/internal/domain/shared"
)

// MaxBotNameLength bot 显示名上限。
//
// 比 chat_bots.name 的 VARCHAR(80) 更严：bot 名会同步到虚拟用户的 display_name，
// 后者受 DisplayName 值对象 32 字符上限约束，取两者的交集才不会写出「能存不能显示」的名。
const MaxBotNameLength = 32

// MaxBotDescriptionLength bot 简介上限，按 Unicode 字符计数。
const MaxBotDescriptionLength = 80

// normalizeBotName 修剪并校验 bot 名称。
//
// 按 Unicode 字符计数而非字节：中文名是常态，按字节会把 30 个汉字判为超限。
func normalizeBotName(name string) (string, error) {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return "", domainshared.BadRequest("Bot 名称不能为空")
	}
	if len([]rune(trimmed)) > MaxBotNameLength {
		return "", domainshared.BadRequest("Bot 名称最多 32 个字符")
	}
	return trimmed, nil
}

// BotCreated 自动账号创建事件。Name 为显示名快照。
type BotCreated struct {
	domainshared.BaseEvent
	// Name bot 显示名。
	Name string
	// UserID 对应的虚拟用户 ID。
	UserID domainshared.ID
}

// NewBotCreated 构造 bot 创建事件。
func NewBotCreated(botID, userID domainshared.ID, name string) BotCreated {
	return BotCreated{
		BaseEvent: domainshared.NewBaseEvent("chat.bot.created", botID),
		Name:      name,
		UserID:    userID,
	}
}

// BotEnabled bot 启用事件。
type BotEnabled struct {
	domainshared.BaseEvent
	// Name bot 显示名快照。
	Name string
}

// NewBotEnabled 构造 bot 启用事件。
func NewBotEnabled(botID domainshared.ID, name string) BotEnabled {
	return BotEnabled{
		BaseEvent: domainshared.NewBaseEvent("chat.bot.enabled", botID),
		Name:      name,
	}
}

// BotDisabled bot 禁用事件。
type BotDisabled struct {
	domainshared.BaseEvent
	// Name bot 显示名快照。
	Name string
}

// NewBotDisabled 构造 bot 禁用事件。
func NewBotDisabled(botID domainshared.ID, name string) BotDisabled {
	return BotDisabled{
		BaseEvent: domainshared.NewBaseEvent("chat.bot.disabled", botID),
		Name:      name,
	}
}

// BotRenamed bot 显示名变更事件。虚拟用户 display_name 由应用层同步。
type BotRenamed struct {
	domainshared.BaseEvent
	// From 变更前名称。
	From string
	// To 变更后名称。
	To string
}

// NewBotRenamed 构造名称变更事件。
func NewBotRenamed(botID domainshared.ID, from, to string) BotRenamed {
	return BotRenamed{
		BaseEvent: domainshared.NewBaseEvent("chat.bot.renamed", botID),
		From:      from,
		To:        to,
	}
}

// BotAvatarUpdated bot 头像变更事件。AvatarID 为空字符串表示清除头像。
type BotAvatarUpdated struct {
	domainshared.BaseEvent
	// AvatarID 新头像文件 ID；空串表示无头像。
	AvatarID string
}

// NewBotAvatarUpdated 构造头像变更事件。
func NewBotAvatarUpdated(botID domainshared.ID, avatarID *domainshared.ID) BotAvatarUpdated {
	value := ""
	if avatarID != nil {
		value = avatarID.String()
	}
	return BotAvatarUpdated{
		BaseEvent: domainshared.NewBaseEvent("chat.bot.avatar.updated", botID),
		AvatarID:  value,
	}
}

// Bot 自动账号聚合根。
//
// 自动账号以 domain/user 的虚拟用户身份参与聊天和推文，公开资料可区分它与真人。
//
// 不变量：
//   - userID 对应虚拟用户 ID，创建后不可变
//   - 停用的账号不收发站内消息，也不接受跨站邀请，记录与历史保留
type Bot struct {
	domainshared.AggregateRoot
	// userID 对应的虚拟用户 ID，创建后不可变。bot 以此用户身份收发消息。
	userID domainshared.ID
	// name 显示名，出现在会话成员列表与消息 sender 中。
	name string
	// description 一句话简介，展示在会话的“在场的角色”里；空串表示未填。
	description string
	// avatarID 头像文件 ID；nil 表示无头像，渲染时用默认头像。
	avatarID *domainshared.ID
	// enabled 是否启用。
	enabled bool
	// showThinking 思考过程是否展示给会话成员，关闭时步骤里也不留痕迹。默认展示。
	showThinking bool
	// thinkingDefaultExpanded 思考内容在会话成员端是否默认展开。
	thinkingDefaultExpanded bool
	// timestamps 创建与更新时间。
	domainshared.Timestamps
}

// NewBot 创建自动账号，默认启用。
//
// id 与 userID 由调用方预先生成（userID 对应已创建的虚拟用户）。
func NewBot(id, userID domainshared.ID, name string, avatarID *domainshared.ID, now time.Time) (*Bot, error) {
	name, err := normalizeBotName(name)
	if err != nil {
		return nil, err
	}
	b := &Bot{
		userID:   userID,
		name:     name,
		avatarID: avatarID,
		enabled:  true,

		showThinking: true,
	}
	b.SetID(id)
	b.CreatedAt = now
	b.UpdatedAt = now
	b.RecordEvent(NewBotCreated(id, userID, name))
	return b, nil
}

// ReconstructBot 从持久化数据重建 bot 聚合（不触发事件、不设默认值）。
func ReconstructBot(
	id, userID domainshared.ID,
	name string,
	description string,
	avatarID *domainshared.ID,
	enabled bool,
	showThinking bool,
	thinkingDefaultExpanded bool,
	createdAt, updatedAt time.Time,
) *Bot {
	b := &Bot{
		userID:                  userID,
		name:                    name,
		description:             description,
		avatarID:                avatarID,
		enabled:                 enabled,
		showThinking:            showThinking,
		thinkingDefaultExpanded: thinkingDefaultExpanded,
	}
	b.SetID(id)
	b.CreatedAt = createdAt
	b.UpdatedAt = updatedAt
	return b
}

// Enable 启用 bot。已启用的 bot 调用是幂等空操作（不记事件）。
func (b *Bot) Enable(now time.Time) {
	if b.enabled {
		return
	}
	b.enabled = true
	b.UpdatedAt = now
	b.RecordEvent(NewBotEnabled(b.GetID(), b.name))
}

// Disable 禁用 bot。已禁用的 bot 调用是幂等空操作（不记事件）。
func (b *Bot) Disable(now time.Time) {
	if !b.enabled {
		return
	}
	b.enabled = false
	b.UpdatedAt = now
	b.RecordEvent(NewBotDisabled(b.GetID(), b.name))
}

// Rename 修改显示名。同名调用是幂等空操作（不记事件）。
func (b *Bot) Rename(name string, now time.Time) error {
	normalized, err := normalizeBotName(name)
	if err != nil {
		return err
	}
	if normalized == b.name {
		return nil
	}
	previous := b.name
	b.name = normalized
	b.UpdatedAt = now
	b.RecordEvent(NewBotRenamed(b.GetID(), previous, normalized))
	return nil
}

// SetAvatar 替换头像；传 nil 清除头像。同值调用是幂等空操作（不记事件）。
func (b *Bot) SetAvatar(avatarID *domainshared.ID, now time.Time) {
	if sameID(b.avatarID, avatarID) {
		return
	}
	b.avatarID = avatarID
	b.UpdatedAt = now
	b.RecordEvent(NewBotAvatarUpdated(b.GetID(), avatarID))
}

// sameID 比较两个可选 ID，nil 与非 nil 不等。
func sameID(a, b *domainshared.ID) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

// ID 返回 bot 标识（AggregateRoot.GetID 的域内别名，与 Conversation/Message 同构）。
func (b *Bot) ID() domainshared.ID { return b.GetID() }

// UserID 返回对应的虚拟用户 ID。
func (b *Bot) UserID() domainshared.ID { return b.userID }

// Name 返回显示名。
func (b *Bot) Name() string { return b.name }

// AvatarID 返回头像文件 ID；nil 表示无头像。
func (b *Bot) AvatarID() *domainshared.ID { return b.avatarID }

// IsEnabled 返回是否启用。
func (b *Bot) IsEnabled() bool { return b.enabled }

// Description 返回简介；空串表示未填。
func (b *Bot) Description() string { return b.description }

// SetDescription 修剪并保存简介，空白视为清空；超长返回错误且不改动。
func (b *Bot) SetDescription(description string, now time.Time) error {
	trimmed := strings.TrimSpace(description)
	if len([]rune(trimmed)) > MaxBotDescriptionLength {
		return domainshared.BadRequest("Bot 简介最多 80 个字符")
	}
	if b.description == trimmed {
		return nil
	}
	b.description = trimmed
	b.UpdatedAt = now
	return nil
}

// SetThinking 修改思考过程的展示方式。同值调用是幂等空操作。
func (b *Bot) SetThinking(show, defaultExpanded bool, now time.Time) {
	if b.showThinking == show && b.thinkingDefaultExpanded == defaultExpanded {
		return
	}
	b.showThinking, b.thinkingDefaultExpanded = show, defaultExpanded
	b.UpdatedAt = now
}

// ShowThinking 返回思考过程的展示策略。
func (b *Bot) ShowThinking() bool { return b.showThinking }

// ThinkingDefaultExpanded 返回思考内容的默认展开状态。
func (b *Bot) ThinkingDefaultExpanded() bool { return b.thinkingDefaultExpanded }
