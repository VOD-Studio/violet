// Package invite 定义注册邀请链接（issue #855）。
//
// 邀请链接由后台生成：默认 7 天有效，可限定使用次数，并决定注册后的默认角色。
// 链接本身只在生成时返回一次，库里只存摘要；过期、撤销或用完后不能再注册。
package invite

import (
	"context"
	"time"

	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/user"
)

const (
	// DefaultTTL 默认有效期。
	DefaultTTL = 7 * 24 * time.Hour
	// MaxTTL 最长有效期，避免长期有效的链接在外流传。
	MaxTTL = 90 * 24 * time.Hour
	// MaxUsesLimit 使用次数上限的最大值。
	MaxUsesLimit = 1000
	// MaxNoteRunes 备注长度上限。
	MaxNoteRunes = 100
)

// Status 邀请链接的当前状态。
type Status string

const (
	StatusActive    Status = "active"
	StatusExpired   Status = "expired"
	StatusRevoked   Status = "revoked"
	StatusExhausted Status = "exhausted"
)

var (
	// ErrInviteRequired 站点仅限邀请注册，但请求没有带邀请链接。
	ErrInviteRequired = shared.Forbidden("本站目前仅限邀请注册，请使用邀请链接")
	// ErrInvalid 链接不存在或已被删除。
	ErrInvalid = shared.BadRequest("邀请链接无效")
	// ErrExpired 链接已过期。
	ErrExpired = shared.BadRequest("邀请链接已过期")
	// ErrRevoked 链接已被撤销。
	ErrRevoked = shared.BadRequest("邀请链接已被撤销")
	// ErrExhausted 链接的使用次数已用完。
	ErrExhausted = shared.BadRequest("邀请链接的使用次数已用完")
	// ErrRoleNotAllowed 邀请只能授予普通读者或作者。
	ErrRoleNotAllowed = shared.BadRequest("邀请链接只能设为读者或作者")
)

// Invite 一条邀请链接。
type Invite struct {
	ID        shared.ID
	Role      user.Role
	MaxUses   *int // nil 表示不限次数
	UsedCount int
	ExpiresAt time.Time
	RevokedAt *time.Time
	Note      string
	CreatedBy *shared.ID
	CreatedAt time.Time
}

// NewInput 生成邀请链接的参数。
type NewInput struct {
	Role      user.Role
	MaxUses   *int
	ExpiresIn time.Duration // 0 表示默认 7 天
	Note      string
	CreatedBy shared.ID
}

// New 校验参数并构造邀请；令牌由应用层生成，只把摘要交给仓储。
func New(in NewInput, now time.Time) (*Invite, error) {
	role := in.Role
	if role == "" {
		role = user.RoleUser
	}
	if role != user.RoleUser && role != user.RoleAuthor {
		return nil, ErrRoleNotAllowed
	}
	ttl := in.ExpiresIn
	if ttl == 0 {
		ttl = DefaultTTL
	}
	if ttl < time.Hour || ttl > MaxTTL {
		return nil, shared.BadRequest("有效期需在 1 小时到 90 天之间")
	}
	if in.MaxUses != nil && (*in.MaxUses < 1 || *in.MaxUses > MaxUsesLimit) {
		return nil, shared.BadRequest("使用次数需在 1 到 1000 之间")
	}
	if len([]rune(in.Note)) > MaxNoteRunes {
		return nil, shared.BadRequest("备注最多 100 字")
	}
	creator := in.CreatedBy
	return &Invite{
		ID:        shared.NewID(),
		Role:      role,
		MaxUses:   in.MaxUses,
		ExpiresAt: now.Add(ttl),
		Note:      in.Note,
		CreatedBy: &creator,
		CreatedAt: now,
	}, nil
}

// StatusAt 某一时刻的状态；撤销优先于用完，用完优先于过期。
func (i *Invite) StatusAt(now time.Time) Status {
	switch {
	case i.RevokedAt != nil:
		return StatusRevoked
	case i.MaxUses != nil && i.UsedCount >= *i.MaxUses:
		return StatusExhausted
	case !now.Before(i.ExpiresAt):
		return StatusExpired
	default:
		return StatusActive
	}
}

// RedeemError 不能注册时返回说明原因的错误。
func (i *Invite) RedeemError(now time.Time) error {
	switch i.StatusAt(now) {
	case StatusRevoked:
		return ErrRevoked
	case StatusExhausted:
		return ErrExhausted
	case StatusExpired:
		return ErrExpired
	default:
		return nil
	}
}

// Redemption 通过邀请注册的账号。
type Redemption struct {
	UserID    shared.ID
	Username  string
	CreatedAt time.Time
}

// Repository 邀请链接的持久化端口。
type Repository interface {
	Create(ctx context.Context, inv *Invite, tokenHash string) error
	FindByTokenHash(ctx context.Context, tokenHash string) (*Invite, error)
	FindByID(ctx context.Context, id shared.ID) (*Invite, error)
	// List 按创建时间倒序分页。
	List(ctx context.Context, q shared.PageQuery) (shared.PageResult[*Invite], error)
	// Redemptions 批量读取各邀请注册的账号。
	Redemptions(ctx context.Context, ids []shared.ID) (map[string][]Redemption, error)
	// Revoke 撤销；已撤销时返回 false。
	Revoke(ctx context.Context, id shared.ID, at time.Time) (bool, error)
	// Redeem 在同一事务里确认仍可用、计数加一并登记注册的账号；不可用时返回说明原因的错误。
	// created 为 false 表示该账号此前已核销过（重试），没有新增使用。
	Redeem(ctx context.Context, id, userID shared.ID, now time.Time) (inv *Invite, created bool, err error)
	// Release 撤回某账号的核销：删掉登记并把计数减一；没有这条登记时什么也不做，released 为 false。
	Release(ctx context.Context, id, userID shared.ID) (released bool, err error)
	// ReleaseByUser 撤回某账号名下的核销（不论哪条邀请），返回被撤回的邀请；没有时返回 nil。
	ReleaseByUser(ctx context.Context, userID shared.ID) (*Invite, error)
}

// InviteCreated 生成邀请链接。订阅者：审计。
type InviteCreated struct {
	shared.BaseEvent
	Role    user.Role
	MaxUses *int
	Expires time.Time
}

// InviteRevoked 撤销邀请链接。订阅者：审计。
type InviteRevoked struct{ shared.BaseEvent }

// InviteRedeemed 通过邀请链接注册。订阅者：审计。
type InviteRedeemed struct {
	shared.BaseEvent
	UserID shared.ID
	Role   user.Role
}

// InviteRedemptionReleased 撤回一次核销（建号后续步骤失败或改为不带邀请注册）。订阅者：审计。
type InviteRedemptionReleased struct {
	shared.BaseEvent
	UserID shared.ID
}

func NewInviteRedemptionReleased(inviteID, userID shared.ID) InviteRedemptionReleased {
	return InviteRedemptionReleased{BaseEvent: shared.NewBaseEvent("invite.redemption_released", inviteID), UserID: userID}
}

func NewInviteCreated(i *Invite) InviteCreated {
	return InviteCreated{BaseEvent: shared.NewBaseEvent("invite.created", i.ID), Role: i.Role, MaxUses: i.MaxUses, Expires: i.ExpiresAt}
}

func NewInviteRevoked(id shared.ID) InviteRevoked {
	return InviteRevoked{BaseEvent: shared.NewBaseEvent("invite.revoked", id)}
}

func NewInviteRedeemed(i *Invite, userID shared.ID) InviteRedeemed {
	return InviteRedeemed{BaseEvent: shared.NewBaseEvent("invite.redeemed", i.ID), UserID: userID, Role: i.Role}
}
