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
// Release：建号后续步骤失败时撤回核销，退回使用次数。
type InviteGate interface {
	Admit(ctx context.Context, token string) (*shared.ID, error)
	Redeem(ctx context.Context, inviteID, userID shared.ID) (user.Role, error)
	Release(ctx context.Context, inviteID, userID shared.ID) error
	ReleaseByUser(ctx context.Context, userID shared.ID) error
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
// 避免绕过「仅限邀请注册」。核销成功但授予角色失败时撤回核销并删掉账号，
// 否则账号会以默认角色留下、邀请被用掉，下次登录走老账号路径，角色再也补不回来。
func redeemForOAuthUser(ctx context.Context, gate InviteGate, repo user.UserRepository, u *user.User, inviteID *shared.ID) error {
	if gate == nil || inviteID == nil {
		return nil
	}
	role, err := gate.Redeem(ctx, *inviteID, u.GetID())
	if err != nil {
		discardOAuthUser(ctx, repo, u, "邀请核销失败后删除新账号失败")
		return err
	}
	if role == u.Role() {
		return nil
	}
	err = u.ChangeRole(role)
	if err == nil {
		err = repo.Save(ctx, u)
	}
	if err == nil {
		return nil
	}
	if relErr := gate.Release(ctx, *inviteID, u.GetID()); relErr != nil {
		log.Error().Err(relErr).Str("user_id", u.GetID().String()).Msg("授予邀请角色失败后撤回核销失败")
	}
	discardOAuthUser(ctx, repo, u, "授予邀请角色失败后删除新账号失败")
	return shared.Internal("按邀请设置账号角色失败，请重新登录", err)
}

func discardOAuthUser(ctx context.Context, repo user.UserRepository, u *user.User, msg string) {
	if err := repo.Delete(ctx, u.GetID()); err != nil {
		log.Error().Err(err).Str("user_id", u.GetID().String()).Msg(msg)
	}
}
