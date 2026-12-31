package app

import (
	"time"

	appnote "violet-api/internal/application/note"
	apppost "violet-api/internal/application/post"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	notehttp "violet-api/internal/interfaces/http/handler/note"

	"gorm.io/gorm"
)

// siteLocation 无标题手记转文章时兜底标题里的日期按站点所在的上海时区计算。
var siteLocation = time.FixedZone("Asia/Shanghai", 8*60*60)

type NoteContainer struct {
	Handler   *notehttp.Handler
	Service   *appnote.Service
	Notebooks *appnote.NotebookService
}

func NewNoteContainer(db *gorm.DB, posts *apppost.Service) *NoteContainer {
	notes := gormrepo.NewNoteRepository(db)
	notebooksRepo := gormrepo.NewNotebookRepository(db)
	service := appnote.NewService(notes, gormrepo.NewNotePublicationUnitOfWork(db))
	notebooks := appnote.NewNotebookService(notebooksRepo, notes)
	drafts := appnote.NewPostDraftService(notes, gormrepo.NewNotePostDraftRepository(db), notePostDraftWriter{posts: posts}, siteLocation)
	return &NoteContainer{
		Handler:   notehttp.NewHandler(service).WithPostDrafts(drafts).WithNotebooks(notebooks),
		Service:   service,
		Notebooks: notebooks,
	}
}
