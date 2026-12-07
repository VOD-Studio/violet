package app

import (
	"gorm.io/gorm"

	apppost "violet-api/internal/application/post"
	appshared "violet-api/internal/application/shared"
	domainsettings "violet-api/internal/domain/settings"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	posthttp "violet-api/internal/interfaces/http/handler/post"
	"violet-api/internal/middleware"
)

// PostContainer 文章模块容器
type PostContainer struct {
	PostHandler      *posthttp.Handler
	PostService      *apppost.Service // 供 MCP 模块复用（tool handler 委托文章写操作）
	MarkdownImporter *apppost.MarkdownImporter
}

// NewPostContainer 装配文章模块。
// settingsStore 用于 import-url 的「AI 还原公式」功能读取 llm_* 配置。
func NewPostContainer(db *gorm.DB, perm middleware.PermissionChecker, settingsStore domainsettings.SettingsStore, bus appshared.EventBus, uploadPrefix string) *PostContainer {
	repo := gormrepo.NewPostRepository(db)
	userRepo := gormrepo.NewUserRepository(db)
	svc := apppost.NewService(repo, userRepo, perm, settingsStore, bus, gormrepo.NewPostPublicationUnitOfWork(db))
	importer := apppost.NewMarkdownImporter(repo, perm, uploadPrefix)
	handler := posthttp.NewHandler(svc, apppost.NewOrderService(repo, perm), apppost.NewViewQuery(gormrepo.NewPostViewRepository(db), perm), importer)
	return &PostContainer{PostHandler: handler, PostService: svc, MarkdownImporter: importer}
}
