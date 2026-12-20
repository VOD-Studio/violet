package gorm

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	domaininvite "violet-api/internal/domain/invite"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/user"
)

// inviteRow 对应 user_invites 表（migration 197）。
type inviteRow struct {
	ID        uuid.UUID
	TokenHash string
	Role      string
	MaxUses   *int
	UsedCount int
	ExpiresAt time.Time
	RevokedAt *time.Time
	Note      string
	CreatedBy *uuid.UUID
	CreatedAt time.Time
}

func (inviteRow) TableName() string { return "user_invites" }

type inviteRedemptionRow struct {
	InviteID  uuid.UUID
	UserID    uuid.UUID
	CreatedAt time.Time
}

func (inviteRedemptionRow) TableName() string { return "user_invite_redemptions" }

func (r inviteRow) toDomain() *domaininvite.Invite {
	inv := &domaininvite.Invite{
		ID: shared.IDFromUUID(r.ID), Role: user.Role(r.Role), MaxUses: r.MaxUses, UsedCount: r.UsedCount,
		ExpiresAt: r.ExpiresAt, RevokedAt: r.RevokedAt, Note: r.Note, CreatedAt: r.CreatedAt,
	}
	if r.CreatedBy != nil {
		id := shared.IDFromUUID(*r.CreatedBy)
		inv.CreatedBy = &id
	}
	return inv
}

// InviteRepository 邀请链接 GORM 实现。
type InviteRepository struct{ db *gorm.DB }

func NewInviteRepository(db *gorm.DB) *InviteRepository { return &InviteRepository{db: db} }

var _ domaininvite.Repository = (*InviteRepository)(nil)

func (r *InviteRepository) Create(ctx context.Context, inv *domaininvite.Invite, tokenHash string) error {
	row := inviteRow{
		ID: inv.ID.UUID(), TokenHash: tokenHash, Role: string(inv.Role), MaxUses: inv.MaxUses,
		ExpiresAt: inv.ExpiresAt, Note: inv.Note, CreatedAt: inv.CreatedAt,
	}
	if inv.CreatedBy != nil {
		id := inv.CreatedBy.UUID()
		row.CreatedBy = &id
	}
	if err := r.db.WithContext(ctx).Create(&row).Error; err != nil {
		return shared.Internal("保存邀请链接失败", err)
	}
	return nil
}

func (r *InviteRepository) find(ctx context.Context, query string, arg any) (*domaininvite.Invite, error) {
	var row inviteRow
	err := r.db.WithContext(ctx).Where(query, arg).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domaininvite.ErrInvalid
	}
	if err != nil {
		return nil, shared.Internal("读取邀请链接失败", err)
	}
	return row.toDomain(), nil
}

func (r *InviteRepository) FindByTokenHash(ctx context.Context, tokenHash string) (*domaininvite.Invite, error) {
	return r.find(ctx, "token_hash = ?", tokenHash)
}

func (r *InviteRepository) FindByID(ctx context.Context, id shared.ID) (*domaininvite.Invite, error) {
	return r.find(ctx, "id = ?", id.UUID())
}

func (r *InviteRepository) List(ctx context.Context, q shared.PageQuery) (shared.PageResult[*domaininvite.Invite], error) {
	q = q.Normalize()
	db := r.db.WithContext(ctx).Model(&inviteRow{})
	var total int64
	if err := db.Count(&total).Error; err != nil {
		return shared.PageResult[*domaininvite.Invite]{}, shared.Internal("统计邀请链接失败", err)
	}
	var rows []inviteRow
	if err := db.Order("created_at DESC, id DESC").Offset(q.Offset()).Limit(q.Limit).Find(&rows).Error; err != nil {
		return shared.PageResult[*domaininvite.Invite]{}, shared.Internal("查询邀请链接失败", err)
	}
	items := make([]*domaininvite.Invite, len(rows))
	for i, row := range rows {
		items[i] = row.toDomain()
	}
	return shared.NewPageResult(q, items, total), nil
}

func (r *InviteRepository) Redemptions(ctx context.Context, ids []shared.ID) (map[string][]domaininvite.Redemption, error) {
	out := map[string][]domaininvite.Redemption{}
	if len(ids) == 0 {
		return out, nil
	}
	uuids := make([]uuid.UUID, len(ids))
	for i, id := range ids {
		uuids[i] = id.UUID()
	}
	var rows []struct {
		InviteID  uuid.UUID
		UserID    uuid.UUID
		Username  string
		CreatedAt time.Time
	}
	if err := r.db.WithContext(ctx).Table("user_invite_redemptions AS r").
		Select("r.invite_id, r.user_id, users.username, r.created_at").
		Joins("JOIN users ON users.id = r.user_id").
		Where("r.invite_id IN ?", uuids).Order("r.created_at ASC").Scan(&rows).Error; err != nil {
		return nil, shared.Internal("查询邀请注册记录失败", err)
	}
	for _, row := range rows {
		key := row.InviteID.String()
		out[key] = append(out[key], domaininvite.Redemption{
			UserID: shared.IDFromUUID(row.UserID), Username: row.Username, CreatedAt: row.CreatedAt,
		})
	}
	return out, nil
}

func (r *InviteRepository) Revoke(ctx context.Context, id shared.ID, at time.Time) (bool, error) {
	res := r.db.WithContext(ctx).Model(&inviteRow{}).
		Where("id = ? AND revoked_at IS NULL", id.UUID()).Update("revoked_at", at)
	if res.Error != nil {
		return false, shared.Internal("撤销邀请链接失败", res.Error)
	}
	return res.RowsAffected > 0, nil
}

// Redeem 锁住邀请行再判定，避免并发注册超出次数上限。
func (r *InviteRepository) Redeem(ctx context.Context, id, userID shared.ID, now time.Time) (*domaininvite.Invite, bool, error) {
	var redeemed *domaininvite.Invite
	created := false
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var row inviteRow
		err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&row, "id = ?", id.UUID()).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return domaininvite.ErrInvalid
		}
		if err != nil {
			return shared.Internal("读取邀请链接失败", err)
		}
		inv := row.toDomain()
		// 同一账号重试核销（如验证邮箱时激活失败后重来）直接视为成功，不重复计数；
		// 此时邀请即使已过期或用完，也是这个账号自己用掉的。
		// 账号已经核销过另一条邀请（核销后、激活前重新注册换了邀请）时，以真正用掉的那条为准，
		// 否则 user_id 唯一约束会让重试永远失败、账号卡在待验证。
		var prior inviteRedemptionRow
		err = tx.Where("user_id = ?", userID.UUID()).Take(&prior).Error
		if err == nil {
			if prior.InviteID == row.ID {
				redeemed = inv
				return nil
			}
			var used inviteRow
			if err := tx.Take(&used, "id = ?", prior.InviteID).Error; err != nil {
				return shared.Internal("读取已核销的邀请失败", err)
			}
			redeemed = used.toDomain()
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return shared.Internal("读取邀请注册记录失败", err)
		}
		if err := inv.RedeemError(now); err != nil {
			return err
		}
		if err := tx.Model(&inviteRow{}).Where("id = ?", row.ID).
			Update("used_count", gorm.Expr("used_count + 1")).Error; err != nil {
			return shared.Internal("登记邀请使用失败", err)
		}
		if err := tx.Create(&inviteRedemptionRow{InviteID: row.ID, UserID: userID.UUID(), CreatedAt: now}).Error; err != nil {
			return shared.Internal("登记邀请注册失败", err)
		}
		inv.UsedCount++
		redeemed = inv
		created = true
		return nil
	})
	if err != nil {
		return nil, false, err
	}
	return redeemed, created, nil
}

// Release 撤回核销：删掉该账号的登记并把使用次数退回一次，供建号后续步骤失败时回滚。
func (r *InviteRepository) Release(ctx context.Context, id, userID shared.ID) (bool, error) {
	released := false
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		res := tx.Where("invite_id = ? AND user_id = ?", id.UUID(), userID.UUID()).Delete(&inviteRedemptionRow{})
		if res.Error != nil {
			return shared.Internal("撤回邀请注册记录失败", res.Error)
		}
		if res.RowsAffected == 0 {
			return nil
		}
		if err := tx.Model(&inviteRow{}).Where("id = ? AND used_count > 0", id.UUID()).
			Update("used_count", gorm.Expr("used_count - 1")).Error; err != nil {
			return shared.Internal("退回邀请使用次数失败", err)
		}
		released = true
		return nil
	})
	if err != nil {
		return false, err
	}
	return released, nil
}

// ReleaseByUser 撤回某账号名下的核销（每个账号至多一条）并退回那条邀请的一次使用。
func (r *InviteRepository) ReleaseByUser(ctx context.Context, userID shared.ID) (*domaininvite.Invite, error) {
	var prior inviteRedemptionRow
	err := r.db.WithContext(ctx).Where("user_id = ?", userID.UUID()).Take(&prior).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, shared.Internal("读取邀请注册记录失败", err)
	}
	inviteID := shared.IDFromUUID(prior.InviteID)
	released, err := r.Release(ctx, inviteID, userID)
	if err != nil || !released {
		return nil, err
	}
	return r.FindByID(ctx, inviteID)
}

// SetPendingInvite 记下待验证账号所持的邀请；nil 表示清除。
func (r *UserRepository) SetPendingInvite(ctx context.Context, userID shared.ID, inviteID *shared.ID) error {
	var value any
	if inviteID != nil {
		value = inviteID.UUID()
	}
	if err := r.db.WithContext(ctx).Table("users").Where("id = ?", userID.UUID()).
		Update("pending_invite_id", value).Error; err != nil {
		return shared.Internal("保存待验证注册的邀请失败", err)
	}
	return nil
}

// PendingInvite 待验证账号所持的邀请；没有时返回 nil。
func (r *UserRepository) PendingInvite(ctx context.Context, userID shared.ID) (*shared.ID, error) {
	var row struct{ PendingInviteID *uuid.UUID }
	if err := r.db.WithContext(ctx).Table("users").Select("pending_invite_id").
		Where("id = ?", userID.UUID()).Take(&row).Error; err != nil {
		return nil, shared.Internal("读取待验证注册的邀请失败", err)
	}
	if row.PendingInviteID == nil {
		return nil, nil
	}
	id := shared.IDFromUUID(*row.PendingInviteID)
	return &id, nil
}
