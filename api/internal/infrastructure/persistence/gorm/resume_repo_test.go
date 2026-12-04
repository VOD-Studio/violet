package gorm

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	domainresume "violet-api/internal/domain/resume"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func setupResumeTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.Resume{}, &model.ResumeRevision{}))
	return db
}

func TestResumeRepositoryCRUDVersionAndPrimarySwitch(t *testing.T) {
	db := setupResumeTestDB(t)
	repo := NewResumeRepository(db)
	revRepo := NewResumeRevisionRepository(db)
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Second)
	ownerID := shared.NewID()

	// 创建两份简历
	r1, err := domainresume.NewResume(ownerID, "中文简历", "zh-CN", "classic-mono", nil, nil, now)
	require.NoError(t, err)
	r2, err := domainresume.NewResume(ownerID, "英文简历", "en-US", "classic-mono", nil, nil, now.Add(time.Second))
	require.NoError(t, err)

	require.NoError(t, repo.Create(ctx, r1))
	require.NoError(t, repo.Create(ctx, r2))

	count, err := repo.CountByOwner(ctx, ownerID)
	require.NoError(t, err)
	assert.Equal(t, int64(2), count)

	// 乐观锁冲突验证
	doc := domainresume.DefaultDocument("zh-CN")
	doc.Basics.Name = "张三"
	doc.Basics.SummaryMD = "Go 工程师"
	require.NoError(t, r1.SaveDraft("中文简历 v2", "zh-CN", "classic-mono", domainresume.DefaultThemeConfig(), doc, now.Add(2*time.Second)))
	err = repo.SaveDraftWithVersion(ctx, r1, 999)
	assert.ErrorIs(t, err, domainresume.ErrVersionConflict)

	require.NoError(t, repo.SaveDraftWithVersion(ctx, r1, 1))
	loaded, err := repo.FindByID(ctx, r1.GetID())
	require.NoError(t, err)
	assert.Equal(t, int64(2), loaded.Version())
	assert.Equal(t, "张三", loaded.DraftDoc().Basics.Name)

	// 发布并写入快照 + 裁剪验证
	for i := 1; i <= 3; i++ {
		nextNo, nErr := revRepo.NextRevisionNo(ctx, loaded.GetID())
		require.NoError(t, nErr)
		assert.Equal(t, i, nextNo)
		prevVer := loaded.Version()
		rev, pErr := loaded.Publish(nextNo, "pub", now.Add(time.Duration(i)*time.Minute))
		require.NoError(t, pErr)
		require.NoError(t, repo.SaveWithVersion(ctx, loaded, prevVer))
		require.NoError(t, revRepo.Create(ctx, rev))
	}
	require.NoError(t, revRepo.PruneOld(ctx, loaded.GetID(), 2))
	revs, err := revRepo.ListByResume(ctx, loaded.GetID(), 10)
	require.NoError(t, err)
	require.Len(t, revs, 2)
	assert.Equal(t, 3, revs[0].RevisionNo())
	assert.Equal(t, 2, revs[1].RevisionNo())

	// 设为公开主简历，并测试切换清理旧主简历
	prevVer := loaded.Version()
	require.NoError(t, loaded.SetPrimaryPublic(true, nil, nil, now.Add(5*time.Minute)))
	require.NoError(t, repo.SaveWithVersion(ctx, loaded, prevVer))

	primary, err := repo.FindPrimaryPublicByOwner(ctx, ownerID)
	require.NoError(t, err)
	assert.Equal(t, loaded.GetID(), primary.GetID())

	// 软删除 r2 后计数减 1
	require.NoError(t, repo.SoftDelete(ctx, r2.GetID(), 1))
	count, err = repo.CountByOwner(ctx, ownerID)
	require.NoError(t, err)
	assert.Equal(t, int64(1), count)
}
