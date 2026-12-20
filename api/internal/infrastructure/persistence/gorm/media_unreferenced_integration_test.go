package gorm

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appmedia "violet-api/internal/application/media"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func TestMediaLibraryUnreferencedFilterNeedsCompleteAudit(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	ownerID := preseedAuthor(t, db)
	files := NewFileRepository(db)
	refRepo := NewMediaReferenceRepository(db, "/uploads/")
	svc := appmedia.NewUploadService(files, nil, nil, nil, t.TempDir(), t.TempDir(), "/uploads").WithReferences(refRepo)

	mk := func(name, url string) *domainupload.File {
		id := domainshared.NewID()
		f, err := domainupload.NewFile(id, ownerID, domainupload.PurposeMaterial, name, "/tmp/"+name, url, 100, "image/webp", "hash-"+id.String()[:8])
		require.NoError(t, err)
		require.NoError(t, files.Save(ctx, f))
		return f
	}
	used := mk("unref-used.webp", "/uploads/material/2026/12/19/unref-used.webp")
	idle := mk("unref-idle.webp", "/uploads/material/2026/12/19/unref-idle.webp")
	hinted := mk("unref-hinted.webp", "/uploads/material/2026/12/19/unref-hinted.webp")
	require.NoError(t, db.Create(&model.Post{
		ID:         domainshared.NewID().UUID(),
		Title:      "未引用筛选",
		Slug:       "unref-filter",
		CoverImage: used.URL(),
		ContentMD:  "![外链](https://cdn.example.com" + hinted.URL() + ")",
		Status:     "draft",
		AuthorID:   ownerID.UUID(),
	}).Error)

	in := appmedia.ListFilesInput{Keyword: "unref-", Unreferenced: true}
	_, err := svc.ListAllFiles(ctx, in, domainshared.PageQuery{Page: 1, Limit: 20})
	require.ErrorIs(t, err, appmedia.ErrReferenceAuditIncomplete, "没核对过就不能说哪些没被引用")

	_, err = refRepo.ReconcileAll(ctx)
	require.NoError(t, err)
	page, err := svc.ListAllFiles(ctx, in, domainshared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	ids := make([]string, 0, len(page.Items))
	for _, item := range page.Items {
		ids = append(ids, item.ID)
	}
	assert.Equal(t, []string{idle.ID().String()}, ids, "被引用的和有未归一提示的都不算未引用")

	all, err := svc.ListAllFiles(ctx, appmedia.ListFilesInput{Keyword: "unref-"}, domainshared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	assert.Len(t, all.Items, 3)
}
