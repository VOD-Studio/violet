package app

import (
	"context"

	"violet-api/config"
	authcmd "violet-api/internal/application/auth/command"
	authquery "violet-api/internal/application/auth/query"
	appinvite "violet-api/internal/application/invite"
	appsettings "violet-api/internal/application/settings"
	appshared "violet-api/internal/application/shared"
	"violet-api/internal/domain/user"
	infraauth "violet-api/internal/infrastructure/auth"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	authhttp "violet-api/internal/interfaces/http/handler/auth"
	invitehttp "violet-api/internal/interfaces/http/handler/invite"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
)

type AuthContainer struct {
	AuthHandler      *authhttp.Handler
	// InviteHandler 注册邀请链接的后台管理与注册页预检。
	InviteHandler    *invitehttp.Handler
	ensureSuperAdmin *authcmd.EnsureSuperAdminHandler
	// UpdateProfile 供根容器注入权威素材引用同步器。
	UpdateProfile *authcmd.UpdateProfileHandler
	// SessionStore 同时实现 appshared.SessionStore 与 middleware.SessionLookup，
	// 由 main.go 挂载 SessionAuth/OptionalSessionAuth/SessionAuthReadOnly 中间件时使用。
	SessionStore *infraauth.RedisSessionStore
}

func NewAuthContainer(
	db *gorm.DB,
	redisClient *redis.Client,
	cfg *config.Config,
	emailSender authcmd.EmailSender,
	bus appshared.EventBus,
	settingsSvc *appsettings.Service,
	oauthCreds *authcmd.OAuthCredentials,
) (*AuthContainer, error) {
	userRepo := gormrepo.NewUserRepository(db)
	roleRepo := gormrepo.NewRoleRepository(db)

	sessionStore := infraauth.NewRedisSessionStore(redisClient)
	codeStore := infraauth.NewRedisCodeStore(redisClient)
	linkTokens := infraauth.NewRedisLinkTokenStore(redisClient)

	hasher := authcmd.NewBcryptHasher()

	invites := appinvite.NewService(gormrepo.NewInviteRepository(db), settingsSvc, bus)
	register := authcmd.NewRegisterUserHandler(userRepo, codeStore, emailSender, hasher, bus).WithInvites(invites)
	login := authcmd.NewLoginHandler(userRepo, hasher, bus)
	google := authcmd.NewGoogleLoginHandler(userRepo, cfg.GoogleClientID, linkTokens, bus).WithInvites(invites)
	github := authcmd.NewGithubLoginHandler(userRepo, oauthCreds, linkTokens, bus).WithInvites(invites)
	confirmLink := authcmd.NewConfirmLinkHandler(userRepo, linkTokens, hasher, bus)
	bindProvider := authcmd.NewBindProviderHandler(userRepo, oauthCreds, bus)
	unbindProvider := authcmd.NewUnbindProviderHandler(userRepo, bus)
	logout := authcmd.NewLogoutHandler(sessionStore, bus)
	createSession := authcmd.NewCreateSessionHandler(userRepo, sessionStore)
	verify := authcmd.NewVerifyEmailHandler(userRepo, codeStore, bus).WithInvites(invites)
	forgot := authcmd.NewForgotPasswordHandler(userRepo, codeStore, emailSender, hasher)
	reset := authcmd.NewResetPasswordHandler(userRepo, codeStore, hasher, sessionStore)
	updatePf := authcmd.NewUpdateProfileHandler(userRepo)
	changePwd := authcmd.NewChangePasswordHandler(userRepo, hasher, sessionStore)

	getMe := authquery.NewGetMeHandler(userRepo, roleRepo)

	ensureSuperAdmin := authcmd.NewEnsureSuperAdminHandler(userRepo, hasher)

	authHandler := authhttp.NewHandler(
		register, login, google, github, confirmLink, bindProvider, unbindProvider,
		logout, createSession, verify, forgot, reset,
		updatePf, changePwd, getMe, settingsSvc, oauthCreds, cfg.Cookie, cfg.Session,
	)

	return &AuthContainer{AuthHandler: authHandler, InviteHandler: invitehttp.NewHandler(invites), ensureSuperAdmin: ensureSuperAdmin, UpdateProfile: updatePf, SessionStore: sessionStore}, nil
}

func (c *AuthContainer) SeedSuperAdmin(ctx context.Context, sa config.SuperAdminConfig) error {
	return c.ensureSuperAdmin.Handle(ctx, authcmd.EnsureSuperAdminInput{
		Email:    sa.Email,
		Username: sa.Username,
		Password: sa.Password,
	})
}

var _ user.UserRepository = (*gormrepo.UserRepository)(nil)
