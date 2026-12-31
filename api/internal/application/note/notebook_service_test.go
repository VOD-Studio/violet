package note

import (
	"context"
	"testing"
	"time"

	domainnote "violet-api/internal/domain/note"
	"violet-api/internal/domain/shared"
)

type stubNotebookRepo struct {
	items   []domainnote.NotebookAdminItem
	created *domainnote.Notebook
}

func (r *stubNotebookRepo) Create(_ context.Context, nb *domainnote.Notebook) error {
	r.created = nb
	r.items = append(r.items, domainnote.NotebookAdminItem{Notebook: nb})
	return nil
}

func (r *stubNotebookRepo) FindByID(_ context.Context, _ shared.ID) (*domainnote.Notebook, error) {
	return nil, domainnote.ErrNotebookNotFound
}

func (r *stubNotebookRepo) Save(_ context.Context, _ *domainnote.Notebook) error { return nil }
func (r *stubNotebookRepo) Delete(_ context.Context, _ shared.ID) error          { return nil }
func (r *stubNotebookRepo) ListAdmin(_ context.Context) ([]domainnote.NotebookAdminItem, error) {
	return r.items, nil
}
func (r *stubNotebookRepo) ReorderNotebooks(_ context.Context, _ []shared.ID) error { return nil }
func (r *stubNotebookRepo) ReorderNotes(_ context.Context, _ shared.ID, _ []shared.ID) error {
	return nil
}

func TestNotebookServiceCreateAppendsAfterMaxOrder(t *testing.T) {
	authorID := shared.NewID()
	now := time.Date(2026, 12, 31, 12, 0, 0, 0, time.UTC)
	remaining := domainnote.ReconstructNotebook(shared.NewID(), authorID, "已有笔记本", "", 3, now, now)

	repo := &stubNotebookRepo{
		items: []domainnote.NotebookAdminItem{{Notebook: remaining}},
	}
	svc := NewNotebookService(repo, nil)

	dto, err := svc.Create(context.Background(), CreateNotebookInput{
		UserID:      authorID.String(),
		Title:       "新笔记本",
		Description: "应排在最后",
	})
	if err != nil {
		t.Fatalf("Create failed: %v", err)
	}
	if dto.SortOrder != 4 {
		t.Fatalf("expected sort_order 4 after existing max order 3, got %d", dto.SortOrder)
	}
	if repo.created == nil || repo.created.SortOrder() != 4 {
		t.Fatalf("expected persisted notebook sort_order 4, got %+v", repo.created)
	}
}
