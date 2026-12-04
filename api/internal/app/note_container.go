package app

import (
	appnote "violet-api/internal/application/note"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	notehttp "violet-api/internal/interfaces/http/handler/note"

	"gorm.io/gorm"
)

type NoteContainer struct {
	Handler *notehttp.Handler
	Service *appnote.Service
}

func NewNoteContainer(db *gorm.DB) *NoteContainer {
	service := appnote.NewService(gormrepo.NewNoteRepository(db), gormrepo.NewNotePublicationUnitOfWork(db))
	return &NoteContainer{Handler: notehttp.NewHandler(service), Service: service}
}
