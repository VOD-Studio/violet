package gorm

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainnote "violet-api/internal/domain/note"
	"violet-api/internal/domain/shared"
)

// 一条手记只对应一篇文章；回收站里的文章仍算已转出，文章或手记物理删除后关系消失。
func TestNotePostDraftRepositoryIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	author := preseedAuthor(t, db)
	noteID, otherNote := uuid.New(), uuid.New()
	postID, otherPost := uuid.New(), uuid.New()
	require.NoError(t, db.Exec(`INSERT INTO notes (id, author_id, title, content_md, content_html, status)
		VALUES (?, ?, '手记', 'x', '<p>x</p>', 'draft'), (?, ?, '另一条', 'y', '<p>y</p>', 'draft')`,
		noteID, author.UUID(), otherNote, author.UUID()).Error)
	require.NoError(t, db.Exec(`INSERT INTO posts (id, title, slug, content_md, content_html, status, author_id)
		VALUES (?, '转出的文章', 'from-note', 'x', 'x', 'draft', ?), (?, '另一篇', 'other', 'y', 'y', 'draft', ?)`,
		postID, author.UUID(), otherPost, author.UUID()).Error)

	repo := NewNotePostDraftRepository(db)
	link, err := repo.FindByNote(ctx, shared.IDFromUUID(noteID))
	require.NoError(t, err)
	assert.Nil(t, link)

	require.NoError(t, repo.Link(ctx, shared.IDFromUUID(noteID), shared.IDFromUUID(postID)))
	assert.ErrorIs(t, repo.Link(ctx, shared.IDFromUUID(noteID), shared.IDFromUUID(otherPost)), domainnote.ErrPostDraftLinked)
	assert.ErrorIs(t, repo.Link(ctx, shared.IDFromUUID(otherNote), shared.IDFromUUID(postID)), domainnote.ErrPostDraftLinked, "一篇文章只来自一条手记")

	link, err = repo.FindByNote(ctx, shared.IDFromUUID(noteID))
	require.NoError(t, err)
	require.NotNil(t, link)
	assert.Equal(t, domainnote.PostDraftLink{PostID: shared.IDFromUUID(postID), Title: "转出的文章", Status: "draft"}, *link)

	require.NoError(t, db.Exec(`UPDATE posts SET deleted_at = NOW() WHERE id = ?`, postID).Error)
	link, err = repo.FindByNote(ctx, shared.IDFromUUID(noteID))
	require.NoError(t, err)
	require.NotNil(t, link)
	assert.True(t, link.Trashed, "回收站里的文章仍算已转出")

	require.NoError(t, db.Exec(`DELETE FROM posts WHERE id = ?`, postID).Error)
	link, err = repo.FindByNote(ctx, shared.IDFromUUID(noteID))
	require.NoError(t, err)
	assert.Nil(t, link, "文章彻底删除后可以再次转换")

	require.NoError(t, repo.Link(ctx, shared.IDFromUUID(otherNote), shared.IDFromUUID(otherPost)))
	require.NoError(t, db.Exec(`DELETE FROM notes WHERE id = ?`, otherNote).Error)
	var remaining int64
	require.NoError(t, db.Raw(`SELECT COUNT(*) FROM note_post_drafts`).Scan(&remaining).Error)
	assert.Zero(t, remaining, "手记删除后关系随之删除，文章保留")
	var posts int64
	require.NoError(t, db.Raw(`SELECT COUNT(*) FROM posts WHERE id = ?`, otherPost).Scan(&posts).Error)
	assert.Equal(t, int64(1), posts)
}
