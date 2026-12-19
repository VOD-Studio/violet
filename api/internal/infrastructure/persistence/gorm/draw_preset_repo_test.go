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

	domaindrawpreset "violet-api/internal/domain/drawpreset"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func setupDrawPresetTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	tmpFile := filepath.Join(t.TempDir(), "draw_preset_test.db")
	db, err := gorm.Open(sqlite.Open(tmpFile), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.DrawPreset{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
	return db
}

func TestDrawPresetRepositoryCRUDAndConflict(t *testing.T) {
	db := setupDrawPresetTestDB(t)
	repo := NewDrawPresetRepository(db)
	ctx := context.Background()
	now := time.Date(2026, 12, 19, 10, 0, 0, 0, time.UTC)

	preset, err := domaindrawpreset.NewPreset("k8m2x9", []byte(`{"mode":"single","count":7}`), now, time.Hour)
	require.NoError(t, err)
	require.NoError(t, repo.Create(ctx, preset))

	err = repo.Create(ctx, preset)
	assert.ErrorIs(t, err, domaindrawpreset.ErrCodeConflict)

	found, err := repo.FindByCode(ctx, "k8m2x9")
	require.NoError(t, err)
	assert.Equal(t, "k8m2x9", found.Code)
	assert.JSONEq(t, `{"mode":"single","count":7}`, string(found.Payload))
	assert.True(t, found.ExpiresAt.Equal(now.Add(time.Hour)))

	_, err = repo.FindByCode(ctx, "nope99")
	assert.True(t, shared.IsDomainError(err, shared.CodeNotFound))

	// 验证过期行被精准清理，未过期行保留
	expired, err := domaindrawpreset.NewPreset("old888", []byte(`{"mode":"single"}`), now.Add(-2*time.Hour), time.Hour)
	require.NoError(t, err)
	require.NoError(t, repo.Create(ctx, expired))

	deleted, err := repo.DeleteExpired(ctx, now)
	require.NoError(t, err)
	assert.Equal(t, int64(1), deleted)

	_, err = repo.FindByCode(ctx, "old888")
	assert.True(t, shared.IsDomainError(err, shared.CodeNotFound))
	stillAlive, err := repo.FindByCode(ctx, "k8m2x9")
	require.NoError(t, err)
	assert.Equal(t, "k8m2x9", stillAlive.Code)
}
