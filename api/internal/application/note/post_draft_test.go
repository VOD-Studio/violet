package note

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainnote "violet-api/internal/domain/note"
	"violet-api/internal/domain/shared"
)

type draftNoteRepo struct {
	domainnote.Repository
	note *domainnote.Note
}

func (f *draftNoteRepo) FindByID(_ context.Context, id shared.ID) (*domainnote.Note, error) {
	if f.note == nil || f.note.ID() != id {
		return nil, domainnote.ErrNotFound
	}
	return f.note, nil
}

type fakeLinks struct {
	link       *domainnote.PostDraftLink
	linkErr    error
	afterError *domainnote.PostDraftLink
	linked     []shared.ID
}

func (f *fakeLinks) FindByNote(context.Context, shared.ID) (*domainnote.PostDraftLink, error) {
	return f.link, nil
}

func (f *fakeLinks) Link(_ context.Context, _ shared.ID, postID shared.ID) error {
	if f.linkErr != nil {
		f.link = f.afterError
		return f.linkErr
	}
	f.linked = append(f.linked, postID)
	return nil
}

type fakePosts struct {
	created   []domainnote.PostDraft
	authors   []string
	discarded []string
	nextID    string
}

func (f *fakePosts) CreateDraft(_ context.Context, authorID string, draft domainnote.PostDraft) (string, string, error) {
	f.created = append(f.created, draft)
	f.authors = append(f.authors, authorID)
	return f.nextID, draft.Title, nil
}

func (f *fakePosts) DiscardDraft(_ context.Context, postID string) error {
	f.discarded = append(f.discarded, postID)
	return nil
}

func newDraftFixture(t *testing.T) (*domainnote.Note, *fakeLinks, *fakePosts, *PostDraftService) {
	t.Helper()
	n, err := domainnote.NewNote(shared.NewID(), shared.NewID(), "排障记录", "正文", "", []string{"ops"}, nil)
	require.NoError(t, err)
	links := &fakeLinks{}
	posts := &fakePosts{nextID: shared.NewID().String()}
	return n, links, posts, NewPostDraftService(&draftNoteRepo{note: n}, links, posts, time.UTC)
}

func TestPostDraftConvert_CreatesDraftAndLinks(t *testing.T) {
	n, links, posts, svc := newDraftFixture(t)
	actor := shared.NewID().String()

	got, err := svc.Convert(context.Background(), actor, n.ID().String())
	require.NoError(t, err)
	assert.True(t, got.Created)
	assert.Equal(t, PostDraftDTO{PostID: posts.nextID, Title: "排障记录", Status: "draft"}, got.Post)
	assert.Equal(t, []string{actor}, posts.authors, "转出的文章作者是操作者")
	assert.Equal(t, []string{"ops"}, posts.created[0].Tags)
	require.Len(t, links.linked, 1)
	assert.Equal(t, posts.nextID, links.linked[0].String())
}

func TestPostDraftConvert_ReturnsExistingWithoutCreating(t *testing.T) {
	n, links, posts, svc := newDraftFixture(t)
	existing := domainnote.PostDraftLink{PostID: shared.NewID(), Title: "已打磨", Status: "published", Trashed: true}
	links.link = &existing

	got, err := svc.Convert(context.Background(), shared.NewID().String(), n.ID().String())
	require.NoError(t, err)
	assert.False(t, got.Created)
	assert.Equal(t, PostDraftDTO{PostID: existing.PostID.String(), Title: "已打磨", Status: "published", Trashed: true}, got.Post)
	assert.Empty(t, posts.created)
}

func TestPostDraftConvert_ConcurrentConversionDiscardsLoser(t *testing.T) {
	n, links, posts, svc := newDraftFixture(t)
	winner := domainnote.PostDraftLink{PostID: shared.NewID(), Title: "排障记录", Status: "draft"}
	links.linkErr = domainnote.ErrPostDraftLinked
	links.afterError = &winner

	got, err := svc.Convert(context.Background(), shared.NewID().String(), n.ID().String())
	require.NoError(t, err)
	assert.False(t, got.Created)
	assert.Equal(t, winner.PostID.String(), got.Post.PostID)
	assert.Equal(t, []string{posts.nextID}, posts.discarded, "后到的草稿被物理删除")
}

func TestPostDraftConvert_UnknownNote(t *testing.T) {
	_, _, posts, svc := newDraftFixture(t)
	_, err := svc.Convert(context.Background(), shared.NewID().String(), "not-a-uuid")
	assert.ErrorIs(t, err, domainnote.ErrNotFound)
	_, err = svc.Convert(context.Background(), shared.NewID().String(), shared.NewID().String())
	assert.ErrorIs(t, err, domainnote.ErrNotFound)
	assert.Empty(t, posts.created)
}

func TestPostDraftFind(t *testing.T) {
	n, links, _, svc := newDraftFixture(t)
	got, err := svc.Find(context.Background(), n.ID().String())
	require.NoError(t, err)
	assert.Nil(t, got)
	links.link = &domainnote.PostDraftLink{PostID: shared.NewID(), Title: "t", Status: "draft"}
	got, err = svc.Find(context.Background(), n.ID().String())
	require.NoError(t, err)
	require.NotNil(t, got)
	assert.Equal(t, "draft", got.Status)
}
