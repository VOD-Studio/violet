package gorm

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	domainapitoken "violet-api/internal/domain/api_token"
	"violet-api/internal/infrastructure/crypto"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func setupTokenTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	tmpFile := filepath.Join(t.TempDir(), "test.db")
	db, err := gorm.Open(sqlite.Open(tmpFile), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.APIToken{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
	return db
}

func TestAPITokenRepository_SaveAndFindByHash(t *testing.T) {
	db := setupTokenTestDB(t)
	repo := NewAPITokenRepository(db, nil)
	ctx := context.Background()
	now := time.Date(2026, 7, 27, 12, 0, 0, 0, time.UTC)

	p, plaintext, err := domainapitoken.NewPAT("u-1", "测试令牌",
		[]string{domainapitoken.ScopePostsRead, domainapitoken.ScopePostsWrite}, now.Add(90*24*time.Hour), now)
	require.NoError(t, err)
	require.NoError(t, repo.Save(ctx, p))

	// 按哈希查回（FindByHash 接收哈希，不是明文）
	got, err := repo.FindByHash(ctx, domainapitoken.HashToken(plaintext))
	require.NoError(t, err)
	assert.Equal(t, p.ID(), got.ID())
	assert.Equal(t, "u-1", got.UserID())
	assert.Equal(t, "测试令牌", got.Name())
	assert.Equal(t, []string{domainapitoken.ScopePostsRead, domainapitoken.ScopePostsWrite}, got.Scopes())
	assert.False(t, got.ExpiresAt().IsZero(), "90 天 TTL → expires_at 非零")
}

func TestAPITokenRepository_FindByHash_NotFound(t *testing.T) {
	db := setupTokenTestDB(t)
	repo := NewAPITokenRepository(db, nil)
	_, err := repo.FindByHash(context.Background(), "nonexistent-hash")
	assert.ErrorIs(t, err, domainapitoken.ErrNotFound)
}

func TestAPITokenRepository_NeverExpires_Roundtrip(t *testing.T) {
	db := setupTokenTestDB(t)
	repo := NewAPITokenRepository(db, nil)
	now := time.Now()

	p, pt, _ := domainapitoken.NewPAT("u-1", "永久", []string{domainapitoken.ScopePostsRead}, time.Time{}, now)
	require.NoError(t, repo.Save(context.Background(), p))

	got, _ := repo.FindByHash(context.Background(), domainapitoken.HashToken(pt))
	assert.True(t, got.ExpiresAt().IsZero(), "永不过期：DB NULL → 零值 time")
}

func TestAPITokenRepository_FindByUser(t *testing.T) {
	db := setupTokenTestDB(t)
	repo := NewAPITokenRepository(db, nil)
	ctx := context.Background()
	now := time.Now()

	p1, _, _ := domainapitoken.NewPAT("u-1", "令牌1", []string{domainapitoken.ScopePostsRead}, time.Time{}, now)
	p2, _, _ := domainapitoken.NewPAT("u-1", "令牌2", []string{domainapitoken.ScopePostsWrite}, time.Time{}, now)
	p3, _, _ := domainapitoken.NewPAT("u-2", "他人令牌", []string{domainapitoken.ScopePostsRead}, time.Time{}, now)
	require.NoError(t, repo.Save(ctx, p1))
	require.NoError(t, repo.Save(ctx, p2))
	require.NoError(t, repo.Save(ctx, p3))

	got, err := repo.FindByUser(ctx, "u-1")
	require.NoError(t, err)
	assert.Len(t, got, 2, "只返回 u-1 的令牌")
}

func TestAPITokenRepository_Delete(t *testing.T) {
	db := setupTokenTestDB(t)
	repo := NewAPITokenRepository(db, nil)
	ctx := context.Background()
	now := time.Now()

	p, pt, _ := domainapitoken.NewPAT("u-1", "待删", []string{domainapitoken.ScopePostsRead}, time.Time{}, now)
	require.NoError(t, repo.Save(ctx, p))

	// 按 id+userID 删除
	require.NoError(t, repo.Delete(ctx, p.ID(), "u-1"))
	_, err := repo.FindByHash(ctx, domainapitoken.HashToken(pt))
	assert.ErrorIs(t, err, domainapitoken.ErrNotFound, "删除后查不到")
}

func TestAPITokenRepository_Delete_PreventsCrossUser(t *testing.T) {
	db := setupTokenTestDB(t)
	repo := NewAPITokenRepository(db, nil)
	ctx := context.Background()
	now := time.Now()

	p, pt, _ := domainapitoken.NewPAT("u-1", "victim", []string{domainapitoken.ScopePostsRead}, time.Time{}, now)
	require.NoError(t, repo.Save(ctx, p))

	// u-2 试图删 u-1 的 token：不报错但不生效（DELETE 0 行）
	require.NoError(t, repo.Delete(ctx, p.ID(), "u-2"))
	got, err := repo.FindByHash(ctx, domainapitoken.HashToken(pt))
	require.NoError(t, err)
	assert.Equal(t, p.ID(), got.ID(), "跨用户删除不应生效")
}

func TestAPITokenRepository_TouchLastUsed(t *testing.T) {
	db := setupTokenTestDB(t)
	repo := NewAPITokenRepository(db, nil)
	ctx := context.Background()
	now := time.Now()

	p, pt, _ := domainapitoken.NewPAT("u-1", "x", []string{domainapitoken.ScopePostsRead}, time.Time{}, now)
	require.NoError(t, repo.Save(ctx, p))
	assert.True(t, repo.FindByHashMust(t, domainapitoken.HashToken(pt)).LastUsedAt().IsZero(), "初始 last_used_at 为零值")

	used := now.Add(time.Hour)
	require.NoError(t, repo.TouchLastUsed(ctx, p.ID(), used))

	got := repo.FindByHashMust(t, domainapitoken.HashToken(pt))
	assert.True(t, got.LastUsedAt().Equal(used), "last_used_at 应更新为 used")
}

// FindByHashMust 测试辅助：FindByHash 失败即 fatal。
func (r *APITokenRepository) FindByHashMust(t *testing.T, hash string) *domainapitoken.PAT {
	t.Helper()
	p, err := r.FindByHash(context.Background(), hash)
	require.NoError(t, err)
	return p
}

func TestAPITokenRepository_UpdatePreservesIdentityAndConcurrentUsage(t *testing.T) {
	db := setupTokenTestDB(t)
	repo := NewAPITokenRepository(db, nil)
	ctx := context.Background()
	created := time.Date(2026, 1, 1, 0, 0, 0, 123456789, time.UTC)
	expiry := created.Add(time.Hour)
	p := domainapitoken.Reconstruct("id", "owner", "旧名", "original-hash", []string{domainapitoken.ScopePostsRead}, expiry, time.Time{}, created, true)
	require.NoError(t, repo.Save(ctx, p))
	loaded, err := repo.FindByID(ctx, p.ID(), p.UserID())
	require.NoError(t, err)
	used := created.Add(2 * time.Hour)
	require.NoError(t, repo.TouchLastUsed(ctx, p.ID(), used))
	name, interactive := "新名", false
	scopes := []string{domainapitoken.ScopeNotesWrite}
	_, err = loaded.Update(domainapitoken.UpdateInput{Name: &name, Scopes: &scopes, Interactive: &interactive}, created)
	require.NoError(t, err)
	require.NoError(t, repo.Update(ctx, loaded))
	got, err := repo.FindByHash(ctx, "original-hash")
	require.NoError(t, err)
	assert.Equal(t, p.ID(), got.ID())
	assert.Equal(t, p.UserID(), got.UserID())
	assert.Equal(t, p.TokenHash(), got.TokenHash())
	assert.Equal(t, created, got.CreatedAt())
	assert.Equal(t, expiry, got.ExpiresAt())
	assert.Equal(t, used, got.LastUsedAt(), "编辑不能覆盖读取后异步刷新的使用时间")
	assert.Equal(t, name, got.Name())
	assert.Equal(t, scopes, got.Scopes())
	assert.False(t, got.Interactive())

	never := time.Time{}
	_, err = got.Update(domainapitoken.UpdateInput{ExpiresAt: &never}, created)
	require.NoError(t, err)
	require.NoError(t, repo.Update(ctx, got))
	updated, err := repo.FindByHash(ctx, "original-hash")
	require.NoError(t, err)
	assert.True(t, updated.ExpiresAt().IsZero(), "永久令牌必须真正写入 NULL")
	var po model.APIToken
	require.NoError(t, db.First(&po, "id = ?", p.ID()).Error)
	assert.Nil(t, po.ExpiresAt)
	assert.Equal(t, used, *po.LastUsedAt)
	var count int64
	require.NoError(t, db.Model(&model.APIToken{}).Count(&count).Error)
	assert.EqualValues(t, 1, count, "编辑不能重建或新增令牌")
}

func TestAPITokenRepository_UpdateRejectsMissingAndForeignOwner(t *testing.T) {
	db := setupTokenTestDB(t)
	repo := NewAPITokenRepository(db, nil)
	ctx := context.Background()
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	original := domainapitoken.Reconstruct("id", "owner", "原名", "hash", []string{domainapitoken.ScopePostsRead}, time.Time{}, time.Time{}, now, true)
	require.NoError(t, repo.Save(ctx, original))
	for _, pair := range []struct{ id, owner string }{{"id", "other"}, {"missing", "owner"}} {
		_, err := repo.FindByID(ctx, pair.id, pair.owner)
		assert.ErrorIs(t, err, domainapitoken.ErrNotFound)
		forged := domainapitoken.Reconstruct(pair.id, pair.owner, "不应写入", "new-hash", []string{domainapitoken.ScopeNotesWrite}, time.Time{}, time.Time{}, now.Add(time.Hour), false)
		assert.ErrorIs(t, repo.Update(ctx, forged), domainapitoken.ErrNotFound)
	}
	got, err := repo.FindByHash(ctx, original.TokenHash())
	require.NoError(t, err)
	assert.Equal(t, original.Name(), got.Name())
	assert.Equal(t, original.UserID(), got.UserID())
	assert.Equal(t, original.CreatedAt(), got.CreatedAt())
	var count int64
	require.NoError(t, db.Model(&model.APIToken{}).Count(&count).Error)
	assert.EqualValues(t, 1, count)
}

func TestAPITokenRepository_TokenCiphertextRoundTripAndDegradation(t *testing.T) {
	db := setupTokenTestDB(t)
	box, err := crypto.NewTokenBoxFromSecret("unit-test-api-token-key-0123456789")
	require.NoError(t, err)
	otherBox, err := crypto.NewTokenBoxFromSecret("different-api-token-key-9876543210")
	require.NoError(t, err)

	repo := NewAPITokenRepository(db, box)
	ctx := context.Background()
	now := time.Date(2026, 12, 6, 10, 0, 0, 0, time.UTC)

	p, raw, err := domainapitoken.NewPAT("u-1", "可回看令牌", []string{domainapitoken.ScopeResumesRead}, time.Time{}, now)
	require.NoError(t, err)
	require.NoError(t, repo.Save(ctx, p))
	assert.Equal(t, raw, p.Token(), "已配密钥时保存后实体保留明文")

	// 库里存的是密文而非明文
	var po model.APIToken
	require.NoError(t, db.First(&po, "id = ?", p.ID()).Error)
	require.NotNil(t, po.TokenEncrypted)
	assert.NotEqual(t, raw, *po.TokenEncrypted)

	// FindByID / FindByUser / FindPageByUser 解密回填明文；FindByHash 鉴权路径不解密
	byID, err := repo.FindByID(ctx, p.ID(), "u-1")
	require.NoError(t, err)
	assert.Equal(t, raw, byID.Token())
	byUser, err := repo.FindByUser(ctx, "u-1")
	require.NoError(t, err)
	require.Len(t, byUser, 1)
	assert.Equal(t, raw, byUser[0].Token())
	byHash, err := repo.FindByHash(ctx, domainapitoken.HashToken(raw))
	require.NoError(t, err)
	assert.Empty(t, byHash.Token(), "FindByHash 鉴权热路径应跳过密文解密")

	// Update 不覆盖 token_encrypted
	renamed := "改名后仍可看"
	_, err = byID.Update(domainapitoken.UpdateInput{Name: &renamed}, now)
	require.NoError(t, err)
	require.NoError(t, repo.Update(ctx, byID))
	afterUpdate, err := repo.FindByID(ctx, p.ID(), "u-1")
	require.NoError(t, err)
	assert.Equal(t, raw, afterUpdate.Token())
	assert.Equal(t, renamed, afterUpdate.Name())

	// 换密钥：列表/详情不报错也不隐藏行，仅归为空串；哈希鉴权仍可用
	otherRepo := NewAPITokenRepository(db, otherBox)
	unreadable, err := otherRepo.FindByID(ctx, p.ID(), "u-1")
	require.NoError(t, err)
	assert.Empty(t, unreadable.Token())
	stillAuthed, err := otherRepo.FindByHash(ctx, domainapitoken.HashToken(raw))
	require.NoError(t, err)
	assert.Equal(t, p.ID(), stillAuthed.ID())

	// 未配密钥：读取返回空明文；新建时落 NULL 且清除实体内存明文
	plainRepo := NewAPITokenRepository(db, nil)
	noKeyRead, err := plainRepo.FindByID(ctx, p.ID(), "u-1")
	require.NoError(t, err)
	assert.Empty(t, noKeyRead.Token())

	p2, _, err := domainapitoken.NewPAT("u-1", "无密钥令牌", []string{domainapitoken.ScopePostsRead}, time.Time{}, now)
	require.NoError(t, err)
	require.NoError(t, plainRepo.Save(ctx, p2))
	assert.Empty(t, p2.Token(), "未配密钥时 Save 必须清除内存明文，避免误报 token_viewable=true")
	var po2 model.APIToken
	require.NoError(t, db.First(&po2, "id = ?", p2.ID()).Error)
	assert.Nil(t, po2.TokenEncrypted)

	// 密文解出的明文与 token_hash 不匹配时拒绝返回
	mismatchedSealed, err := box.Seal("violet_pat_wrong-token")
	require.NoError(t, err)
	require.NoError(t, db.Model(&model.APIToken{}).Where("id = ?", p.ID()).Update("token_encrypted", mismatchedSealed).Error)
	mismatchRead, err := repo.FindByID(ctx, p.ID(), "u-1")
	require.NoError(t, err)
	assert.Empty(t, mismatchRead.Token())
}
