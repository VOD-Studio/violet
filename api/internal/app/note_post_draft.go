package app

import (
	"context"

	apppost "violet-api/internal/application/post"
	domainnote "violet-api/internal/domain/note"
)

// notePostDraftWriter 让手记模块通过文章用例新建与回滚草稿，复用文章的 slug、
// 正文渲染、版本快照与素材引用登记。
type notePostDraftWriter struct{ posts *apppost.Service }

func (w notePostDraftWriter) CreateDraft(ctx context.Context, authorID string, draft domainnote.PostDraft) (string, string, error) {
	dto, err := w.posts.Create(ctx, apppost.CreateInput{
		AuthorID:  authorID,
		Title:     draft.Title,
		ContentMD: draft.ContentMD,
		Tags:      draft.Tags,
	})
	if err != nil {
		return "", "", err
	}
	return dto.ID, dto.Title, nil
}

func (w notePostDraftWriter) DiscardDraft(ctx context.Context, postID string) error {
	return w.posts.DiscardDraft(ctx, postID)
}
