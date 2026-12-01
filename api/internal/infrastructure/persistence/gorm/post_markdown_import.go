package gorm

import (
	"context"
	"errors"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	apppost "blog-api/internal/application/post"
	"blog-api/internal/domain/post"
	"blog-api/internal/domain/shared"
	"blog-api/internal/infrastructure/persistence/gorm/model"
)

// WithinMarkdownImport 复用普通文章仓储的正文、标签关系及版本写入。
func (r *PostRepository) WithinMarkdownImport(ctx context.Context, fn func(apppost.MarkdownImportTransaction) error) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return fn(markdownImportTx{NewPostRepository(tx)})
	})
}

type markdownImportTx struct{ *PostRepository }

func (t markdownImportTx) AppendOwnedRootChapter(ctx context.Context, slug string, draft *post.Post) error {
	var book model.Series
	db := t.db.WithContext(ctx)
	// 书行锁串行化同一系列的并发导入；拿锁后再读取根范围的末位。
	err := db.Select("id", "author_id").Clauses(clause.Locking{Strength: "UPDATE"}).Where("slug = ?", slug).Take(&book).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return shared.BadRequest("series：找不到此 slug 的系列：" + slug)
	}
	if err != nil {
		return shared.Internal("读取导入目标系列失败", err)
	}
	if book.AuthorID != draft.AuthorID().UUID() {
		return shared.Forbidden("series：只能向自己的系列追加章节")
	}
	// 仅更改这篇刚插入的草稿，不重排其他章节，也不把分卷的顺序混入根范围。
	return db.Exec(`UPDATE posts SET series_id = ?, chapter_order = (
		SELECT COALESCE(MAX(chapter_order), -1) + 1 FROM posts
		WHERE series_id = ? AND series_section_id IS NULL AND deleted_at IS NULL
	) WHERE id = ?`, book.ID, book.ID, draft.ID().UUID()).Error
}
