package app

import (
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"

	appfriendlink "violet-api/internal/application/friendlink"
	appshared "violet-api/internal/application/shared"
	infraauth "violet-api/internal/infrastructure/auth"
	infraemail "violet-api/internal/infrastructure/email"
	infrafriendlink "violet-api/internal/infrastructure/friendlink"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	friendlinkhttp "violet-api/internal/interfaces/http/handler/friendlink"
)

type FriendLinkContainer struct {
	FriendLinkHandler *friendlinkhttp.Handler
	FriendLinkService *appfriendlink.Service
	FriendLinkRefresh *appfriendlink.RefreshWorker
}

// NewFriendLinkContainer 装配友链模块。
//
// redisClient 用于匿名友链申请邮箱验证码存储（与 comment 域同 Redis 不同前缀）；
// emailSender 用于匿名友链申请邮箱验证码两步流（PRD-0014）；
// userRepo 用于登录态从 user 资料覆盖 contact_email（防伪造）；
// bus 发布 friendlink.* 事件（审计订阅者消费）。
func NewFriendLinkContainer(db *gorm.DB, redisClient *redis.Client, emailSender *infraemail.Sender, bus appshared.EventBus) *FriendLinkContainer {
	friendLinkRepo := gormrepo.NewFriendLinkRepository(db)
	userRepo := gormrepo.NewUserRepository(db)
	codeStore := infraauth.NewRedisCodeStore(redisClient)
	svc := appfriendlink.NewService(friendLinkRepo, codeStore, emailSender, bus).WithProbeScheduler(friendLinkRepo)
	return &FriendLinkContainer{
		FriendLinkHandler: friendlinkhttp.NewHandler(svc, userRepo),
		FriendLinkService: svc,
		FriendLinkRefresh: appfriendlink.NewRefreshWorker(friendLinkRepo, infrafriendlink.NewFetcher()),
	}
}
