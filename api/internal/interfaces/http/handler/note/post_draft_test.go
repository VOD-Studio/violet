package note

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appnote "violet-api/internal/application/note"
	domainnote "violet-api/internal/domain/note"
)

type stubPostDrafts struct {
	result appnote.ConvertResultDTO
	found  *appnote.PostDraftDTO
	err    error
	noteID string
}

func (s *stubPostDrafts) Find(_ context.Context, noteID string) (*appnote.PostDraftDTO, error) {
	s.noteID = noteID
	return s.found, s.err
}

func (s *stubPostDrafts) Convert(_ context.Context, _ string, noteID string) (appnote.ConvertResultDTO, error) {
	s.noteID = noteID
	return s.result, s.err
}

func routeWithID(id string, fn http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r.SetPathValue("id", id)
		fn(w, r)
	}
}

func TestConvertToPostDraft_StatusDependsOnCreated(t *testing.T) {
	drafts := &stubPostDrafts{result: appnote.ConvertResultDTO{Post: appnote.PostDraftDTO{PostID: "p1", Status: "draft"}, Created: true}}
	h := &Handler{drafts: drafts}
	rec := perform(routeWithID("n1", h.ConvertToPostDraft), http.MethodPost, "/admin/notes/n1/post-draft", nil)
	assert.Equal(t, http.StatusCreated, rec.Code)
	assert.Equal(t, "n1", drafts.noteID)

	drafts.result.Created = false
	rec = perform(routeWithID("n1", h.ConvertToPostDraft), http.MethodPost, "/admin/notes/n1/post-draft", nil)
	assert.Equal(t, http.StatusOK, rec.Code)
	var body struct {
		Data appnote.ConvertResultDTO `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	assert.Equal(t, "p1", body.Data.Post.PostID)
	assert.False(t, body.Data.Created)

	drafts.err = domainnote.ErrNotFound
	rec = perform(routeWithID("n1", h.ConvertToPostDraft), http.MethodPost, "/admin/notes/n1/post-draft", nil)
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestGetPostDraft_NullWhenNeverConverted(t *testing.T) {
	h := &Handler{drafts: &stubPostDrafts{}}
	rec := perform(routeWithID("n1", h.GetPostDraft), http.MethodGet, "/admin/notes/n1/post-draft", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	var body map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	assert.Nil(t, body["data"])
}
