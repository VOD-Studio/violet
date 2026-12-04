package app

import (
	"gorm.io/gorm"

	appjournal "violet-api/internal/application/journal"
	appnote "violet-api/internal/application/note"
	appactivity "violet-api/internal/application/repositoryactivity"
	domainsettings "violet-api/internal/domain/settings"
	infragithub "violet-api/internal/infrastructure/github"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	journalhttp "violet-api/internal/interfaces/http/handler/journal"
)

type JournalContainer struct {
	Handler  *journalhttp.Handler
	Activity *appactivity.Service
}

func NewJournalContainer(db *gorm.DB, notes *appnote.Service, settings domainsettings.SettingsStore) *JournalContainer {
	activity := appactivity.NewService(
		gormrepo.NewProjectRepository(db),
		infragithub.NewActivityAdapter(),
		gormrepo.NewRepositoryActivityRepository(db),
	)
	return &JournalContainer{
		Activity: activity,
		Handler:  journalhttp.NewHandler(appjournal.NewService(notes, activity, settings)),
	}
}
