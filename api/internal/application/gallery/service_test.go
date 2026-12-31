package gallery

import (
	"context"
	"fmt"
	"sort"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appshared "violet-api/internal/application/shared"
	domaingallery "violet-api/internal/domain/gallery"
	"violet-api/internal/domain/permission"
	domainpublication "violet-api/internal/domain/publication"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/upload"
	"violet-api/internal/middleware"
)

type fakeGalleryRepo struct {
	gallery       *domaingallery.Gallery
	saved         bool
	published     bool
	unpublished   bool
	deleted       bool
	obsoleteID    *shared.ID
	publishedRows []domaingallery.PublishedGallery
	publishedOne  domaingallery.PublishedGallery
	searched      []string
	lastCursor    *domaingallery.PublishedCursor
	lastLimit     int
	lastFilter    *domaingallery.ListFilter
}

func (r *fakeGalleryRepo) Create(_ context.Context, gallery *domaingallery.Gallery) error {
	r.gallery = gallery
	return nil
}
func (r *fakeGalleryRepo) FindByID(_ context.Context, _ shared.ID) (*domaingallery.Gallery, error) {
	if r.gallery == nil {
		return nil, domaingallery.ErrNotFound
	}
	return r.gallery, nil
}
func (r *fakeGalleryRepo) FindByIDForUpdate(ctx context.Context, id shared.ID) (*domaingallery.Gallery, error) {
	return r.FindByID(ctx, id)
}
func (r *fakeGalleryRepo) FindPage(_ context.Context, filter domaingallery.ListFilter, q shared.PageQuery) (shared.PageResult[*domaingallery.Gallery], error) {
	captured := filter
	r.lastFilter = &captured
	items := make([]*domaingallery.Gallery, 0)
	if r.gallery != nil && (filter.AuthorID == nil || filter.AuthorID.Equal(r.gallery.AuthorID())) {
		items = append(items, r.gallery)
	}
	return shared.NewPageResult(q, items, int64(len(items))), nil
}
func (r *fakeGalleryRepo) SaveWorking(_ context.Context, _ *domaingallery.Gallery, _ int64) error {
	r.saved = true
	return nil
}
func (r *fakeGalleryRepo) SavePublishingState(_ context.Context, gallery *domaingallery.Gallery, obsoleteRevisionID *shared.ID, _ int64) error {
	r.published = gallery.PublishedRevision() != nil
	r.unpublished = gallery.PublishedRevision() == nil
	r.obsoleteID = obsoleteRevisionID
	return nil
}
func (r *fakeGalleryRepo) Delete(_ context.Context, _ shared.ID, _ int64) error {
	r.deleted = true
	return nil
}
func (r *fakeGalleryRepo) SearchPublished(_ context.Context, keyword string, limit int) ([]domaingallery.PublishedGallery, error) {
	r.searched = append(r.searched, fmt.Sprintf("%s/%d", keyword, limit))
	return nil, nil
}

func (r *fakeGalleryRepo) FindPublishedPage(_ context.Context, cursor *domaingallery.PublishedCursor, limit int) ([]domaingallery.PublishedGallery, error) {
	r.lastCursor, r.lastLimit = cursor, limit
	rows := r.publishedRows
	if len(rows) > limit {
		rows = rows[:limit]
	}
	return rows, nil
}
func (r *fakeGalleryRepo) FindPublishedBySlug(_ context.Context, slug string) (domaingallery.PublishedGallery, error) {
	if r.publishedOne.Slug != slug {
		return domaingallery.PublishedGallery{}, domaingallery.ErrNotFound
	}
	return r.publishedOne, nil
}
func (r *fakeGalleryRepo) PublishedSummary(_ context.Context) (domaingallery.PublishedSummary, error) {
	summary := domaingallery.PublishedSummary{AlbumCount: int64(len(r.publishedRows))}
	for _, row := range r.publishedRows {
		summary.ImageCount += int64(len(row.Revision.Items()))
	}
	return summary, nil
}

type fakeAssetStore struct {
	assets     map[shared.ID]Asset
	deltas     map[shared.ID]int
	findCalls  int
	lockedRead bool
	lockedIDs  []shared.ID
}

func (s *fakeAssetStore) FindByIDs(_ context.Context, ids []shared.ID) ([]Asset, error) {
	s.findCalls++
	return s.find(ids), nil
}
func (s *fakeAssetStore) FindByIDsForUpdate(_ context.Context, ids []shared.ID) ([]Asset, error) {
	s.lockedRead = true
	s.lockedIDs = append([]shared.ID(nil), ids...)
	return s.find(ids), nil
}
func (s *fakeAssetStore) find(ids []shared.ID) []Asset {
	result := make([]Asset, 0, len(ids))
	for _, id := range ids {
		if asset, ok := s.assets[id]; ok {
			result = append(result, asset)
		}
	}
	return result
}
func (s *fakeAssetStore) UpdateRefCount(_ context.Context, id shared.ID, delta int) error {
	if s.deltas == nil {
		s.deltas = make(map[shared.ID]int)
	}
	s.deltas[id] += delta
	return nil
}

type fakeTransaction struct {
	repo         domaingallery.Repository
	assets       AssetStore
	publications domainpublication.Writer
}

func (t fakeTransaction) Galleries() domaingallery.Repository { return t.repo }
func (t fakeTransaction) Assets() AssetStore                  { return t.assets }
func (t fakeTransaction) Publications() domainpublication.Writer {
	if t.publications == nil {
		return noopPublicationWriter{}
	}
	return t.publications
}

type noopPublicationWriter struct{}

func (noopPublicationWriter) Upsert(context.Context, domainpublication.Entry) error { return nil }
func (noopPublicationWriter) Delete(context.Context, domainpublication.Kind, shared.ID) error {
	return nil
}

type fakeUnitOfWork struct{ tx Transaction }

func (u fakeUnitOfWork) Do(_ context.Context, fn func(Transaction) error) error { return fn(u.tx) }

// fakePermChecker 按授权表判定权限码,AND 语义同 production checker;
// 不复刻 root/superadmin 通配短路(canMaintain 的 root 分支由此独立短路)。
type fakePermChecker struct{ granted map[string]bool }

func (c fakePermChecker) HasPermission(_ string, _ bool, codes ...string) bool {
	for _, code := range codes {
		if !c.granted[code] {
			return false
		}
	}
	return true
}

type fakeUserDirectory struct {
	idsByName map[string]shared.ID
	namesByID map[shared.ID]string
}

func (d fakeUserDirectory) FindIDByUsername(_ context.Context, username string) (shared.ID, bool, error) {
	id, ok := d.idsByName[username]
	return id, ok, nil
}

func (d fakeUserDirectory) DisplayNamesByIDs(_ context.Context, ids []shared.ID) (map[shared.ID]string, error) {
	names := make(map[shared.ID]string, len(ids))
	for _, id := range ids {
		if name, ok := d.namesByID[id]; ok {
			names[id] = name
		}
	}
	return names, nil
}

// recordingBus 捕获发布的领域事件,供审计噪音与事件断言使用。
type recordingBus struct{ events []shared.DomainEvent }

func (b *recordingBus) Publish(_ context.Context, events []shared.DomainEvent) error {
	b.events = append(b.events, events...)
	return nil
}
func (b *recordingBus) Subscribe(string, appshared.EventHandler) {}

// actorCtx 构造带会话身份的 ctx,模拟 session 中间件注入。
func actorCtx(userID string) context.Context {
	ctx := context.WithValue(context.Background(), middleware.UserIDKey, userID)
	return context.WithValue(ctx, middleware.UserRoleKey, "admin")
}

func newServiceFixture(t *testing.T, owner shared.ID, initial []shared.ID) (*Service, *fakeGalleryRepo, *fakeAssetStore, *domaingallery.Gallery, *recordingBus) {
	t.Helper()
	gallery, err := domaingallery.NewGallery(shared.NewID(), owner, shared.NewID())
	require.NoError(t, err)
	if len(initial) > 0 {
		document := make([]domaingallery.DocumentItem, 0, len(initial))
		for _, id := range initial {
			document = append(document, domaingallery.DocumentItem{FileID: id})
		}
		require.NoError(t, gallery.ReplaceWorkingDocument(1, "旧标题", "", "", document))
	}
	repo := &fakeGalleryRepo{gallery: gallery}
	assets := &fakeAssetStore{assets: make(map[shared.ID]Asset), deltas: make(map[shared.ID]int)}
	for _, id := range initial {
		assets.assets[id] = readyImage(id, owner)
	}
	uow := fakeUnitOfWork{tx: fakeTransaction{repo: repo, assets: assets}}
	bus := &recordingBus{}
	perm := fakePermChecker{granted: map[string]bool{permission.GalleryManage.String(): true}}
	users := fakeUserDirectory{
		idsByName: map[string]shared.ID{"sun": owner},
		namesByID: map[shared.ID]string{owner: "作者"},
	}
	service := NewService(repo, assets, uow, bus, perm, users)
	return service, repo, assets, gallery, bus
}

func readyImage(id, owner shared.ID) Asset {
	return Asset{ID: id, OwnerID: owner, URL: "/image", MimeType: "image/jpeg", Status: upload.StatusReady}
}

func TestSaveRejectsStaleVersionBeforeTouchingAssets(t *testing.T) {
	owner := shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, nil)
	_, err := service.Save(context.Background(), SaveInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 2,
		Title: "标题", Summary: "", Items: []SaveItemInput{},
	})
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeConflict))
	assert.False(t, assets.lockedRead)
	assert.False(t, repo.saved)
}

func TestSaveRejectsNonOwner(t *testing.T) {
	owner := shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, nil)
	_, err := service.Save(context.Background(), SaveInput{
		UserID: shared.NewID().String(), GalleryID: gallery.ID().String(), ExpectedVersion: 1,
		Title: "", Summary: "", Items: []SaveItemInput{},
	})
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeForbidden))
	assert.False(t, assets.lockedRead)
	assert.False(t, repo.saved)
}

func TestSaveRejectsDuplicateBeforeTouchingAssets(t *testing.T) {
	owner, fileID := shared.NewID(), shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, nil)
	_, err := service.Save(context.Background(), SaveInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 1,
		Title: "", Summary: "", Items: []SaveItemInput{{FileID: fileID.String()}, {FileID: fileID.String()}},
	})
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeBadRequest))
	assert.False(t, assets.lockedRead)
	assert.False(t, repo.saved)
}

func TestSaveRejectsUnavailableOrNonImageAssets(t *testing.T) {
	tests := []struct {
		name  string
		asset func(id, owner shared.ID) Asset
	}{
		{name: "not ready", asset: func(id, owner shared.ID) Asset {
			return Asset{ID: id, OwnerID: owner, MimeType: "image/jpeg", Status: upload.StatusProcessing}
		}},
		{name: "not image", asset: func(id, owner shared.ID) Asset {
			return Asset{ID: id, OwnerID: owner, MimeType: "video/mp4", Status: upload.StatusReady}
		}},
		{name: "foreign owner", asset: func(id, _ shared.ID) Asset {
			return Asset{ID: id, OwnerID: shared.NewID(), MimeType: "image/jpeg", Status: upload.StatusReady}
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			owner, fileID := shared.NewID(), shared.NewID()
			service, repo, assets, gallery, _ := newServiceFixture(t, owner, nil)
			assets.assets[fileID] = tt.asset(fileID, owner)
			_, err := service.Save(context.Background(), SaveInput{
				UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 1,
				Title: "", Summary: "", Items: []SaveItemInput{{FileID: fileID.String()}},
			})
			require.Error(t, err)
			assert.True(t, shared.IsDomainError(err, shared.CodeBadRequest))
			assert.False(t, repo.saved)
		})
	}
}

func TestSaveUpdatesOnlyReferenceSetDifference(t *testing.T) {
	owner := shared.NewID()
	oldA, retainedB, addedC := shared.NewID(), shared.NewID(), shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{oldA, retainedB})
	assets.assets[retainedB] = readyImage(retainedB, owner)
	assets.assets[addedC] = readyImage(addedC, owner)

	dto, err := service.Save(context.Background(), SaveInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 2,
		Title: "新标题", Summary: "摘要",
		Items: []SaveItemInput{{FileID: retainedB.String()}, {FileID: addedC.String()}},
	})
	require.NoError(t, err)
	assert.True(t, repo.saved)
	assert.Equal(t, 1, assets.deltas[addedC])
	assert.Equal(t, -1, assets.deltas[oldA])
	assert.Zero(t, assets.deltas[retainedB])
	assert.ElementsMatch(t, []shared.ID{oldA, retainedB, addedC}, assets.lockedIDs)
	assert.True(t, sort.SliceIsSorted(assets.lockedIDs, func(i, j int) bool {
		return assets.lockedIDs[i].String() < assets.lockedIDs[j].String()
	}))
	assert.Equal(t, int64(3), dto.Version)
	assert.Len(t, dto.Items, 2)
}
func TestSavePublishedGalleryWithoutChangesIsIdempotent(t *testing.T) {
	owner, first, second := shared.NewID(), shared.NewID(), shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{first, second})
	require.NoError(t, gallery.Publish(2, "stable-slug", time.Now()))
	publishedRevisionID := *gallery.PublishedRevisionID()

	dto, err := service.Save(context.Background(), SaveInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 3,
		Title: " 旧标题 ", Items: []SaveItemInput{{FileID: first.String()}, {FileID: second.String()}},
	})

	require.NoError(t, err)
	assert.Equal(t, int64(3), dto.Version)
	assert.Equal(t, domaingallery.StatusPublished, dto.Status)
	assert.True(t, gallery.WorkingRevision().ID().Equal(publishedRevisionID))
	assert.False(t, repo.saved)
	assert.Empty(t, assets.deltas)
	assert.Empty(t, assets.lockedIDs)
}

func TestSaveCanRemoveAllExistingAssets(t *testing.T) {
	owner := shared.NewID()
	oldA, oldB := shared.NewID(), shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{oldA, oldB})

	dto, err := service.Save(context.Background(), SaveInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 2,
		Title: "清空工作稿", Items: []SaveItemInput{},
	})

	require.NoError(t, err)
	assert.True(t, repo.saved)
	assert.Equal(t, -1, assets.deltas[oldA])
	assert.Equal(t, -1, assets.deltas[oldB])
	assert.ElementsMatch(t, []shared.ID{oldA, oldB}, assets.lockedIDs)
	assert.Empty(t, dto.Items)
}

func TestPublishValidatesAssetsAndAdvancesVersion(t *testing.T) {
	owner, first, second := shared.NewID(), shared.NewID(), shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{first, second})
	assets.assets[first] = readyImage(first, owner)
	assets.assets[second] = readyImage(second, owner)

	dto, err := service.Publish(context.Background(), PublishInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 2,
	})

	require.NoError(t, err)
	assert.True(t, repo.published)
	assert.Equal(t, int64(3), dto.Version)
	assert.Equal(t, domaingallery.StatusPublished, dto.Status)
	require.NotNil(t, dto.Slug)
	assert.Contains(t, *dto.Slug, gallery.ID().String()[:8])
	require.NotNil(t, dto.PublishedAt)
	assert.ElementsMatch(t, []shared.ID{first, second}, assets.lockedIDs)
}

func TestPublishRejectsUnavailableAssetWithoutPersisting(t *testing.T) {
	owner, first, second := shared.NewID(), shared.NewID(), shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{first, second})
	assets.assets[first] = readyImage(first, owner)
	assets.assets[second] = Asset{ID: second, OwnerID: owner, MimeType: "image/jpeg", Status: upload.StatusProcessing}

	_, err := service.Publish(context.Background(), PublishInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 2,
	})

	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeBadRequest))
	assert.False(t, repo.published)
}

func TestPublishRejectsNonOwnerAndStaleVersionBeforeAssetLocks(t *testing.T) {
	owner, first, second := shared.NewID(), shared.NewID(), shared.NewID()
	for _, tt := range []struct {
		name            string
		userID          shared.ID
		expectedVersion int64
		code            shared.ErrorCode
	}{
		{name: "not owner", userID: shared.NewID(), expectedVersion: 2, code: shared.CodeForbidden},
		{name: "stale version", userID: owner, expectedVersion: 1, code: shared.CodeConflict},
	} {
		t.Run(tt.name, func(t *testing.T) {
			service, repo, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{first, second})
			_, err := service.Publish(context.Background(), PublishInput{
				UserID: tt.userID.String(), GalleryID: gallery.ID().String(), ExpectedVersion: tt.expectedVersion,
			})
			require.Error(t, err)
			assert.True(t, shared.IsDomainError(err, tt.code))
			assert.False(t, assets.lockedRead)
			assert.False(t, repo.published)
		})
	}
}

func TestSavePublishedGalleryUsesCopyOnWriteAndCountsNewRevisionReferences(t *testing.T) {
	owner, first, removed, added := shared.NewID(), shared.NewID(), shared.NewID(), shared.NewID()
	service, _, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{first, removed})
	require.NoError(t, gallery.Publish(2, "stable-slug", time.Now()))
	publishedRevisionID := *gallery.PublishedRevisionID()
	assets.assets[first] = readyImage(first, owner)
	assets.assets[added] = readyImage(added, owner)

	dto, err := service.Save(context.Background(), SaveInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 3,
		Title: "维护中的标题", Items: []SaveItemInput{{FileID: first.String()}, {FileID: added.String()}},
	})

	require.NoError(t, err)
	assert.Equal(t, int64(4), dto.Version)
	require.NotNil(t, dto.Slug)
	assert.Equal(t, "stable-slug", *dto.Slug)
	assert.False(t, gallery.WorkingRevision().ID().Equal(publishedRevisionID))
	assert.True(t, gallery.PublishedRevisionID().Equal(publishedRevisionID))
	assert.Equal(t, 1, assets.deltas[first])
	assert.Equal(t, 1, assets.deltas[added])
	assert.Zero(t, assets.deltas[removed])
}

func TestPublishModifiedGalleryReleasesOldSnapshotReferences(t *testing.T) {
	owner, retained, removed, added := shared.NewID(), shared.NewID(), shared.NewID(), shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{retained, removed})
	require.NoError(t, gallery.Publish(2, "stable-slug", time.Now()))
	oldPublishedID := *gallery.PublishedRevisionID()
	assets.assets[retained] = readyImage(retained, owner)
	assets.assets[added] = readyImage(added, owner)

	maintained, err := service.Save(context.Background(), SaveInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 3,
		Title: "更新标题", Summary: "更新摘要",
		Items: []SaveItemInput{{FileID: added.String(), Caption: "第一张"}, {FileID: retained.String(), AltTextOverride: "替代文本"}},
	})
	require.NoError(t, err)
	assets.deltas = make(map[shared.ID]int)

	updated, err := service.Publish(context.Background(), PublishInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: maintained.Version,
	})

	require.NoError(t, err)
	assert.True(t, repo.published)
	require.NotNil(t, repo.obsoleteID)
	assert.True(t, repo.obsoleteID.Equal(oldPublishedID))
	assert.Equal(t, -1, assets.deltas[retained])
	assert.Equal(t, -1, assets.deltas[removed])
	assert.Zero(t, assets.deltas[added])
	assert.Equal(t, domaingallery.StatusPublished, updated.Status)
	assert.Equal(t, "stable-slug", *updated.Slug)
	assert.Equal(t, "更新标题", updated.Title)
	assert.Equal(t, "更新摘要", updated.Summary)
	assert.Equal(t, added.String(), updated.Items[0].FileID)
	assert.Equal(t, "第一张", updated.Items[0].Caption)
	assert.Equal(t, "替代文本", updated.Items[1].AltTextOverride)
}

func TestUnpublishKeepsWorkingRevisionAndOnlyReleasesDistinctPublicSnapshot(t *testing.T) {
	owner, retained, removed, added := shared.NewID(), shared.NewID(), shared.NewID(), shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{retained, removed})
	require.NoError(t, gallery.Publish(2, "stable-slug", time.Now()))
	assets.assets[retained] = readyImage(retained, owner)
	assets.assets[added] = readyImage(added, owner)

	publishedDTO, err := service.Unpublish(actorCtx(owner.String()), VersionInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 3,
	})
	require.NoError(t, err)
	assert.True(t, repo.unpublished)
	assert.Nil(t, repo.obsoleteID)
	assert.Empty(t, assets.deltas)
	assert.Equal(t, domaingallery.StatusUnpublished, publishedDTO.Status)
	assert.Equal(t, "stable-slug", *publishedDTO.Slug)

	require.NoError(t, gallery.Publish(4, "ignored", time.Now()))
	maintained, err := service.Save(context.Background(), SaveInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 5,
		Title: "维护中", Items: []SaveItemInput{{FileID: retained.String()}, {FileID: added.String()}},
	})
	require.NoError(t, err)
	oldPublishedID := *gallery.PublishedRevisionID()
	assets.deltas = make(map[shared.ID]int)

	modifiedDTO, err := service.Unpublish(actorCtx(owner.String()), VersionInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: maintained.Version,
	})
	require.NoError(t, err)
	require.NotNil(t, repo.obsoleteID)
	assert.True(t, repo.obsoleteID.Equal(oldPublishedID))
	assert.Equal(t, -1, assets.deltas[retained])
	assert.Equal(t, -1, assets.deltas[removed])
	assert.Zero(t, assets.deltas[added])
	assert.Equal(t, domaingallery.StatusUnpublished, modifiedDTO.Status)
}

func TestDeleteReleasesEachEffectiveRevisionReference(t *testing.T) {
	owner, retained, removed, added := shared.NewID(), shared.NewID(), shared.NewID(), shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{retained, removed})
	require.NoError(t, gallery.Publish(2, "stable-slug", time.Now()))
	assets.assets[retained] = readyImage(retained, owner)
	assets.assets[added] = readyImage(added, owner)
	maintained, err := service.Save(context.Background(), SaveInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 3,
		Title: "维护中", Items: []SaveItemInput{{FileID: retained.String()}, {FileID: added.String()}},
	})
	require.NoError(t, err)
	assets.deltas = make(map[shared.ID]int)

	err = service.Delete(actorCtx(owner.String()), VersionInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: maintained.Version,
	})

	require.NoError(t, err)
	assert.True(t, repo.deleted)
	assert.Equal(t, -2, assets.deltas[retained])
	assert.Equal(t, -1, assets.deltas[removed])
	assert.Equal(t, -1, assets.deltas[added])
}

func TestMaintenanceRejectsStaleVersionBeforeAssetLocks(t *testing.T) {
	owner, first, second := shared.NewID(), shared.NewID(), shared.NewID()
	for _, tt := range []struct {
		name string
		call func(*Service, VersionInput) error
	}{
		{name: "unpublish", call: func(service *Service, input VersionInput) error {
			_, err := service.Unpublish(actorCtx(owner.String()), input)
			return err
		}},
		{name: "delete", call: func(service *Service, input VersionInput) error {
			return service.Delete(actorCtx(owner.String()), input)
		}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			service, repo, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{first, second})
			require.NoError(t, gallery.Publish(2, "stable-slug", time.Now()))
			err := tt.call(service, VersionInput{
				UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: 2,
			})
			require.Error(t, err)
			assert.True(t, shared.IsDomainError(err, shared.CodeConflict))
			assert.False(t, assets.lockedRead)
			assert.False(t, repo.deleted)
			assert.False(t, repo.unpublished)
		})
	}
}

func TestBrowsePublishedReturnsCompleteItemsAndStableCursor(t *testing.T) {
	owner := shared.NewID()
	service, repo, assets, _, _ := newServiceFixture(t, owner, nil)
	publishedAt := time.Date(2026, time.August, 31, 10, 0, 0, 0, time.UTC)
	rows := make([]domaingallery.PublishedGallery, 0, 3)
	for i := 0; i < 3; i++ {
		gallery, err := domaingallery.NewGallery(shared.NewID(), owner, shared.NewID())
		require.NoError(t, err)
		first, second := shared.NewID(), shared.NewID()
		require.NoError(t, gallery.ReplaceWorkingDocument(1, "公开作品", "摘要", "新疆", []domaingallery.DocumentItem{{FileID: first}, {FileID: second, AltTextOverride: "覆盖文本"}}))
		assets.assets[first] = Asset{ID: first, OwnerID: owner, URL: "/original-a", Thumbnail: "/thumb-a", AltText: "素材文本"}
		assets.assets[second] = Asset{ID: second, OwnerID: owner, URL: "/original-b", Thumbnail: "/thumb-b"}
		rows = append(rows, domaingallery.PublishedGallery{ID: gallery.ID(), Slug: "gallery-" + string(rune('a'+i)), PublishedAt: publishedAt.Add(-time.Duration(i) * time.Minute), Revision: gallery.WorkingRevision()})
	}
	repo.publishedRows = rows

	dtos, next, err := service.BrowsePublished(context.Background(), "", 2)
	require.NoError(t, err)
	assert.Len(t, dtos, 2)
	assert.Len(t, dtos[0].Items, 2)
	assert.Equal(t, "素材文本", dtos[0].Items[0].AltText)
	assert.Equal(t, "覆盖文本", dtos[0].Items[1].AltText)
	assert.Equal(t, "新疆", dtos[0].Location)
	summary, err := service.PublishedSummary(context.Background())
	require.NoError(t, err)
	assert.Equal(t, PublicGallerySummaryDTO{AlbumCount: 3, ImageCount: 6}, summary)
	assert.NotEmpty(t, next)
	assert.Equal(t, 3, repo.lastLimit)
	assert.Equal(t, 1, assets.findCalls)
	cursor, err := decodePublishedCursor(next)
	require.NoError(t, err)
	assert.True(t, cursor.ID.Equal(rows[1].ID))
	assert.Equal(t, rows[1].PublishedAt, cursor.PublishedAt)
}

func TestGetPublishedFallsBackToTitleAndPositionForAltText(t *testing.T) {
	owner, first, second := shared.NewID(), shared.NewID(), shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, nil)
	require.NoError(t, gallery.ReplaceWorkingDocument(1, "远山", "", "", []domaingallery.DocumentItem{{FileID: first}, {FileID: second}}))
	repo.publishedOne = domaingallery.PublishedGallery{ID: gallery.ID(), Slug: "far-mountain", PublishedAt: time.Now(), Revision: gallery.WorkingRevision()}
	assets.assets[first] = Asset{ID: first, URL: "/a", Thumbnail: "/ta"}
	assets.assets[second] = Asset{ID: second, URL: "/b", Thumbnail: "/tb"}

	dto, err := service.GetPublished(context.Background(), "far-mountain")
	require.NoError(t, err)
	assert.Equal(t, "远山 第 1 张", dto.Items[0].AltText)
	assert.Equal(t, "远山 第 2 张", dto.Items[1].AltText)
}

// newMaintainFixture 构造可自定义权限的维护场景夹具:gallery 已发布,moderator 持不同权限组合。
func newMaintainFixture(t *testing.T, granted map[string]bool) (*Service, *fakeGalleryRepo, *recordingBus, *domaingallery.Gallery, shared.ID) {
	t.Helper()
	owner, first, second := shared.NewID(), shared.NewID(), shared.NewID()
	gallery, err := domaingallery.NewGallery(shared.NewID(), owner, shared.NewID())
	require.NoError(t, err)
	require.NoError(t, gallery.ReplaceWorkingDocument(1, "他人作品", "", "", []domaingallery.DocumentItem{{FileID: first}, {FileID: second}}))
	require.NoError(t, gallery.Publish(2, "stable-slug", time.Now()))
	gallery.PullEvents() // 夹具直连聚合产生的事件不计入断言,排空为空基线
	repo := &fakeGalleryRepo{gallery: gallery}
	assets := &fakeAssetStore{assets: map[shared.ID]Asset{
		first:  readyImage(first, owner),
		second: readyImage(second, owner),
	}, deltas: make(map[shared.ID]int)}
	bus := &recordingBus{}
	service := NewService(repo, assets, fakeUnitOfWork{tx: fakeTransaction{repo: repo, assets: assets}}, bus,
		fakePermChecker{granted: granted}, fakeUserDirectory{})
	return service, repo, bus, gallery, owner
}

func TestModeratorCanUnpublishAndDeleteOthersGallery(t *testing.T) {
	granted := map[string]bool{permission.GalleryModerate.String(): true}
	service, repo, bus, gallery, owner := newMaintainFixture(t, granted)
	moderator := shared.NewID()
	version := gallery.Version()

	_, err := service.Unpublish(actorCtx(moderator.String()), VersionInput{
		UserID: moderator.String(), GalleryID: gallery.ID().String(), ExpectedVersion: version,
	})
	require.NoError(t, err)
	assert.True(t, repo.unpublished)

	err = service.Delete(actorCtx(moderator.String()), VersionInput{
		UserID: moderator.String(), GalleryID: gallery.ID().String(), ExpectedVersion: version + 1,
	})
	require.NoError(t, err)
	assert.True(t, repo.deleted)

	// 两个维护动作各自发出领域事件,供审计订阅者区分 owner 与 moderated
	require.Len(t, bus.events, 2)
	unpublishedEvent, ok := bus.events[0].(domaingallery.GalleryUnpublished)
	require.True(t, ok)
	assert.True(t, unpublishedEvent.AuthorID.Equal(owner))
	deletedEvent, ok := bus.events[1].(domaingallery.GalleryDeleted)
	require.True(t, ok)
	assert.Equal(t, "他人作品", deletedEvent.Title)
}

func TestMaintainRejectsActorWithoutOwnershipOrModerate(t *testing.T) {
	service, repo, _, gallery, _ := newMaintainFixture(t, map[string]bool{})
	stranger := shared.NewID()

	_, err := service.Unpublish(actorCtx(stranger.String()), VersionInput{
		UserID: stranger.String(), GalleryID: gallery.ID().String(), ExpectedVersion: gallery.Version(),
	})
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeForbidden))
	assert.False(t, repo.unpublished)
}

func TestMaintainRejectsOwnerWithoutManage(t *testing.T) {
	// 失去 gallery:manage 的作者不能再维护自己的作品
	service, repo, _, gallery, owner := newMaintainFixture(t, map[string]bool{})

	_, err := service.Unpublish(actorCtx(owner.String()), VersionInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: gallery.Version(),
	})
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeForbidden))
	assert.False(t, repo.unpublished)
}

func TestModeratorCannotSaveOrPublishOthersGallery(t *testing.T) {
	granted := map[string]bool{permission.GalleryModerate.String(): true}
	service, _, _, gallery, _ := newMaintainFixture(t, granted)
	moderator := shared.NewID()

	_, err := service.Save(actorCtx(moderator.String()), SaveInput{
		UserID: moderator.String(), GalleryID: gallery.ID().String(), ExpectedVersion: gallery.Version(),
		Title: "越权改稿", Items: []SaveItemInput{},
	})
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeForbidden))

	_, err = service.Publish(actorCtx(moderator.String()), PublishInput{
		UserID: moderator.String(), GalleryID: gallery.ID().String(), ExpectedVersion: gallery.Version(),
	})
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeForbidden))
}

func TestOwnerUnpublishEmitsEventAndSaveEmitsNone(t *testing.T) {
	granted := map[string]bool{permission.GalleryManage.String(): true}
	service, _, bus, gallery, owner := newMaintainFixture(t, granted)

	saved, err := service.Save(actorCtx(owner.String()), SaveInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: gallery.Version(),
		Title: "继续编辑", Items: []SaveItemInput{},
	})
	require.NoError(t, err)
	assert.Empty(t, bus.events, "普通保存不应发出任何领域事件(避免自动保存产生审计噪音)")

	_, err = service.Unpublish(actorCtx(owner.String()), VersionInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: saved.Version,
	})
	require.NoError(t, err)
	require.Len(t, bus.events, 1)
	_, ok := bus.events[0].(domaingallery.GalleryUnpublished)
	assert.True(t, ok)
}

func TestListForEditorFiltersByAuthorUsernameAndStatus(t *testing.T) {
	owner := shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, nil)
	_ = assets

	dtos, total, err := service.ListForEditor(context.Background(), ListQuery{
		Author: "sun", Status: domaingallery.StatusDraft, Page: 1, Limit: 20,
	})
	require.NoError(t, err)
	require.Len(t, dtos, 1)
	assert.Equal(t, int64(1), total)
	assert.Equal(t, "作者", dtos[0].AuthorName)
	require.NotNil(t, repo.lastFilter)
	require.NotNil(t, repo.lastFilter.AuthorID)
	assert.True(t, repo.lastFilter.AuthorID.Equal(gallery.AuthorID()))
	assert.Equal(t, domaingallery.StatusDraft, repo.lastFilter.Status)
}

func TestListForEditorUnknownAuthorReturnsEmpty(t *testing.T) {
	owner := shared.NewID()
	service, _, _, _, _ := newServiceFixture(t, owner, nil)

	dtos, total, err := service.ListForEditor(context.Background(), ListQuery{Author: "nobody", Page: 1, Limit: 20})
	require.NoError(t, err)
	assert.Empty(t, dtos)
	assert.Zero(t, total)
}

func TestListForEditorRejectsUnknownStatus(t *testing.T) {
	owner := shared.NewID()
	service, _, _, _, _ := newServiceFixture(t, owner, nil)

	_, _, err := service.ListForEditor(context.Background(), ListQuery{Status: "unknown", Page: 1, Limit: 20})
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeBadRequest))
}

func TestListForEditorFillsCoverAndPassesVisibility(t *testing.T) {
	owner, first, second := shared.NewID(), shared.NewID(), shared.NewID()
	service, repo, assets, _, _ := newServiceFixture(t, owner, []shared.ID{first, second})
	cover := readyImage(first, owner)
	cover.Thumbnail = "/thumb/first.jpg"
	assets.assets[first] = cover

	dtos, _, err := service.ListForEditor(context.Background(), ListQuery{
		Visibility: domaingallery.VisibilityPrivate, Page: 1, Limit: 20,
	})
	require.NoError(t, err)
	require.Len(t, dtos, 1)
	assert.Equal(t, "/thumb/first.jpg", dtos[0].CoverThumbnail, "封面取工作稿首图的缩略图")
	assert.Equal(t, 2, dtos[0].ItemCount)
	require.NotNil(t, repo.lastFilter)
	assert.Equal(t, domaingallery.VisibilityPrivate, repo.lastFilter.Visibility)

	assets.assets[first] = readyImage(first, owner)
	dtos, _, err = service.ListForEditor(context.Background(), ListQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	assert.Equal(t, "/image", dtos[0].CoverThumbnail, "没有缩略图时退回原图")
}

func TestListForEditorEmptyGalleryHasNoCover(t *testing.T) {
	owner := shared.NewID()
	service, _, assets, _, _ := newServiceFixture(t, owner, nil)

	dtos, _, err := service.ListForEditor(context.Background(), ListQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	require.Len(t, dtos, 1)
	assert.Empty(t, dtos[0].CoverThumbnail)
	assert.Zero(t, assets.findCalls, "空册不查素材")
}

func TestListForEditorRejectsUnknownVisibility(t *testing.T) {
	owner := shared.NewID()
	service, _, _, _, _ := newServiceFixture(t, owner, nil)

	_, _, err := service.ListForEditor(context.Background(), ListQuery{Visibility: "secret", Page: 1, Limit: 20})
	require.Error(t, err)
	assert.True(t, shared.IsDomainError(err, shared.CodeBadRequest))
}

func TestGetForEditorReadableWithoutOwnership(t *testing.T) {
	owner, first := shared.NewID(), shared.NewID()
	service, _, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{first})
	assets.assets[first] = readyImage(first, owner)
	viewer := shared.NewID()

	dto, err := service.GetForEditor(actorCtx(viewer.String()), gallery.ID().String())
	require.NoError(t, err)
	assert.Equal(t, "作者", dto.AuthorName)
	assert.Equal(t, gallery.ID().String(), dto.ID)
}

func TestSaveLocationOnlyCreatesIsolatedWorkingRevisionAndNormalizesNoOp(t *testing.T) {
	owner, first, second := shared.NewID(), shared.NewID(), shared.NewID()
	service, repo, assets, gallery, _ := newServiceFixture(t, owner, []shared.ID{first, second})
	require.NoError(t, gallery.Publish(gallery.Version(), "location-album", time.Now()))
	publicID := gallery.PublishedRevision().ID()
	input := SaveInput{
		UserID: owner.String(), GalleryID: gallery.ID().String(), ExpectedVersion: gallery.Version(),
		Title: "旧标题", Location: "  新疆  ", Items: []SaveItemInput{{FileID: first.String()}, {FileID: second.String()}},
	}
	saved, err := service.Save(context.Background(), input)
	require.NoError(t, err)
	assert.True(t, repo.saved)
	assert.Equal(t, "modified", saved.Status)
	assert.Equal(t, "新疆", saved.Location)
	assert.Equal(t, "", gallery.PublishedRevision().Location())
	assert.True(t, gallery.PublishedRevision().ID().Equal(publicID))
	assert.False(t, gallery.WorkingRevision().ID().Equal(publicID))
	assert.Equal(t, 1, assets.deltas[first])
	assert.Equal(t, 1, assets.deltas[second])
	input.ExpectedVersion = saved.Version
	input.Location = "新疆"
	repo.saved = false
	unchanged, err := service.Save(context.Background(), input)
	require.NoError(t, err)
	assert.Equal(t, saved.Version, unchanged.Version)
	assert.False(t, repo.saved)
}

func TestSearchPublishedSkipsBlankKeywordAndCapsLimit(t *testing.T) {
	repo := &fakeGalleryRepo{}
	service := &Service{repo: repo, assets: &fakeAssetStore{}}
	for _, input := range []struct {
		keyword string
		limit   int
	}{{" ", 5}, {" 湖 ", 0}, {"湖", 500}} {
		items, err := service.SearchPublished(context.Background(), input.keyword, input.limit)
		require.NoError(t, err)
		assert.NotNil(t, items, "空结果也要编码成数组")
	}
	assert.Equal(t, []string{"湖/20", "湖/50"}, repo.searched)
}
