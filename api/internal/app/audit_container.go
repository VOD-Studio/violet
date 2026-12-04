package app

import (
	"gorm.io/gorm"

	appaudit "violet-api/internal/application/audit"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	audithttp "violet-api/internal/interfaces/http/handler/audit"
)

// AuditContainer 操作日志模块容器（读侧：订阅者写入，Query 读取）
type AuditContainer struct {
	AuditHandler *audithttp.Handler
}

func NewAuditContainer(db *gorm.DB) *AuditContainer {
	store := gormrepo.NewEventStore(db)
	query := appaudit.NewQuery(store)
	return &AuditContainer{
		AuditHandler: audithttp.NewHandler(query),
	}
}
