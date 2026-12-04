package comment

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"violet-api/internal/application/mocks"
	domain "violet-api/internal/domain/comment"
	domainpost "violet-api/internal/domain/post"
	"violet-api/internal/domain/shared"
	infraeventbus "violet-api/internal/infrastructure/eventbus"
)

func TestPostInteractionSwitches(t *testing.T) {
	postID := shared.NewID()
	uid := shared.NewID()
	html := "<p>hello world annotation target</p>"
	validAnchor, err := BuildFullBlockAnchor("hello world annotation target")
	require.NoError(t, err)

	makeArticle := func(allowComments, allowAnnotations bool) *domainpost.Post {
		a := articleForAnnotation(postID, html, "", domainpost.StatusPublished)
		a.SetAllowComments(allowComments)
		a.SetAllowAnnotations(allowAnnotations)
		return a
	}

	t.Run("关闭评论时拒绝自由评论与验证码，但允许批注", func(t *testing.T) {
		repo := new(mocks.MockCommentRepository)
		codeStore := new(mocks.MockCommentCodeStore)
		emailSender := new(mocks.MockCommentEmailSender)
		articles := &fakeArticleLookup{articles: map[shared.ID]*domainpost.Post{postID: makeArticle(false, true)}}
		svc := NewService(repo, nil, codeStore, emailSender, noopEmojiLookup{}, &fakeSitePolicy{enabled: true, moderation: false}, infraeventbus.NewInMemory(), articles)

		_, err := svc.Create(context.Background(), CreateInput{
			PostID: postID.String(), UserID: uid.String(),
			AuthorName: "bob", AuthorEmail: "bob@x.com", Body: "comment",
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "已关闭评论")

		err = svc.SendCode(context.Background(), SendCodeInput{PostID: postID.String(), Email: "anon@x.com"})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "已关闭评论")

		repo.On("Save", mock.Anything, mock.Anything).Return(nil).Once()
		dto, err := svc.Create(context.Background(), CreateInput{
			PostID: postID.String(), UserID: uid.String(),
			AuthorName: "bob", AuthorEmail: "bob@x.com", Body: "note", Anchor: validAnchor,
		})
		require.NoError(t, err)
		assert.NotNil(t, dto.Anchor)
		repo.AssertExpectations(t)
	})

	t.Run("关闭批注时拒绝新批注与回复批注，但允许自由评论", func(t *testing.T) {
		repo := new(mocks.MockCommentRepository)
		articles := &fakeArticleLookup{articles: map[shared.ID]*domainpost.Post{postID: makeArticle(true, false)}}
		svc := NewService(repo, nil, new(mocks.MockCommentCodeStore), new(mocks.MockCommentEmailSender), noopEmojiLookup{}, &fakeSitePolicy{enabled: true, moderation: false}, infraeventbus.NewInMemory(), articles)

		_, err := svc.Create(context.Background(), CreateInput{
			PostID: postID.String(), UserID: uid.String(),
			AuthorName: "bob", AuthorEmail: "bob@x.com", Body: "note", Anchor: validAnchor,
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "已关闭批注")

		parentAnchor, err := domain.NewComment(domain.CreateParams{
			ID: shared.NewID(), PostID: postID, UserID: &uid,
			Anchor: validAnchor, AuthorName: "alice", Body: "old note",
		})
		require.NoError(t, err)
		repo.On("FindByID", mock.Anything, parentAnchor.ID()).Return(parentAnchor, nil).Once()

		_, err = svc.Create(context.Background(), CreateInput{
			PostID: postID.String(), ParentID: parentAnchor.ID().String(), UserID: uid.String(),
			AuthorName: "bob", AuthorEmail: "bob@x.com", Body: "reply to note",
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "已关闭批注")

		repo.On("Save", mock.Anything, mock.Anything).Return(nil).Once()
		dto, err := svc.Create(context.Background(), CreateInput{
			PostID: postID.String(), UserID: uid.String(),
			AuthorName: "bob", AuthorEmail: "bob@x.com", Body: "free comment",
		})
		require.NoError(t, err)
		assert.Nil(t, dto.Anchor)
		repo.AssertExpectations(t)
	})
}
