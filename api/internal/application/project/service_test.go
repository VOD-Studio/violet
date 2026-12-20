package project

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	domain "violet-api/internal/domain/project"
	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
)

// mockProjectRepo 手写 ProjectRepository 桩（application/mocks 包未提供该接口）。
type mockProjectRepo struct{ mock.Mock }

func (m *mockProjectRepo) FindByID(ctx context.Context, id shared.ID) (*domain.Project, error) {
	args := m.Called(ctx, id)
	if v := args.Get(0); v != nil {
		return v.(*domain.Project), args.Error(1)
	}
	return nil, args.Error(1)
}

func (m *mockProjectRepo) FindBySlug(ctx context.Context, slug string) (*domain.Project, error) {
	args := m.Called(ctx, slug)
	if v := args.Get(0); v != nil {
		return v.(*domain.Project), args.Error(1)
	}
	return nil, args.Error(1)
}

func (m *mockProjectRepo) FindAll(ctx context.Context) ([]*domain.Project, error) {
	args := m.Called(ctx)
	if v := args.Get(0); v != nil {
		return v.([]*domain.Project), args.Error(1)
	}
	return nil, args.Error(1)
}

func (m *mockProjectRepo) FindPage(ctx context.Context, _ domain.ListFilter, q shared.PageQuery) (shared.PageResult[*domain.Project], error) {
	return shared.PageResult[*domain.Project]{}, nil
}

func (m *mockProjectRepo) Save(ctx context.Context, p *domain.Project) error {
	return m.Called(ctx, p).Error(0)
}

func (m *mockProjectRepo) Delete(ctx context.Context, id shared.ID) error {
	return m.Called(ctx, id).Error(0)
}

func newSvc() (*Service, *mockProjectRepo) {
	repo := new(mockProjectRepo)
	return NewService(repo), repo
}

const testUUID = "550e8400-e29b-41d4-a716-446655440000"

// List 把领域 Project 映射成 DTO。
func TestService_List(t *testing.T) {
	svc, repo := newSvc()
	id := shared.MustParseID(testUUID)
	now := time.Now()
	p := domain.ReconstructProject(id, "My Project", "my-project", "desc", "https://x.com", "https://gh.com", "https://img.com", "", domain.StatusStable, []string{"Go", "React"}, 2, now, now)
	repo.On("FindAll", mock.Anything).Return([]*domain.Project{p}, nil).Once()

	dtos, err := svc.List(context.Background())
	assert.NoError(t, err)
	assert.Len(t, dtos, 1)
	assert.Equal(t, id.String(), dtos[0].ID)
	assert.Equal(t, "My Project", dtos[0].Title)
	assert.Equal(t, "https://x.com", dtos[0].URL)
	assert.Equal(t, []string{"Go", "React"}, dtos[0].TechStack)
	assert.Equal(t, 2, dtos[0].SortOrder)
	repo.AssertExpectations(t)
}

func TestService_List_Empty(t *testing.T) {
	svc, repo := newSvc()
	repo.On("FindAll", mock.Anything).Return([]*domain.Project{}, nil).Once()

	dtos, err := svc.List(context.Background())
	assert.NoError(t, err)
	assert.Empty(t, dtos)
	repo.AssertExpectations(t)
}

func TestService_Get(t *testing.T) {
	svc, repo := newSvc()
	id := shared.MustParseID(testUUID)
	now := time.Now()
	p := domain.ReconstructProject(id, "My Project", "my-project", "desc", "https://x.com", "", "", "", domain.StatusActive, []string{"Go"}, 1, now, now)
	repo.On("FindByID", mock.Anything, id).Return(p, nil).Once()

	got, err := svc.Get(context.Background(), id.String())
	assert.NoError(t, err)
	assert.Equal(t, id.String(), got.ID)
	assert.Equal(t, "My Project", got.Title)
	assert.Equal(t, []string{"Go"}, got.TechStack)
	repo.AssertExpectations(t)
}

// 非法 ID 字符串在解析阶段即报错，不触达仓储。
func TestService_Get_InvalidID(t *testing.T) {
	svc, _ := newSvc()
	_, err := svc.Get(context.Background(), "not-a-uuid")
	assert.Error(t, err)
}

func TestService_Create(t *testing.T) {
	svc, repo := newSvc()
	repo.On("FindBySlug", mock.Anything, "new-project").Return(nil, domain.ErrNotFound).Once()
	repo.On("Save", mock.Anything, mock.AnythingOfType("*project.Project")).Return(nil).Once()

	err := svc.Create(context.Background(), CreateInput{
		Title: "New Project", Description: "d", URL: "https://x.com",
		TechStack: []string{"Go"}, SortOrder: 3,
	})
	assert.NoError(t, err)
	repo.AssertExpectations(t)
}

// 空标题违反领域不变量，Create 应直接报错且不落库。
func TestService_Create_EmptyTitle(t *testing.T) {
	svc, repo := newSvc()
	err := svc.Create(context.Background(), CreateInput{Title: ""})
	assert.Error(t, err)
	repo.AssertNotCalled(t, "Save")
}

func TestService_Update(t *testing.T) {
	svc, repo := newSvc()
	id := shared.MustParseID(testUUID)
	p := domain.ReconstructProject(id, "Old", "old", "", "", "", "", "/guide", domain.StatusArchived, nil, 0, time.Now(), time.Now())
	repo.On("FindByID", mock.Anything, id).Return(p, nil).Once()
	repo.On("Save", mock.Anything, mock.AnythingOfType("*project.Project")).Return(nil).Once()

	err := svc.Update(context.Background(), id.String(), UpdateInput{Title: "New", TechStack: []string{"Rust"}})
	assert.NoError(t, err)
	assert.Equal(t, "New", p.Title())
	assert.Equal(t, domain.StatusArchived, p.Status())
	assert.Equal(t, "/guide", p.DocsURL())
	assert.Equal(t, []string{"Rust"}, p.TechStack())
	repo.AssertExpectations(t)
}

func TestService_Delete(t *testing.T) {
	svc, repo := newSvc()
	id := shared.MustParseID(testUUID)
	repo.On("Delete", mock.Anything, id).Return(nil).Once()

	err := svc.Delete(context.Background(), id.String())
	assert.NoError(t, err)
	repo.AssertExpectations(t)
}

func TestService_Delete_InvalidID(t *testing.T) {
	svc, _ := newSvc()
	err := svc.Delete(context.Background(), "bad")
	assert.Error(t, err)
}

type stubMediaRefSyncer struct {
	syncFn  func(ctx context.Context, src domainupload.ReferenceSource, target domainupload.ReferenceTarget, derefReason string) error
	clearFn func(ctx context.Context, ownerType, ownerID, derefReason string) error
}

func (s *stubMediaRefSyncer) SyncOwnerField(ctx context.Context, src domainupload.ReferenceSource, target domainupload.ReferenceTarget, derefReason string) error {
	if s.syncFn != nil {
		return s.syncFn(ctx, src, target, derefReason)
	}
	return nil
}

func (s *stubMediaRefSyncer) ClearOwner(ctx context.Context, ownerType, ownerID, derefReason string) error {
	if s.clearFn != nil {
		return s.clearFn(ctx, ownerType, ownerID, derefReason)
	}
	return nil
}

type stubProjectTx struct {
	repo  domain.ProjectRepository
	txKey any
}

func (t *stubProjectTx) Projects() domain.ProjectRepository { return t.repo }
func (t *stubProjectTx) TxContext(ctx context.Context) context.Context {
	return context.WithValue(ctx, t.txKey, true)
}

type stubProjectUOW struct {
	repo       domain.ProjectRepository
	txKey      any
	rolledBack bool
}

func (u *stubProjectUOW) Do(ctx context.Context, fn func(Transaction) error) error {
	err := fn(&stubProjectTx{repo: u.repo, txKey: u.txKey})
	if err != nil {
		u.rolledBack = true
	}
	return err
}

func TestService_Update_WithUnitOfWorkSharesTxContextAndRollsBack(t *testing.T) {
	type txCtxKey struct{}
	txRepo := new(mockProjectRepo)
	uow := &stubProjectUOW{repo: txRepo, txKey: txCtxKey{}}
	syncer := &stubMediaRefSyncer{
		syncFn: func(ctx context.Context, src domainupload.ReferenceSource, _ domainupload.ReferenceTarget, _ string) error {
			assert.Equal(t, true, ctx.Value(txCtxKey{}), "引用同步必须复用同一事务上下文")
			if src.Field == "image_url" {
				return domainupload.ErrFileAlreadyDeleted
			}
			return nil
		},
	}

	outerRepo := new(mockProjectRepo)
	svc := NewService(outerRepo).WithUnitOfWork(uow).WithMediaRefs(syncer)

	id := shared.MustParseID(testUUID)
	existing := domain.ReconstructProject(id, "Old", "old", "old desc", "", "", "/uploads/old.webp", "", domain.StatusActive, []string{"Go"}, 1, time.Now(), time.Now())
	txRepo.On("FindByID", mock.Anything, id).Return(existing, nil).Once()
	txRepo.On("Save", mock.Anything, mock.AnythingOfType("*project.Project")).Return(nil).Once()

	err := svc.Update(context.Background(), id.String(), UpdateInput{
		Title:       "New",
		Description: "new desc",
		ImageURL:    "/uploads/deleted.webp",
		TechStack:   []string{"Rust"},
	})
	require.ErrorIs(t, err, domainupload.ErrFileAlreadyDeleted)
	assert.True(t, uow.rolledBack, "引用同步失败必须触发事务回滚")
	outerRepo.AssertNotCalled(t, "Save")
	txRepo.AssertExpectations(t)
}

func TestService_Update_CompensatesWhenRefSyncFailsWithoutUnitOfWork(t *testing.T) {
	svc, repo := newSvc()
	id := shared.MustParseID(testUUID)
	existing := domain.ReconstructProject(id, "Old", "old", "old desc", "https://old.example", "", "/uploads/old.webp", "/docs", domain.StatusStable, []string{"Go"}, 2, time.Now(), time.Now())

	var savedImages []string
	repo.On("FindByID", mock.Anything, id).Return(existing, nil).Once()
	repo.On("Save", mock.Anything, mock.AnythingOfType("*project.Project")).Run(func(args mock.Arguments) {
		savedImages = append(savedImages, args.Get(1).(*domain.Project).ImageURL())
	}).Return(nil).Twice()

	var synced []string
	svc.WithMediaRefs(&stubMediaRefSyncer{
		syncFn: func(_ context.Context, src domainupload.ReferenceSource, target domainupload.ReferenceTarget, reason string) error {
			synced = append(synced, src.Field+":"+reason)
			if src.Field == "description" && reason == "项目封面或简介更新" {
				return domainupload.ErrFileDeleting
			}
			if reason == "项目更新引用同步失败回滚" && src.Field == "image_url" {
				assert.Equal(t, []string{"/uploads/old.webp"}, target.URLs)
			}
			return nil
		},
	})

	err := svc.Update(context.Background(), id.String(), UpdateInput{
		Title:       "New",
		Description: "![bad](/uploads/deleting.webp)",
		ImageURL:    "/uploads/new.webp",
		TechStack:   []string{"Rust"},
		SortOrder:   9,
	})
	require.ErrorIs(t, err, domainupload.ErrFileDeleting)
	assert.Equal(t, []string{"/uploads/new.webp", "/uploads/old.webp"}, savedImages, "无 UoW 时引用同步失败必须回滚项目记录")
	assert.Equal(t, []string{
		"image_url:项目封面或简介更新",
		"description:项目封面或简介更新",
		"image_url:项目更新引用同步失败回滚",
		"description:项目更新引用同步失败回滚",
	}, synced)
	repo.AssertExpectations(t)
}
