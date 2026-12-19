package invite

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/user"
)

func TestNewDefaultsAndLimits(t *testing.T) {
	now := time.Date(2026, 12, 19, 0, 0, 0, 0, time.UTC)
	inv, err := New(NewInput{CreatedBy: shared.NewID()}, now)
	require.NoError(t, err)
	assert.Equal(t, user.RoleUser, inv.Role)
	assert.Equal(t, now.Add(DefaultTTL), inv.ExpiresAt)
	assert.Nil(t, inv.MaxUses)

	_, err = New(NewInput{Role: user.RoleAdmin, CreatedBy: shared.NewID()}, now)
	assert.ErrorIs(t, err, ErrRoleNotAllowed)
	zero := 0
	_, err = New(NewInput{MaxUses: &zero, CreatedBy: shared.NewID()}, now)
	assert.Error(t, err)
	_, err = New(NewInput{ExpiresIn: 91 * 24 * time.Hour, CreatedBy: shared.NewID()}, now)
	assert.Error(t, err)
}

func TestStatusPrecedenceAndReasons(t *testing.T) {
	now := time.Date(2026, 12, 19, 0, 0, 0, 0, time.UTC)
	one := 1
	inv := &Invite{MaxUses: &one, ExpiresAt: now.Add(time.Hour)}
	assert.Equal(t, StatusActive, inv.StatusAt(now))
	assert.NoError(t, inv.RedeemError(now))

	assert.ErrorIs(t, inv.RedeemError(now.Add(time.Hour)), ErrExpired, "到期那一刻即过期")
	inv.UsedCount = 1
	assert.ErrorIs(t, inv.RedeemError(now.Add(2*time.Hour)), ErrExhausted, "用完优先于过期")
	inv.RevokedAt = &now
	assert.ErrorIs(t, inv.RedeemError(now), ErrRevoked, "撤销优先于其余原因")
}
