package gorm

import (
	"context"
	"time"

	appnote "violet-api/internal/application/note"
	apppost "violet-api/internal/application/post"
	domainnote "violet-api/internal/domain/note"
	domainpost "violet-api/internal/domain/post"
	domainpublication "violet-api/internal/domain/publication"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type gormTxContextKey struct{}

func withGormTx(ctx context.Context, tx *gorm.DB) context.Context {
	return context.WithValue(ctx, gormTxContextKey{}, tx)
}

func gormTxFromContext(ctx context.Context) (*gorm.DB, bool) {
	tx, ok := ctx.Value(gormTxContextKey{}).(*gorm.DB)
	return tx, ok && tx != nil
}

// PostPublicationUnitOfWork 在同一事务中提供文章与发布物仓储。
type PostPublicationUnitOfWork struct{ db *gorm.DB }

// NewPostPublicationUnitOfWork 绑定数据库句柄；Do 回调中的文章与投影仓储共享事务。
func NewPostPublicationUnitOfWork(db *gorm.DB) *PostPublicationUnitOfWork {
	return &PostPublicationUnitOfWork{db: db}
}

// Do 在同一 PostgreSQL 事务内执行文章与发布物写入。
func (u *PostPublicationUnitOfWork) Do(ctx context.Context, fn func(apppost.PublicationTransaction) error) error {
	return u.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return fn(&postPublicationTransaction{tx: tx, posts: NewPostRepository(tx), publications: NewPublicationRepository(tx)})
	})
}

type postPublicationTransaction struct {
	tx           *gorm.DB
	posts        *PostRepository
	publications domainpublication.Writer
}

func (t *postPublicationTransaction) Posts() domainpost.PostRepository       { return t.posts }
func (t *postPublicationTransaction) Publications() domainpublication.Writer { return t.publications }
func (t *postPublicationTransaction) TxContext(ctx context.Context) context.Context {
	return withGormTx(ctx, t.tx)
}

func (t *postPublicationTransaction) LockActivePost(ctx context.Context, id shared.ID) (*domainpost.Post, error) {
	return findPostByID(t.posts.db.WithContext(ctx).Clauses(clause.Locking{Strength: "UPDATE"}), id)
}

// LockDuePosts 多实例跳过已由其他事务认领的文章；锁一直持有到投影一起提交。
func (t *postPublicationTransaction) LockDuePosts(ctx context.Context, now time.Time, limit int) ([]*domainpost.Post, error) {
	if limit <= 0 {
		return nil, shared.BadRequest("到期文章批量上限必须大于零")
	}
	var rows []model.Post
	err := t.posts.db.WithContext(ctx).Preload("Tags").
		Where("status = ? AND scheduled_at <= ?", domainpost.StatusScheduled, now).
		Order(scheduledPostOrder).Limit(limit).
		Clauses(clause.Locking{Strength: "UPDATE", Options: "SKIP LOCKED"}).Find(&rows).Error
	if err != nil {
		return nil, shared.Internal("读取到期文章失败", err)
	}
	return postsToDomain(rows), nil
}

// SavePostStatus 只修改已加锁活跃行的状态与时间，不替换正文或标签关联。
func (t *postPublicationTransaction) SavePostStatus(ctx context.Context, p *domainpost.Post) error {
	row := model.Post{ID: p.ID().UUID()}
	result := t.posts.db.WithContext(ctx).Model(&row).Where("updated_at = ?", p.UpdatedAt()).
		Updates(map[string]any{"status": p.Status(), "scheduled_at": p.ScheduledAt(), "published_at": p.PublishedAt()})
	if result.Error != nil {
		return shared.Internal("保存文章状态失败", result.Error)
	}
	if result.RowsAffected == 0 {
		return shared.Conflict("文章已更改或删除，请刷新后重试")
	}
	p.MarkPersisted(p.CreatedAt(), row.UpdatedAt)
	return nil
}

// NotePublicationUnitOfWork 在同一事务中提供笔记与发布物仓储。
type NotePublicationUnitOfWork struct{ db *gorm.DB }

// NewNotePublicationUnitOfWork 绑定数据库句柄；Do 回调中的笔记与投影仓储共享事务。
func NewNotePublicationUnitOfWork(db *gorm.DB) *NotePublicationUnitOfWork {
	return &NotePublicationUnitOfWork{db: db}
}

// Do 在同一 PostgreSQL 事务内执行笔记与发布物写入。
func (u *NotePublicationUnitOfWork) Do(ctx context.Context, fn func(appnote.PublicationTransaction) error) error {
	return u.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return fn(&notePublicationTransaction{tx: tx, notes: NewNoteRepository(tx), publications: NewPublicationRepository(tx)})
	})
}

type notePublicationTransaction struct {
	tx           *gorm.DB
	notes        domainnote.Repository
	publications domainpublication.Writer
}

func (t *notePublicationTransaction) Notes() domainnote.Repository           { return t.notes }
func (t *notePublicationTransaction) Publications() domainpublication.Writer { return t.publications }
func (t *notePublicationTransaction) TxContext(ctx context.Context) context.Context {
	return withGormTx(ctx, t.tx)
}

var _ apppost.PublicationUnitOfWork = (*PostPublicationUnitOfWork)(nil)
var _ appnote.PublicationUnitOfWork = (*NotePublicationUnitOfWork)(nil)
