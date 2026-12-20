package gorm

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	authcmd "violet-api/internal/application/auth/command"
	appinvite "violet-api/internal/application/invite"
	appshared "violet-api/internal/application/shared"
	domaininvite "violet-api/internal/domain/invite"
	domainsettings "violet-api/internal/domain/settings"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/user"
	"violet-api/internal/middleware"
)

type inviteOnlySettings struct{}

func (inviteOnlySettings) GetAll(context.Context) (domainsettings.SiteSettings, error) {
	return domainsettings.SiteSettings{RegistrationInviteOnly: true}, nil
}

type openRegistrationSettings struct{}

func (openRegistrationSettings) GetAll(context.Context) (domainsettings.SiteSettings, error) {
	return domainsettings.SiteSettings{}, nil
}

// 记下最近一次验证码，供测试完成邮箱验证。
type lastCodeMailer struct{ code string }

func (m *lastCodeMailer) SendVerificationCode(_ context.Context, _, code string) error {
	m.code = code
	return nil
}
func (m *lastCodeMailer) SendPasswordResetCode(context.Context, string, string) error { return nil }

type memCodes struct{ m map[string]string }

func (c *memCodes) Store(_ context.Context, prefix, id, hash string) error {
	c.m[prefix+id] = hash
	return nil
}
func (c *memCodes) Verify(_ context.Context, prefix, id, hash string) (bool, error) {
	return c.m[prefix+id] == hash, nil
}

type plainHasher struct{}

func (plainHasher) Hash(p string) (user.PasswordHash, error) {
	return user.NewPasswordHash("h:" + p), nil
}
func (plainHasher) Compare(h user.PasswordHash, p string) error {
	if h.String() != "h:"+p {
		return user.ErrInvalidCredentials
	}
	return nil
}

type nopBus struct{}

func (nopBus) Publish(context.Context, []shared.DomainEvent) error { return nil }
func (nopBus) Subscribe(string, appshared.EventHandler)            {}

// 仅限邀请注册时：没带邀请被拒；带邀请注册后验证邮箱才核销，并按邀请授予角色；次数用完后再注册被拒并说明原因。
func TestInviteIntegration_RegisterVerifyAndExhaust(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner := preseedAuthor(t, db)
	invites := appinvite.NewService(NewInviteRepository(db), inviteOnlySettings{}, nil)
	one := 1
	created, err := invites.Create(context.WithValue(ctx, middleware.UserIDKey, owner.String()),
		appinvite.CreateInput{Role: "author", MaxUses: &one})
	require.NoError(t, err)

	users := NewUserRepository(db)
	codes, mailer := &memCodes{m: map[string]string{}}, &lastCodeMailer{}
	register := authcmd.NewRegisterUserHandler(users, codes, mailer, plainHasher{}, nopBus{}).WithInvites(invites)
	verify := authcmd.NewVerifyEmailHandler(users, codes, nopBus{}).WithInvites(invites)

	_, err = register.Handle(ctx, authcmd.RegisterUserInput{Email: "a@example.com", Username: "invited_a", Password: "password123"})
	assert.ErrorIs(t, err, domaininvite.ErrInviteRequired)

	_, err = register.Handle(ctx, authcmd.RegisterUserInput{
		Email: "a@example.com", Username: "invited_a", Password: "password123", InviteToken: created.Token,
	})
	require.NoError(t, err)
	inv, err := NewInviteRepository(db).FindByID(ctx, shared.MustParseID(created.ID))
	require.NoError(t, err)
	assert.Equal(t, 0, inv.UsedCount, "邮箱验证前不算用掉")

	require.NoError(t, verify.Handle(ctx, authcmd.VerifyEmailInput{Email: "a@example.com", Code: mailer.code}))
	email, err := user.ParseEmail("a@example.com")
	require.NoError(t, err)
	u, err := users.FindByEmail(ctx, email)
	require.NoError(t, err)
	assert.True(t, u.EmailVerified())
	assert.Equal(t, user.RoleAuthor, u.Role())
	pending, err := users.PendingInvite(ctx, u.GetID())
	require.NoError(t, err)
	assert.Nil(t, pending)

	page, err := invites.List(ctx, shared.PageQuery{Page: 1, Limit: 10})
	require.NoError(t, err)
	require.Len(t, page.Items, 1)
	assert.Equal(t, "exhausted", page.Items[0].Status)
	require.Len(t, page.Items[0].Redemptions, 1)
	assert.Equal(t, "invited_a", page.Items[0].Redemptions[0].Username)

	_, err = register.Handle(ctx, authcmd.RegisterUserInput{
		Email: "b@example.com", Username: "invited_b", Password: "password123", InviteToken: created.Token,
	})
	assert.ErrorIs(t, err, domaininvite.ErrExhausted)

	_, _, err = NewInviteRepository(db).Redeem(ctx, shared.MustParseID(created.ID), owner, time.Now())
	assert.ErrorIs(t, err, domaininvite.ErrExhausted, "仓储层同样按次数上限拒绝")

	// 同一账号重试核销视为成功，不重复计数，即使邀请已用完。
	again, createdNow, err := NewInviteRepository(db).Redeem(ctx, shared.MustParseID(created.ID), u.GetID(), time.Now())
	require.NoError(t, err)
	assert.False(t, createdNow, "重试不算新的一次核销")
	assert.Equal(t, user.RoleAuthor, again.Role)
	inv, err = NewInviteRepository(db).FindByID(ctx, shared.MustParseID(created.ID))
	require.NoError(t, err)
	assert.Equal(t, 1, inv.UsedCount)
}

func TestInviteIntegration_OpenRetryWithoutInviteClearsStaleInvite(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner := preseedAuthor(t, db)
	invites := appinvite.NewService(NewInviteRepository(db), openRegistrationSettings{}, nil)
	created, err := invites.Create(context.WithValue(ctx, middleware.UserIDKey, owner.String()),
		appinvite.CreateInput{Role: "author"})
	require.NoError(t, err)

	users := NewUserRepository(db)
	codes, mailer := &memCodes{m: map[string]string{}}, &lastCodeMailer{}
	register := authcmd.NewRegisterUserHandler(users, codes, mailer, plainHasher{}, nopBus{}).WithInvites(invites)
	verify := authcmd.NewVerifyEmailHandler(users, codes, nopBus{}).WithInvites(invites)

	first, err := register.Handle(ctx, authcmd.RegisterUserInput{
		Email: "c@example.com", Username: "retry_c", Password: "password123", InviteToken: created.Token,
	})
	require.NoError(t, err)
	require.NoError(t, invites.Revoke(ctx, created.ID))

	// 邀请失效后，开放注册下不带邀请重填，验证时不应再去核销旧邀请。
	_, err = register.Handle(ctx, authcmd.RegisterUserInput{
		Email: "c@example.com", Username: "retry_c", Password: "password123", RegistrationToken: first.RegistrationToken,
	})
	require.NoError(t, err)
	require.NoError(t, verify.Handle(ctx, authcmd.VerifyEmailInput{Email: "c@example.com", Code: mailer.code}))
	email, err := user.ParseEmail("c@example.com")
	require.NoError(t, err)
	u, err := users.FindByEmail(ctx, email)
	require.NoError(t, err)
	assert.True(t, u.EmailVerified())
	assert.Equal(t, user.RoleUser, u.Role(), "没有邀请就是读者")
}

// 并发的验证已核销旧邀请、却在激活时输给了不带邀请的重填；下一次验证撤回那次核销，按读者激活。
func TestInviteIntegration_VerifyAfterClearedInviteReleasesPriorRedemption(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner := preseedAuthor(t, db)
	invites := appinvite.NewService(NewInviteRepository(db), openRegistrationSettings{}, nil)
	one := 1
	created, err := invites.Create(context.WithValue(ctx, middleware.UserIDKey, owner.String()),
		appinvite.CreateInput{Role: "author", MaxUses: &one})
	require.NoError(t, err)
	inviteID := shared.MustParseID(created.ID)

	users := NewUserRepository(db)
	codes, mailer := &memCodes{m: map[string]string{}}, &lastCodeMailer{}
	register := authcmd.NewRegisterUserHandler(users, codes, mailer, plainHasher{}, nopBus{}).WithInvites(invites)
	verify := authcmd.NewVerifyEmailHandler(users, codes, nopBus{}).WithInvites(invites)

	first, err := register.Handle(ctx, authcmd.RegisterUserInput{
		Email: "d@example.com", Username: "race_d", Password: "password123", InviteToken: created.Token,
	})
	require.NoError(t, err)
	email, err := user.ParseEmail("d@example.com")
	require.NoError(t, err)
	pending, err := users.FindByEmail(ctx, email)
	require.NoError(t, err)
	// 模拟并发验证已核销邀请但没激活成功
	_, err = invites.Redeem(ctx, inviteID, pending.GetID())
	require.NoError(t, err)

	_, err = register.Handle(ctx, authcmd.RegisterUserInput{
		Email: "d@example.com", Username: "race_d", Password: "password123", RegistrationToken: first.RegistrationToken,
	})
	require.NoError(t, err)
	require.NoError(t, verify.Handle(ctx, authcmd.VerifyEmailInput{Email: "d@example.com", Code: mailer.code}))

	u, err := users.FindByEmail(ctx, email)
	require.NoError(t, err)
	assert.Equal(t, user.RoleUser, u.Role(), "最近一次注册没带邀请，按读者激活")
	inv, err := NewInviteRepository(db).FindByID(ctx, inviteID)
	require.NoError(t, err)
	assert.Equal(t, 0, inv.UsedCount, "此前用掉的次数退回")
	page, err := invites.List(context.WithValue(ctx, middleware.UserIDKey, owner.String()), shared.PageQuery{Page: 1, Limit: 10})
	require.NoError(t, err)
	require.Len(t, page.Items, 1)
	assert.Empty(t, page.Items[0].Redemptions, "核销登记一并撤回")
}

// 撤回核销后计数退回，单次邀请可以被重新用掉；没有登记时撤回什么也不做。
func TestInviteIntegration_ReleaseReturnsUse(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner := preseedAuthor(t, db)
	other := preseedAuthor(t, db)
	invites := appinvite.NewService(NewInviteRepository(db), inviteOnlySettings{}, nil)
	one := 1
	created, err := invites.Create(context.WithValue(ctx, middleware.UserIDKey, owner.String()),
		appinvite.CreateInput{Role: "author", MaxUses: &one})
	require.NoError(t, err)
	repo := NewInviteRepository(db)
	id := shared.MustParseID(created.ID)

	_, createdNow, err := repo.Redeem(ctx, id, owner, time.Now())
	require.NoError(t, err)
	assert.True(t, createdNow, "首次核销")
	released, err := repo.Release(ctx, id, owner)
	require.NoError(t, err)
	assert.True(t, released)
	inv, err := repo.FindByID(ctx, id)
	require.NoError(t, err)
	assert.Equal(t, 0, inv.UsedCount)

	released, err = repo.Release(ctx, id, owner)
	require.NoError(t, err, "重复撤回不报错")
	assert.False(t, released, "没有登记时不算撤回")
	inv, err = repo.FindByID(ctx, id)
	require.NoError(t, err)
	assert.Equal(t, 0, inv.UsedCount, "没有登记时不再扣减")

	_, _, err = repo.Redeem(ctx, id, other, time.Now())
	require.NoError(t, err, "退回的次数可以给下一个账号用")
}

// 账号已核销过一条邀请后再拿另一条重试（核销后、激活前换了邀请），以真正用掉的那条为准，不会卡住也不多扣次数。
func TestInviteIntegration_RedeemKeepsPriorRedemption(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner := preseedAuthor(t, db)
	account := preseedAuthor(t, db)
	invites := appinvite.NewService(NewInviteRepository(db), inviteOnlySettings{}, nil)
	one := 1
	adminCtx := context.WithValue(ctx, middleware.UserIDKey, owner.String())
	first, err := invites.Create(adminCtx, appinvite.CreateInput{Role: "author", MaxUses: &one})
	require.NoError(t, err)
	second, err := invites.Create(adminCtx, appinvite.CreateInput{Role: "user", MaxUses: &one})
	require.NoError(t, err)
	repo := NewInviteRepository(db)
	firstID, secondID := shared.MustParseID(first.ID), shared.MustParseID(second.ID)

	_, _, err = repo.Redeem(ctx, firstID, account, time.Now())
	require.NoError(t, err)
	got, createdNow, err := repo.Redeem(ctx, secondID, account, time.Now())
	require.NoError(t, err)
	assert.False(t, createdNow, "沿用已有核销，不新增使用")
	assert.Equal(t, firstID, got.ID, "以已经用掉的邀请为准")
	assert.Equal(t, user.Role("author"), got.Role)
	untouched, err := repo.FindByID(ctx, secondID)
	require.NoError(t, err)
	assert.Equal(t, 0, untouched.UsedCount, "换来的邀请不被扣减")
}
