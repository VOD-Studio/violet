package app

import (
	"gorm.io/gorm"

	appdiary "violet-api/internal/application/diary"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	diaryhttp "violet-api/internal/interfaces/http/handler/diary"
)

// DiaryContainer 聚合莫芙日记模块的服务与 HTTP 处理器。
type DiaryContainer struct {
	Handler *diaryhttp.Handler
	Service *appdiary.Service
}

func NewDiaryContainer(db *gorm.DB) *DiaryContainer {
	service := appdiary.NewService(gormrepo.NewDiaryRepository(db), gormrepo.NewUserRepository(db))
	return &DiaryContainer{
		Handler: diaryhttp.NewHandler(service),
		Service: service,
	}
}
