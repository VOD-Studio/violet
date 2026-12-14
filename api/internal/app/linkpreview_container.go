package app

import (
	"context"
	"gorm.io/gorm"

	"violet-api/config"
	applp "violet-api/internal/application/linkpreview"
	domainimage "violet-api/internal/domain/image"
	infraimage "violet-api/internal/infrastructure/image"
	infralp "violet-api/internal/infrastructure/linkpreview"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	linkpreviewhttp "violet-api/internal/interfaces/http/handler/linkpreview"
)

// LinkPreviewContainer 链接卡片模块容器。
//
// 独立于 tweet：卡片缓存按 URL 跨内容共享，tweet 只是消费方之一。
type LinkPreviewContainer struct {
	// LinkCardHandler 处理网页预览和登录用户的 B 站视频查询。
	LinkCardHandler *linkpreviewhttp.Handler
	// Service 批量查询与惰性刷新用例（推文 DTO 组装复用同一实例）
	Service *applp.Service
}

// NewLinkPreviewContainer 装配链接卡片模块。
func NewLinkPreviewContainer(
	ctx context.Context,
	db *gorm.DB,
	cfg *config.Config,
	policies domainimage.PolicyProvider,
	encoder *infraimage.Encoder,
) *LinkPreviewContainer {
	covers := infralp.NewCoverStore(cfg.UploadDir, cfg.UploadPathPrefix, infraimage.NewProcessor(cfg.UploadDir, cfg.UploadPathPrefix, policies, encoder), nil)
	svc := applp.NewService(ctx, gormrepo.NewLinkCardRepository(db), infralp.NewFetcher(nil), covers, 4)
	bili := applp.NewBilibiliService(infralp.NewBilibiliSource(), covers)
	return &LinkPreviewContainer{
		LinkCardHandler: linkpreviewhttp.NewHandler(svc, bili),
		Service:         svc,
	}
}
