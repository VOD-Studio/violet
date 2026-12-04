package gorm

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"violet-api/internal/domain/post"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// setupPostTestDB 初始化 SQLite 测试库并迁移 post/tag 相关表。
func setupPostTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	tmpFile := filepath.Join(t.TempDir(), "post_test.db")
	db, err := gorm.Open(sqlite.Open(tmpFile), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.Post{}, &model.Tag{}, &model.PostView{}))
	// SQLite 夹具不验证 PostgreSQL 序列；排序分配由真实数据库测试覆盖。
	require.NoError(t, db.Exec("ALTER TABLE posts ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0").Error)
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
	return db
}

func TestPostRepository_SaveSyncsTags(t *testing.T) {
	db := setupPostTestDB(t)

	// 预置两个 tag
	require.NoError(t, db.Create(&model.Tag{Name: "go", Slug: "go"}).Error)
	require.NoError(t, db.Create(&model.Tag{Name: "web", Slug: "web"}).Error)

	repo := NewPostRepository(db)
	pid := domainshared.NewID()
	authorID := domainshared.NewID()

	p, err := post.NewPost(pid, authorID, "Title One", "slug-1")
	require.NoError(t, err)
	p.SetTags([]string{"go", "web"})
	require.NoError(t, repo.Save(context.Background(), p))

	// 读回验证 tag 关联
	loaded, err := repo.FindByID(context.Background(), pid)
	require.NoError(t, err)
	assert.ElementsMatch(t, []string{"go", "web"}, loaded.Tags())

	// 更新：移除 web，新增 db
	require.NoError(t, db.Create(&model.Tag{Name: "db", Slug: "db"}).Error)
	loaded.SetTags([]string{"go", "db"})
	require.NoError(t, repo.Save(context.Background(), loaded))

	loaded2, err := repo.FindByID(context.Background(), pid)
	require.NoError(t, err)
	assert.ElementsMatch(t, []string{"go", "db"}, loaded2.Tags())
}

func TestPostRepository_SaveClearsTags(t *testing.T) {
	db := setupPostTestDB(t)
	require.NoError(t, db.Create(&model.Tag{Name: "go", Slug: "go"}).Error)

	repo := NewPostRepository(db)
	pid := domainshared.NewID()
	authorID := domainshared.NewID()

	p, err := post.NewPost(pid, authorID, "Title", "slug-clear")
	require.NoError(t, err)
	p.SetTags([]string{"go"})
	require.NoError(t, repo.Save(context.Background(), p))

	// 清空 tags
	p.SetTags([]string{})
	require.NoError(t, repo.Save(context.Background(), p))

	loaded, err := repo.FindByID(context.Background(), pid)
	require.NoError(t, err)
	assert.Empty(t, loaded.Tags())
}

func TestPostRepository_IncrementViewAtomic(t *testing.T) {
	db := setupPostTestDB(t)
	repo := NewPostRepository(db)
	pid := domainshared.NewID()
	authorID := domainshared.NewID()

	p, err := post.NewPost(pid, authorID, "View Test", "slug-view")
	require.NoError(t, err)
	require.NoError(t, repo.Save(context.Background(), p))

	// 原子浏览量+1 + 浏览事件（基于 ID，DB 内自增）
	require.NoError(t, repo.IncrementViewAtomic(context.Background(), pid, "1.2.3.4", "ua"))

	loaded, err := repo.FindByID(context.Background(), pid)
	require.NoError(t, err)
	assert.Equal(t, 1, loaded.ViewCount(), "浏览量应 +1")

	// 验证浏览事件也写入
	var viewCount int64
	db.Model(&model.PostView{}).Where("post_id = ?", pid.UUID()).Count(&viewCount)
	assert.Equal(t, int64(1), viewCount, "应记录 1 条浏览事件")
}

func TestPostRepository_SaveRejectsUnknownTag(t *testing.T) {
	db := setupPostTestDB(t)
	require.NoError(t, db.Create(&model.Tag{Name: "go", Slug: "go"}).Error)

	repo := NewPostRepository(db)
	pid := domainshared.NewID()
	authorID := domainshared.NewID()

	// 包含不存在的标签 "ghost"
	p, err := post.NewPost(pid, authorID, "Bad Tags", "slug-bad")
	require.NoError(t, err)
	p.SetTags([]string{"go", "ghost"})

	err = repo.Save(context.Background(), p)
	assert.Error(t, err, "未知标签应报错而非静默丢弃")
	assert.Contains(t, err.Error(), "ghost", "错误信息应包含缺失的标签名")

	// 确认文章未保存（事务回滚）
	_, err = repo.FindByID(context.Background(), pid)
	assert.Error(t, err, "事务回滚后文章不应存在")
}

func TestPostRepository_SavePersistsSignaturePreference(t *testing.T) {
	db := setupPostTestDB(t)
	repo := NewPostRepository(db)
	pid := domainshared.NewID()

	p, err := post.NewPost(pid, domainshared.NewID(), "Signed", "signed-post")
	require.NoError(t, err)
	p.SetShowSignature(true)
	require.NoError(t, repo.Save(context.Background(), p))

	loaded, err := repo.FindByID(context.Background(), pid)
	require.NoError(t, err)
	assert.True(t, loaded.ShowSignature())

	loaded.SetShowSignature(false)
	require.NoError(t, repo.Save(context.Background(), loaded))
	reloaded, err := repo.FindByID(context.Background(), pid)
	require.NoError(t, err)
	assert.False(t, reloaded.ShowSignature())
}
