package job

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/datatypes"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func TestCleanupJobCleanExpiredDrawPresets(t *testing.T) {
	tmpDB := filepath.Join(t.TempDir(), "cleanup_draw_presets.db")
	db, err := gorm.Open(sqlite.Open(tmpDB), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.DrawPreset{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})

	now := time.Now().UTC()
	require.NoError(t, db.Create(&model.DrawPreset{
		Code:      "exp111",
		Payload:   datatypes.JSON(`{"mode":"single"}`),
		CreatedAt: now.Add(-48 * time.Hour),
		ExpiresAt: now.Add(-1 * time.Hour),
	}).Error)
	require.NoError(t, db.Create(&model.DrawPreset{
		Code:      "act222",
		Payload:   datatypes.JSON(`{"mode":"single"}`),
		CreatedAt: now,
		ExpiresAt: now.Add(24 * time.Hour),
	}).Error)

	job := NewCleanupJob(db, t.TempDir())
	deleted, err := job.CleanExpiredDrawPresets(context.Background())
	require.NoError(t, err)
	assert.Equal(t, int64(1), deleted)

	var remaining []model.DrawPreset
	require.NoError(t, db.Find(&remaining).Error)
	require.Len(t, remaining, 1)
	assert.Equal(t, "act222", remaining[0].Code)
}
