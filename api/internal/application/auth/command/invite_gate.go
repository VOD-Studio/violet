package command

import (
	"context"

	"github.com/rs/zerolog/log"

	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/user"
)

// InviteGate 注册入口的邀请校验与核销（由 application/invite.Service 实现）。
//
// Admit：带了令牌就必须可用；没带且站点仅限邀请时拒绝；返回 nil 表示无需核销。
// Redeem：新账号建成后核销，返回应授予的角色。
type InviteGate interface {
	Admit(ctx context.Context, token string) (*shared.ID, error)
	Redeem(ctx context.Context, inviteID, userID shared.ID) (user.Role, error)
}

// pendingInviteStore 邮箱注册在验证前记下所持邀请（UserRepository 实现）。
type pendingInviteStore interface {
	SetPendingInvite(ctx context.Context, userID shared.ID, inviteID *shared.ID) error
	PendingInvite(ctx context.Context, userID shared.ID) (*shared.ID, error)
}

// WithInvites 为邮箱注册接上邀请校验。
func (h *RegisterUserHandler) WithInvites(gate InviteGate) *RegisterUserHandler {
	h.invites = gate
	return h
}

// WithInvites 为邮箱验证接上邀请核销。
func (h *VerifyEmailHandler) WithInvites(gate InviteGate) *VerifyEmailHandler {
	h.invites = gate
	return h
}

// WithInvites 为 GitHub 首次登录建号接上邀请校验。
func (h *GithubLoginHandler) WithInvites(gate InviteGate) *GithubLoginHandler {
	h.invites = gate
	return h
}

// WithInvites 为 Google 首次登录建号接上邀请校验。
func (h *GoogleLoginHandler) WithInvites(gate InviteGate) *GoogleLoginHandler {
	h.invites = gate
	return h
}

func admitInvite(ctx context.Context, gate InviteGate, token string) (*shared.ID, error) {
	if gate == nil {
		return nil, nil
	}
	return gate.Admit(ctx, token)
}

// redeemForOAuthUser 第三方首次登录已建好账号后核销邀请；核销失败（并发用完）时删掉刚建的账号，
// 避免绕过「仅限邀请注册」。
func redeemForOAuthUser(ctx context.Context, gate InviteGate, repo user.UserRepository, u *user.User, inviteID *shared.ID) error {
	if gate == nil || inviteID == nil {
		return nil
	}
	role, err := gate.Redeem(ctx, *inviteID, u.GetID())
	if err != nil {
		if delErr := repo.Delete(ctx, u.GetID()); delErr != nil {
			log.Error().Err(delErr).Str("user_id", u.GetID().String()).Msg("邀请核销失败后删除新账号失败")
		}
		return err
	}
	if role == u.Role() {
		return nil
	}
	if err := u.ChangeRole(role); err != nil {
		return err
	}
	return repo.Save(ctx, u)
}
