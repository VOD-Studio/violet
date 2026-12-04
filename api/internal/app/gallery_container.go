package app

import (
	appgallery "violet-api/internal/application/gallery"
	appshared "violet-api/internal/application/shared"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	galleryhttp "violet-api/internal/interfaces/http/handler/gallery"
	"violet-api/internal/middleware"

	"gorm.io/gorm"
)

type GalleryContainer struct {
	Handler *galleryhttp.Handler
	Service *appgallery.Service
}

func NewGalleryContainer(db *gorm.DB, bus appshared.EventBus, perm middleware.PermissionChecker) *GalleryContainer {
	repo := gormrepo.NewGalleryRepository(db)
	assets := gormrepo.NewGalleryAssetStore(db)
	users := gormrepo.NewGalleryUserDirectory(db)
	service := appgallery.NewService(repo, assets, gormrepo.NewGalleryUnitOfWork(db), bus, perm, users)
	return &GalleryContainer{Handler: galleryhttp.NewHandler(service), Service: service}
}
