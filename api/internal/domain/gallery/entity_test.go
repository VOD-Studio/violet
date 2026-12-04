package gallery

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
)

func TestNewGalleryCreatesEmptyWorkingDraft(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)
	assert.Equal(t, int64(1), gallery.Version())
	assert.Equal(t, StatusDraft, gallery.Status())
	assert.Empty(t, gallery.WorkingRevision().Title())
	assert.Empty(t, gallery.WorkingRevision().Summary())
	assert.Empty(t, gallery.WorkingRevision().Items())
}

func TestReplaceWorkingDocumentRejectsDuplicateWithoutAdvancingVersion(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)
	fileID := shared.NewID()
	err = gallery.ReplaceWorkingDocument(1, "标题", "摘要", "", []DocumentItem{{FileID: fileID}, {FileID: fileID}})
	require.Error(t, err)
	assert.Equal(t, int64(1), gallery.Version())
	assert.Empty(t, gallery.WorkingRevision().Items())
}

func TestReplaceWorkingDocumentNormalizesOrderAndAllowsEmptyFields(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)
	first, second := shared.NewID(), shared.NewID()
	err = gallery.ReplaceWorkingDocument(1, "  ", "  ", "  ", []DocumentItem{
		{FileID: first, Caption: " 第一张 "},
		{FileID: second, AltTextOverride: " 第二张替代文本 "},
	})
	require.NoError(t, err)
	assert.Equal(t, int64(2), gallery.Version())
	assert.Equal(t, 0, gallery.WorkingRevision().Items()[0].Position())
	assert.Equal(t, 1, gallery.WorkingRevision().Items()[1].Position())
	assert.Equal(t, "第一张", gallery.WorkingRevision().Items()[0].Caption())
	assert.Empty(t, gallery.WorkingRevision().Title())
}

func TestReplaceWorkingDocumentRejectsMoreThanFiftyItems(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)
	items := make([]DocumentItem, MaxItems+1)
	for i := range items {
		items[i] = DocumentItem{FileID: shared.NewID(), Caption: fmt.Sprintf("图片 %d", i)}
	}
	require.Error(t, gallery.ReplaceWorkingDocument(1, "", "", "", items))
	assert.Equal(t, int64(1), gallery.Version())
}

func TestEnsureVersionReturnsConflict(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)
	err = gallery.EnsureVersion(2)
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeConflict))
}

func TestPublishRequiresCompleteWorkingRevisionAndAdvancesVersion(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)

	err = gallery.Publish(1, "gallery-slug", time.Now())
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeBadRequest))
	assert.Equal(t, int64(1), gallery.Version())

	first, second := shared.NewID(), shared.NewID()
	require.NoError(t, gallery.ReplaceWorkingDocument(1, "  作品标题  ", "摘要", "", []DocumentItem{{FileID: first}, {FileID: second}}))
	publishedAt := time.Date(2026, time.August, 31, 8, 0, 0, 0, time.UTC)
	require.NoError(t, gallery.Publish(2, "gallery-slug", publishedAt))

	assert.Equal(t, StatusPublished, gallery.Status())
	assert.Equal(t, "gallery-slug", gallery.Slug())
	require.NotNil(t, gallery.PublishedRevisionID())
	assert.True(t, gallery.PublishedRevisionID().Equal(gallery.WorkingRevision().ID()))
	require.NotNil(t, gallery.PublishedAt())
	assert.Equal(t, publishedAt, *gallery.PublishedAt())
	assert.Equal(t, int64(3), gallery.Version())
}

func TestPublishRejectsSingleImageAndSecondPublish(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)
	require.NoError(t, gallery.ReplaceWorkingDocument(1, "作品", "", "", []DocumentItem{{FileID: shared.NewID()}}))

	err = gallery.Publish(2, "gallery-slug", time.Now())
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeBadRequest))

	require.NoError(t, gallery.ReplaceWorkingDocument(2, "作品", "", "", []DocumentItem{{FileID: shared.NewID()}, {FileID: shared.NewID()}}))
	require.NoError(t, gallery.Publish(3, "gallery-slug", time.Now()))
	err = gallery.Publish(4, "another-slug", time.Now())
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeConflict))
}

func TestCloneWorkingRevisionPreservesPublishedSnapshot(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)
	first, second := shared.NewID(), shared.NewID()
	require.NoError(t, gallery.ReplaceWorkingDocument(1, "公开标题", "公开摘要", "  新疆  ", []DocumentItem{{FileID: first, Caption: "公开说明"}, {FileID: second}}))
	require.NoError(t, gallery.Publish(2, "gallery-slug", time.Now()))
	publishedID := *gallery.PublishedRevisionID()

	newRevisionID := shared.NewID()
	require.NoError(t, gallery.CloneWorkingRevision(newRevisionID))
	assert.True(t, gallery.WorkingRevision().ID().Equal(newRevisionID))
	assert.True(t, gallery.PublishedRevisionID().Equal(publishedID))
	assert.Equal(t, "公开标题", gallery.WorkingRevision().Title())
	assert.Equal(t, "公开说明", gallery.WorkingRevision().Items()[0].Caption())
	assert.Equal(t, "新疆", gallery.WorkingRevision().Location())
	require.NoError(t, gallery.ReplaceWorkingDocument(3, "公开标题", "公开摘要", "青岛", []DocumentItem{{FileID: first, Caption: "公开说明"}, {FileID: second}}))
	assert.Equal(t, "新疆", gallery.PublishedRevision().Location())
	assert.Equal(t, "青岛", gallery.WorkingRevision().Location())
	assert.Equal(t, int64(4), gallery.Version())
}

func TestGalleryStatusDerivesPublishedMaintenanceStates(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)
	first, second := shared.NewID(), shared.NewID()
	require.NoError(t, gallery.ReplaceWorkingDocument(1, "公开标题", "", "", []DocumentItem{{FileID: first}, {FileID: second}}))
	require.NoError(t, gallery.Publish(2, "stable-slug", time.Now()))
	assert.Equal(t, StatusPublished, gallery.Status())

	require.NoError(t, gallery.CloneWorkingRevision(shared.NewID()))
	require.NoError(t, gallery.ReplaceWorkingDocument(3, "维护中标题", "", "", []DocumentItem{{FileID: first}, {FileID: second}}))
	assert.Equal(t, StatusModified, gallery.Status())

	require.NoError(t, gallery.Unpublish(4, time.Now()))
	assert.Equal(t, StatusUnpublished, gallery.Status())
	assert.Equal(t, "stable-slug", gallery.Slug())
	require.NotNil(t, gallery.PublishedAt())

	require.NoError(t, gallery.Publish(5, "ignored-new-slug", time.Now()))
	assert.Equal(t, StatusPublished, gallery.Status())
	assert.Equal(t, "stable-slug", gallery.Slug())
}

func TestPublishReplacesModifiedRevisionButRejectsUnchangedPublishedRevision(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)
	first, second := shared.NewID(), shared.NewID()
	require.NoError(t, gallery.ReplaceWorkingDocument(1, "公开标题", "", "", []DocumentItem{{FileID: first}, {FileID: second}}))
	publishedAt := time.Date(2026, time.August, 31, 8, 0, 0, 0, time.UTC)
	require.NoError(t, gallery.Publish(2, "stable-slug", publishedAt))

	err = gallery.Publish(3, "another-slug", publishedAt.Add(time.Hour))
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeConflict))
	assert.Equal(t, int64(3), gallery.Version())

	require.NoError(t, gallery.CloneWorkingRevision(shared.NewID()))
	require.NoError(t, gallery.ReplaceWorkingDocument(3, "更新标题", "", "", []DocumentItem{{FileID: second}, {FileID: first}}))
	workingID := gallery.WorkingRevision().ID()
	require.NoError(t, gallery.Publish(4, "another-slug", publishedAt.Add(time.Hour)))
	require.NotNil(t, gallery.PublishedRevisionID())
	assert.True(t, gallery.PublishedRevisionID().Equal(workingID))
	assert.Equal(t, "stable-slug", gallery.Slug())
	assert.Equal(t, publishedAt, *gallery.PublishedAt())
	assert.Equal(t, int64(5), gallery.Version())
}

func TestUnpublishRequiresCurrentPublishedRevisionAndExpectedVersion(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)

	err = gallery.Unpublish(1, time.Now())
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeConflict))

	first, second := shared.NewID(), shared.NewID()
	require.NoError(t, gallery.ReplaceWorkingDocument(1, "公开标题", "", "", []DocumentItem{{FileID: first}, {FileID: second}}))
	require.NoError(t, gallery.Publish(2, "stable-slug", time.Now()))
	err = gallery.Unpublish(2, time.Now())
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeConflict))
	assert.Equal(t, int64(3), gallery.Version())
}

func TestLocationNormalizationEqualityAndLengthBoundary(t *testing.T) {
	gallery, err := NewGallery(shared.NewID(), shared.NewID(), shared.NewID())
	require.NoError(t, err)
	require.NoError(t, gallery.ReplaceWorkingDocument(1, "标题", "摘要", "  新疆  ", nil))
	assert.Equal(t, "新疆", gallery.WorkingRevision().Location())
	assert.True(t, gallery.WorkingDocumentEquals("标题", "摘要", " 新疆 ", nil))
	assert.False(t, gallery.WorkingDocumentEquals("标题", "摘要", "青岛", nil))
	require.Error(t, gallery.ReplaceWorkingDocument(2, "标题", "摘要", fmt.Sprintf("%0121d", 0), nil))
	assert.Equal(t, int64(2), gallery.Version())
	assert.Equal(t, "新疆", gallery.WorkingRevision().Location())
}
