package invite

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appshared "violet-api/internal/application/shared"
	domaininvite "violet-api/internal/domain/invite"
	domainsettings "violet-api/internal/domain/settings"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/user"
	"violet-api/internal/middleware"
)

type memRepo struct {
	byHash map[string]*domaininvite.Invite
	byID   map[string]*domaininvite.Invite
	// redeemedBy 已核销过的账号，模拟仓储对同一账号重试的幂等处理
	redeemedBy map[string]bool
}

func newMemRepo() *memRepo {
	return &memRepo{byHash: map[string]*domaininvite.Invite{}, byID: map[string]*domaininvite.Invite{}}
}

func (m *memRepo) Create(_ context.Context, inv *domaininvite.Invite, hash string) error {
	m.byHash[hash], m.byID[inv.ID.String()] = inv, inv
	return nil
}
func (m *memRepo) FindByTokenHash(_ context.Context, hash string) (*domaininvite.Invite, error) {
	if inv, ok := m.byHash[hash]; ok {
		return inv, nil
	}
	return nil, domaininvite.ErrInvalid
}
func (m *memRepo) FindByID(_ context.Context, id shared.ID) (*domaininvite.Invite, error) {
	if inv, ok := m.byID[id.String()]; ok {
		return inv, nil
	}
	return nil, domaininvite.ErrInvalid
}
func (m *memRepo) List(context.Context, shared.PageQuery) (shared.PageResult[*domaininvite.Invite], error) {
	return shared.PageResult[*domaininvite.Invite]{}, nil
}
func (m *memRepo) Redemptions(context.Context, []shared.ID) (map[string][]domaininvite.Redemption, error) {
	return map[string][]domaininvite.Redemption{}, nil
}
func (m *memRepo) Revoke(_ context.Context, id shared.ID, at time.Time) (bool, error) {
	inv := m.byID[id.String()]
	if inv.RevokedAt != nil {
		return false, nil
	}
	inv.RevokedAt = &at
	return true, nil
}
func (m *memRepo) Redeem(_ context.Context, id, userID shared.ID, now time.Time) (*domaininvite.Invite, bool, error) {
	inv := m.byID[id.String()]
	if m.redeemedBy == nil {
		m.redeemedBy = map[string]bool{}
	}
	if m.redeemedBy[userID.String()] {
		return inv, false, nil
	}
	if err := inv.RedeemError(now); err != nil {
		return nil, false, err
	}
	inv.UsedCount++
	m.redeemedBy[userID.String()] = true
	return inv, true, nil
}
func (m *memRepo) ReleaseByUser(context.Context, shared.ID) (*domaininvite.Invite, error) {
	return nil, nil
}

func (m *memRepo) Release(_ context.Context, id, userID shared.ID) (bool, error) {
	if !m.redeemedBy[userID.String()] {
		return false, nil
	}
	delete(m.redeemedBy, userID.String())
	if inv := m.byID[id.String()]; inv != nil && inv.UsedCount > 0 {
		inv.UsedCount--
	}
	return true, nil
}

type fixedSettings struct{ inviteOnly bool }

func (f fixedSettings) GetAll(context.Context) (domainsettings.SiteSettings, error) {
	return domainsettings.SiteSettings{RegistrationInviteOnly: f.inviteOnly}, nil
}

type captureBus struct{ events []shared.DomainEvent }

func (b *captureBus) Publish(_ context.Context, ev []shared.DomainEvent) error {
	b.events = append(b.events, ev...)
	return nil
}

func (b *captureBus) Subscribe(string, appshared.EventHandler) {}

var _ appshared.EventBus = (*captureBus)(nil)

func operatorCtx() context.Context {
	return context.WithValue(context.Background(), middleware.UserIDKey, shared.NewID().String())
}

func TestAdmitFollowsInviteOnlySetting(t *testing.T) {
	ctx := context.Background()
	open := NewService(newMemRepo(), fixedSettings{}, &captureBus{})
	id, err := open.Admit(ctx, "")
	require.NoError(t, err)
	assert.Nil(t, id, "开放注册且没带邀请时无需核销")

	closed := NewService(newMemRepo(), fixedSettings{inviteOnly: true}, &captureBus{})
	_, err = closed.Admit(ctx, "")
	assert.ErrorIs(t, err, domaininvite.ErrInviteRequired)
	_, err = closed.Admit(ctx, "not-a-real-token")
	assert.ErrorIs(t, err, domaininvite.ErrInvalid)
}

func TestCreateAdmitRedeemAndRevoke(t *testing.T) {
	repo, bus := newMemRepo(), &captureBus{}
	svc := NewService(repo, fixedSettings{inviteOnly: true}, bus)
	one := 1
	created, err := svc.Create(operatorCtx(), CreateInput{Role: "author", MaxUses: &one})
	require.NoError(t, err)
	require.NotEmpty(t, created.Token)
	assert.Equal(t, "author", created.Role)
	assert.Equal(t, "active", created.Status)

	preview, err := svc.Preview(context.Background(), created.Token)
	require.NoError(t, err)
	assert.True(t, preview.Valid)

	id, err := svc.Admit(context.Background(), created.Token)
	require.NoError(t, err)
	role, err := svc.Redeem(context.Background(), *id, shared.NewID())
	require.NoError(t, err)
	assert.Equal(t, user.RoleAuthor, role)

	preview, err = svc.Preview(context.Background(), created.Token)
	require.NoError(t, err)
	assert.False(t, preview.Valid)
	assert.Equal(t, "邀请链接的使用次数已用完", preview.Reason)

	require.NoError(t, svc.Revoke(operatorCtx(), created.ID))
	require.NoError(t, svc.Revoke(operatorCtx(), created.ID), "重复撤销幂等")
	_, err = svc.Admit(context.Background(), created.Token)
	assert.ErrorIs(t, err, domaininvite.ErrRevoked)

	kinds := make([]string, 0, len(bus.events))
	for _, ev := range bus.events {
		kinds = append(kinds, ev.EventName())
	}
	assert.Equal(t, []string{"invite.created", "invite.redeemed", "invite.revoked"}, kinds)
}

func TestRedeemRetryPublishesOnce(t *testing.T) {
	repo, bus := newMemRepo(), &captureBus{}
	svc := NewService(repo, fixedSettings{inviteOnly: true}, bus)
	created, err := svc.Create(operatorCtx(), CreateInput{Role: "author"})
	require.NoError(t, err)
	id := shared.MustParseID(created.ID)
	account := shared.NewID()

	_, err = svc.Redeem(context.Background(), id, account)
	require.NoError(t, err)
	_, err = svc.Redeem(context.Background(), id, account)
	require.NoError(t, err, "同一账号重试核销照常成功")

	redeemed := 0
	for _, ev := range bus.events {
		if ev.EventName() == "invite.redeemed" {
			redeemed++
		}
	}
	assert.Equal(t, 1, redeemed, "重试不重复写核销审计")
}

func TestReleasePublishesRollbackAudit(t *testing.T) {
	repo, bus := newMemRepo(), &captureBus{}
	svc := NewService(repo, fixedSettings{inviteOnly: true}, bus)
	created, err := svc.Create(operatorCtx(), CreateInput{Role: "author"})
	require.NoError(t, err)
	id := shared.MustParseID(created.ID)
	account := shared.NewID()

	_, err = svc.Redeem(context.Background(), id, account)
	require.NoError(t, err)
	require.NoError(t, svc.Release(context.Background(), id, account))
	require.NoError(t, svc.Release(context.Background(), id, account), "重复撤回不报错")

	kinds := make([]string, 0, len(bus.events))
	for _, ev := range bus.events {
		kinds = append(kinds, ev.EventName())
	}
	assert.Equal(t, []string{"invite.created", "invite.redeemed", "invite.redemption_released"}, kinds,
		"撤回时补一条审计，重复撤回不再记")
}
