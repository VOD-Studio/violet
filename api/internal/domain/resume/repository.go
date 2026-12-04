package resume

import (
	"context"

	"violet-api/internal/domain/shared"
)

// Repository 简历聚合仓储端口。
type Repository interface {
	// Create 持久化新建简历。
	Create(ctx context.Context, r *Resume) error
	// FindByID 按 ID 查询未删除的简历。
	FindByID(ctx context.Context, id shared.ID) (*Resume, error)
	// ListByOwner 列出指定用户的全部未删除简历（按更新时间倒序）。
	ListByOwner(ctx context.Context, ownerID shared.ID) ([]*Resume, error)
	// CountByOwner 统计指定用户当前未删除简历份数（用于配额校验）。
	CountByOwner(ctx context.Context, ownerID shared.ID) (int64, error)
	// FindPrimaryPublicByOwner 查找指定用户的唯一公开主简历。
	FindPrimaryPublicByOwner(ctx context.Context, ownerID shared.ID) (*Resume, error)
	// FindPublicPage 后台治理：分页列出全站已设为公开主简历的记录。
	FindPublicPage(ctx context.Context, search string, q shared.PageQuery) (shared.PageResult[*Resume], error)
	// SaveDraftWithVersion 仅写工作稿字段，不重写已发布内容或公开设置。
	SaveDraftWithVersion(ctx context.Context, r *Resume, expectedVersion int64) error
	// SaveWithVersion 按乐观锁更新简历全量状态，版本不匹配返回 ErrVersionConflict。
	SaveWithVersion(ctx context.Context, r *Resume, expectedVersion int64) error
	// ClearPrimaryPublicByOwner 取消指定用户除 excludeID 外的所有公开主简历标记。
	ClearPrimaryPublicByOwner(ctx context.Context, ownerID shared.ID, excludeID shared.ID) error
	// SoftDelete 软删除指定简历（校验乐观锁版本）。
	SoftDelete(ctx context.Context, id shared.ID, expectedVersion int64) error
}

// RevisionRepository 简历历史发布快照仓储端口。
type RevisionRepository interface {
	// Create 写入一条新的历史快照。
	Create(ctx context.Context, rev *Revision) error
	// NextRevisionNo 获取该简历下一个递增版本号。
	NextRevisionNo(ctx context.Context, resumeID shared.ID) (int, error)
	// ListByResume 按版本号倒序列出简历的历史快照。
	ListByResume(ctx context.Context, resumeID shared.ID, limit int) ([]*Revision, error)
	// FindByID 按简历 ID 与快照 ID 精确查询。
	FindByID(ctx context.Context, resumeID, revisionID shared.ID) (*Revision, error)
	// PruneOld 仅保留最近 keep 条快照，删除更早的历史记录。
	PruneOld(ctx context.Context, resumeID shared.ID, keep int) error
}

// UnitOfWork 为跨表/多记录原子操作提供事务边界（如发布+写快照、主简历原子切换、管理员下架联动停用短链）。
type UnitOfWork interface {
	WithinTransaction(ctx context.Context, fn func(ctx context.Context, repo Repository, revRepo RevisionRepository, shareRepo ShareLinkRepository) error) error
	// WithinCreationQuota 同一用户的检查与新建共享事务，配额已满时不执行 create。
	WithinCreationQuota(ctx context.Context, ownerID shared.ID, limit int, create func(Repository) error) error
}
