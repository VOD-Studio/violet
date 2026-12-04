package app

import (
	apppersona "violet-api/internal/application/persona"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	personahttp "violet-api/internal/interfaces/http/handler/persona"

	"gorm.io/gorm"
)

type PersonaContainer struct {
	Handler *personahttp.Handler
	Service *apppersona.Service
}

func NewPersonaContainer(db *gorm.DB) *PersonaContainer {
	repo := gormrepo.NewPersonaRepository(db)
	assets := gormrepo.NewPersonaAssetStore(db)
	service := apppersona.NewService(repo, assets, gormrepo.NewPersonaUnitOfWork(db))
	return &PersonaContainer{Handler: personahttp.NewHandler(service), Service: service}
}
