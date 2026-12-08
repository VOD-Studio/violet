package gorm

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	appmedia "violet-api/internal/application/media"
	apppost "violet-api/internal/application/post"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	infraeventbus "violet-api/internal/infrastructure/eventbus"
	"violet-api/internal/infrastructure/storage"
	"violet-api/internal/middleware"
)

type allowAllPostPerm struct{}

func (allowAllPostPerm) HasPermission(string, bool, ...string) bool { return true }

// TestBotAvatarReferenceLifecycleFixes411 验证 #411 全链路：
// 后台选/换/清/吊销 Bot 头像时实时同步权威素材引用，持有期间阻止删除并提示来源，
// 释放后可安全软删除且全站核对后不会因虚拟用户残留重新锁定。
func TestBotAvatarReferenceLifecycleFixes411(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	ownerID := preseedAuthor(t, db)
	tmpDir := t.TempDir()

	fileRepo := NewFileRepository(db)
	sessionRepo := NewUploadSessionRepository(db)
	refRepo := NewMediaReferenceRepository(db, "/uploads/")
	botRepo := NewBotRepository(db, testTokenBox(t))
	userRepo := NewUserRepository(db)
	bus := infraeventbus.NewInMemory()

	uploadSvc := appmedia.NewUploadService(
		fileRepo, sessionRepo,
		storage.NewLocalStorage(tmpDir, "/uploads"),
		nil, filepath.Join(tmpDir, "tmp"), tmpDir, "/uploads",
	).WithReferences(refRepo)
	refSvc := appmedia.NewReferenceService(fileRepo, refRepo)
	botSvc := appchat.NewBotService(botRepo, userRepo, fileRepo, bus, time.Now).
		WithMediaRefs(refSvc)

	mkAvatar := func(name string) *domainupload.File {
		id := domainshared.NewID()
		phys := filepath.Join(tmpDir, name)
		require.NoError(t, os.WriteFile(phys, []byte("fake-webp"), 0o600))
		f, err := domainupload.NewFile(id, ownerID, domainupload.PurposeAvatar, name, phys, "/uploads/avatar/2026/05/01/"+name, 9, "image/webp", "hash-"+id.String()[:8])
		require.NoError(t, err)
		require.NoError(t, fileRepo.Save(ctx, f))
		return f
	}

	avatar1 := mkAvatar("rua-v1.webp")
	avatar2 := mkAvatar("rua-v2.webp")
	avatar3 := mkAvatar("rua-v3.webp")

	// 建立首次基线核对，模拟系统完成存量回填后的正常运行态
	_, err := refSvc.ReconcileAll(ctx)
	require.NoError(t, err)

	// 1. 创建 Bot 并指定 avatar1 → 写入权威引用，删除素材必须被拒并指出持有 Bot 名称
	created, err := botSvc.CreateBot(ctx, appchat.CreateBotInput{
		Name:     "Rua 助手",
		Username: "bot_rua_411",
		AvatarID: avatar1.ID(),
	})
	require.NoError(t, err)
	botID, err := domainshared.ParseID(created.ID)
	require.NoError(t, err)

	f1, err := fileRepo.FindByID(ctx, avatar1.ID())
	require.NoError(t, err)
	assert.Equal(t, 1, f1.RefCount())

	err = uploadSvc.DeleteFile(ctx, avatar1.ID().String())
	require.Error(t, err)
	assert.Contains(t, err.Error(), "Rua 助手")

	// 2. 更换头像到 avatar2 → avatar1 引用释放可删，avatar2 被保护
	avatar2IDStr := avatar2.ID().String()
	_, err = botSvc.UpdateBot(ctx, appchat.UpdateBotInput{
		ID:       botID,
		AvatarID: &avatar2IDStr,
	})
	require.NoError(t, err)

	f1, err = fileRepo.FindByID(ctx, avatar1.ID())
	require.NoError(t, err)
	assert.Equal(t, 0, f1.RefCount())
	assert.NotNil(t, f1.LastDereferencedAt())

	require.NoError(t, uploadSvc.DeleteFile(ctx, avatar1.ID().String()))
	_, statErr := os.Stat(avatar1.Path())
	assert.NoError(t, statErr, "普通删除只软删数据库状态，保留物理文件待后续治理")

	err = uploadSvc.DeleteFile(ctx, avatar2.ID().String())
	require.Error(t, err)
	assert.Contains(t, err.Error(), "Rua 助手")

	// 3. 清空头像 → avatar2 释放可删
	emptyAvatar := ""
	_, err = botSvc.UpdateBot(ctx, appchat.UpdateBotInput{
		ID:       botID,
		AvatarID: &emptyAvatar,
	})
	require.NoError(t, err)
	require.NoError(t, uploadSvc.DeleteFile(ctx, avatar2.ID().String()))

	// 4. 设回 avatar3 后吊销 Bot → avatar3 释放，且全站核对后保持 0 引用（虚拟用户不残存引用）
	avatar3IDStr := avatar3.ID().String()
	_, err = botSvc.UpdateBot(ctx, appchat.UpdateBotInput{
		ID:       botID,
		AvatarID: &avatar3IDStr,
	})
	require.NoError(t, err)
	require.Error(t, uploadSvc.DeleteFile(ctx, avatar3.ID().String()))

	require.NoError(t, botSvc.DeleteBot(ctx, botID))
	audit, err := refSvc.ReconcileAll(ctx)
	require.NoError(t, err)
	assert.Equal(t, domainupload.AuditStatusCompleted, audit.Status)

	f3, err := fileRepo.FindByID(ctx, avatar3.ID())
	require.NoError(t, err)
	assert.Equal(t, 0, f3.RefCount(), "吊销 Bot 后虚拟用户壳不得阻止头像释放")
	require.NoError(t, uploadSvc.DeleteFile(ctx, avatar3.ID().String()))
}

// TestPostDraftHistoryAndHardDeleteMediaProtection 验证文章草稿、版本历史、回收站保护与彻底删除释放全链路。
func TestPostDraftHistoryAndHardDeleteMediaProtection(t *testing.T) {
	db := setupIntegrationDB(t)
	ownerID := preseedAuthor(t, db)
	ctx := context.Background()
	ctx = context.WithValue(ctx, middleware.UserIDKey, ownerID.String())
	ctx = context.WithValue(ctx, middleware.UserRoleKey, "superadmin")
	ctx = context.WithValue(ctx, middleware.UserIsRootKey, true)

	tmpDir := t.TempDir()
	fileRepo := NewFileRepository(db)
	sessionRepo := NewUploadSessionRepository(db)
	refRepo := NewMediaReferenceRepository(db, "/uploads/")
	postRepo := NewPostRepository(db)
	userRepo := NewUserRepository(db)
	settingsStore := NewSettingsStore(db)
	bus := infraeventbus.NewInMemory()

	uploadSvc := appmedia.NewUploadService(
		fileRepo, sessionRepo,
		storage.NewLocalStorage(tmpDir, "/uploads"),
		nil, filepath.Join(tmpDir, "tmp"), tmpDir, "/uploads",
	).WithReferences(refRepo)
	refSvc := appmedia.NewReferenceService(fileRepo, refRepo)
	postSvc := apppost.NewService(
		postRepo, userRepo, allowAllPostPerm{}, settingsStore, bus, NewPostPublicationUnitOfWork(db),
	).WithMediaRefs(refSvc)

	mkImg := func(name string) *domainupload.File {
		id := domainshared.NewID()
		phys := filepath.Join(tmpDir, name)
		require.NoError(t, os.WriteFile(phys, []byte("fake-webp"), 0o600))
		f, err := domainupload.NewFile(id, ownerID, domainupload.PurposePost, name, phys, "/uploads/post/2026/05/01/"+name, 9, "image/webp", "hash-"+id.String()[:8])
		require.NoError(t, err)
		require.NoError(t, fileRepo.Save(ctx, f))
		return f
	}

	coverV1 := mkImg("cover-v1.webp")
	coverV2 := mkImg("cover-v2.webp")

	_, err := refSvc.ReconcileAll(ctx)
	require.NoError(t, err)

	// 1. 新建草稿并写入 coverV1 → 产生 draft + 初始历史版本 history 双重保护
	created, err := postSvc.Create(ctx, apppost.CreateInput{
		Title:      "封面保护测试文章",
		ContentMD:  "正文内容",
		CoverImage: coverV1.URL(),
		AuthorID:   ownerID.String(),
	})
	require.NoError(t, err)

	detailV1, err := refSvc.GetFileReferences(ctx, coverV1.ID().String())
	require.NoError(t, err)
	assert.False(t, detailV1.CanDelete)
	assert.Len(t, detailV1.References, 2, "文章草稿 + 初始版本快照共 2 处引用")

	// 2. 更新文章替换封面为 coverV2 → coverV1 仍受可恢复历史版本保护，不得被删除
	err = postSvc.Update(ctx, apppost.UpdateInput{
		ID:         created.ID,
		Title:      "封面保护测试文章（新版）",
		Slug:       created.Slug,
		ContentMD:  "更新后的正文内容",
		CoverImage: coverV2.URL(),
	}, ownerID.String())
	require.NoError(t, err)

	err = uploadSvc.DeleteFile(ctx, coverV1.ID().String())
	require.Error(t, err, "历史版本仍持有旧封面，禁止删除")
	assert.Contains(t, err.Error(), "历史版本")

	// 3. 软删除进回收站 → coverV2 仍受回收站 history 保护
	require.NoError(t, postSvc.Delete(ctx, created.ID))
	err = uploadSvc.DeleteFile(ctx, coverV2.ID().String())
	require.Error(t, err, "回收站内文章仍保护其封面")

	// 4. 彻底删除文章 → 清除文章和全部历史版本引用，新旧封面均可安全软删除
	require.NoError(t, postSvc.HardDelete(ctx, created.ID))
	require.NoError(t, uploadSvc.DeleteFile(ctx, coverV1.ID().String()))
	require.NoError(t, uploadSvc.DeleteFile(ctx, coverV2.ID().String()))
}

// TestPostUpdateRollbackCompensatesMediaReferences 验证文章更新在第二字段同步或落库失败时，
// 原文章持有的素材引用会被补偿恢复，避免未变更文章的封面失去保护。
func TestPostUpdateRollbackCompensatesMediaReferences(t *testing.T) {
	db := setupIntegrationDB(t)
	ownerID := preseedAuthor(t, db)
	ctx := context.Background()
	ctx = context.WithValue(ctx, middleware.UserIDKey, ownerID.String())
	ctx = context.WithValue(ctx, middleware.UserRoleKey, "superadmin")
	ctx = context.WithValue(ctx, middleware.UserIsRootKey, true)

	tmpDir := t.TempDir()
	fileRepo := NewFileRepository(db)
	sessionRepo := NewUploadSessionRepository(db)
	refRepo := NewMediaReferenceRepository(db, "/uploads/")
	postRepo := NewPostRepository(db)
	userRepo := NewUserRepository(db)
	settingsStore := NewSettingsStore(db)
	bus := infraeventbus.NewInMemory()

	uploadSvc := appmedia.NewUploadService(
		fileRepo, sessionRepo,
		storage.NewLocalStorage(tmpDir, "/uploads"),
		nil, filepath.Join(tmpDir, "tmp"), tmpDir, "/uploads",
	).WithReferences(refRepo)
	refSvc := appmedia.NewReferenceService(fileRepo, refRepo)
	postSvc := apppost.NewService(
		postRepo, userRepo, allowAllPostPerm{}, settingsStore, bus, NewPostPublicationUnitOfWork(db),
	).WithMediaRefs(refSvc)

	mkImg := func(name string) *domainupload.File {
		id := domainshared.NewID()
		phys := filepath.Join(tmpDir, name)
		require.NoError(t, os.WriteFile(phys, []byte("fake-webp"), 0o600))
		f, err := domainupload.NewFile(id, ownerID, domainupload.PurposePost, name, phys, "/uploads/post/2026/05/01/"+name, 9, "image/webp", "hash-"+id.String()[:8])
		require.NoError(t, err)
		require.NoError(t, fileRepo.Save(ctx, f))
		return f
	}

	coverA := mkImg("rollback-cover-a.webp")
	coverB := mkImg("rollback-cover-b.webp")
	deletingBodyImg := mkImg("rollback-deleting-body.webp")

	_, err := refSvc.ReconcileAll(ctx)
	require.NoError(t, err)

	created, err := postSvc.Create(ctx, apppost.CreateInput{
		Title:      "回滚补偿测试",
		ContentMD:  "原始正文",
		CoverImage: coverA.URL(),
		AuthorID:   ownerID.String(),
	})
	require.NoError(t, err)

	// 先占住 deletingBodyImg 为 deleting，使 Update 在同步第 2 个字段 content 时必然失败
	require.NoError(t, refRepo.ClaimForDelete(ctx, deletingBodyImg.ID()))

	err = postSvc.Update(ctx, apppost.UpdateInput{
		ID:         created.ID,
		Title:      "回滚补偿测试（失败版）",
		Slug:       created.Slug,
		ContentMD:  "![损坏](" + deletingBodyImg.URL() + ")",
		CoverImage: coverB.URL(),
	}, ownerID.String())
	require.Error(t, err)

	// 补偿后：coverA 仍受文章封面引用保护，coverB 未被错误持有
	refsA, err := refRepo.ListByFileID(ctx, coverA.ID())
	require.NoError(t, err)
	hasPostCoverA := false
	for _, r := range refsA {
		if r.OwnerType == domainupload.RefOwnerPost && r.Field == "cover_image" {
			hasPostCoverA = true
		}
	}
	assert.True(t, hasPostCoverA, "更新失败回滚后原文章封面引用必须被补偿恢复")
	require.Error(t, uploadSvc.DeleteFile(ctx, coverA.ID().String()))

	refsB, err := refRepo.ListByFileID(ctx, coverB.ID())
	require.NoError(t, err)
	assert.Empty(t, refsB, "失败的更新不得残留对新封面 B 的引用")
}
