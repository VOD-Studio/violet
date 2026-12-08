package app

import (
	"gorm.io/gorm"

	authcmd "violet-api/internal/application/auth/command"
	appshared "violet-api/internal/application/shared"
	appuseradmin "violet-api/internal/application/useradmin"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	useradminhttp "violet-api/internal/interfaces/http/handler/useradmin"
)

// UserAdminContainer 用户管理模块容器
type UserAdminContainer struct {
	UserAdminHandler *useradminhttp.Handler
	Service          *appuseradmin.Service
}

func NewUserAdminContainer(db *gorm.DB, hasher authcmd.PasswordHasher, bus appshared.EventBus, sessionStore appshared.SessionStore) *UserAdminContainer {
	store := gormrepo.NewAdminUserStore(db)
	// 注销时批量吊销该用户全部 PAT（仅删除，无需凭据加解密件）
	patRepo := gormrepo.NewAPITokenRepository(db, nil)
	svc := appuseradmin.NewService(store, hasher, bus, sessionStore, patRepo)
	// 账号合并执行器（30+ 表迁移，与 store 同 db）
	svc.SetMerger(gormrepo.NewUserMergeExecutor(db))
	return &UserAdminContainer{UserAdminHandler: useradminhttp.NewHandler(svc), Service: svc}
}
