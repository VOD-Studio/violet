package app

import (
	"gorm.io/gorm"

	appdrawpreset "violet-api/internal/application/drawpreset"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	drawpresethttp "violet-api/internal/interfaces/http/handler/drawpreset"
)

type DrawPresetContainer struct {
	Handler *drawpresethttp.Handler
}

func NewDrawPresetContainer(db *gorm.DB) *DrawPresetContainer {
	svc := appdrawpreset.NewService(gormrepo.NewDrawPresetRepository(db))
	return &DrawPresetContainer{Handler: drawpresethttp.NewHandler(svc)}
}
