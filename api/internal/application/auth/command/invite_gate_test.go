package command

import (
	"context"
	"errors"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainshared "violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

type gateStub struct {
	role           domainuser.Role
	redeemed       int
	released       int
	releasedByUser int
}

func (g *gateStub) Admit(context.Context, string) (*domainshared.ID, error) { return nil, nil }
func (g *gateStub) Redeem(context.Context, domainshared.ID, domainshared.ID) (domainuser.Role, error) {
	g.redeemed++
	return g.role, nil
}
func (g *gateStub) Release(context.Context, domainshared.ID, domainshared.ID) error {
	g.released++
	return nil
}
func (g *gateStub) ReleaseByUser(context.Context, domainshared.ID) error {
	g.releasedByUser++
	return nil
}

type saveFailRepo struct {
	domainuser.UserRepository
	saveErr error
	deleted []domainshared.ID
}

func (r *saveFailRepo) Save(context.Context, *domainuser.User) error { return r.saveErr }
func (r *saveFailRepo) Delete(_ context.Context, id domainshared.ID) error {
	r.deleted = append(r.deleted, id)
	return nil
}

func TestRedeemForOAuthUserRollsBackWhenRoleSaveFails(t *testing.T) {
	gate := &gateStub{role: domainuser.RoleAuthor}
	repo := &saveFailRepo{saveErr: errors.New("db down")}
	u := testUser()
	inviteID := domainshared.NewID()

	err := redeemForOAuthUser(context.Background(), gate, repo, u, &inviteID)

	require.Error(t, err)
	assert.Equal(t, 1, gate.released, "授予角色失败时要撤回核销，邀请可以重试")
	assert.Equal(t, []domainshared.ID{u.GetID()}, repo.deleted, "不留下默认角色的新账号")
}

func TestRedeemForOAuthUserKeepsAccountWhenRoleSaved(t *testing.T) {
	gate := &gateStub{role: domainuser.RoleAuthor}
	repo := &saveFailRepo{}
	u := testUser()
	inviteID := domainshared.NewID()

	require.NoError(t, redeemForOAuthUser(context.Background(), gate, repo, u, &inviteID))
	assert.Zero(t, gate.released)
	assert.Empty(t, repo.deleted)
	assert.Equal(t, domainuser.RoleAuthor, u.Role())
}
