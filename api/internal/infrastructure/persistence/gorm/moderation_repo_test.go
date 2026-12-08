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

	domain "violet-api/internal/domain/moderation"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func setupModerationTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "moderation.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ModerationScenePolicy{}, &model.ModerationTerm{}, &model.ModerationBlacklist{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
	return db
}

func TestModerationRepository_CRUDAndUpsert(t *testing.T) {
	ctx := context.Background()
	repo := NewModerationRepository(setupModerationTestDB(t))

	p := domain.DefaultScenePolicies()[domain.SceneComment]
	p.TrustApprovedThreshold = 5
	savedPolicy, err := repo.UpsertScenePolicy(ctx, p)
	require.NoError(t, err)
	assert.Equal(t, 5, savedPolicy.TrustApprovedThreshold)

	policies, err := repo.ListScenePolicies(ctx)
	require.NoError(t, err)
	require.Len(t, policies, 1)

	created, updated, err := repo.UpsertTerms(ctx, []domain.Term{
		{ID: domainshared.NewID(), Kind: domain.TermKindWord, Pattern: "测试广告", Category: domain.CategoryAd, Severity: domain.SeverityReview, Enabled: true, Source: domain.SourceCustom},
	})
	require.NoError(t, err)
	assert.Equal(t, 1, created)
	assert.Equal(t, 0, updated)

	// 大小写重复走更新而非报错
	created, updated, err = repo.UpsertTerms(ctx, []domain.Term{
		{ID: domainshared.NewID(), Kind: domain.TermKindWord, Pattern: "测试广告", Category: domain.CategoryProhibited, Severity: domain.SeverityBlock, Enabled: true, Source: domain.SourceCustom, Note: "升级"},
	})
	require.NoError(t, err)
	assert.Equal(t, 0, created)
	assert.Equal(t, 1, updated)

	terms, err := repo.ListTerms(ctx, domain.TermFilter{Query: "测试"})
	require.NoError(t, err)
	require.Len(t, terms, 1)
	assert.Equal(t, domain.SeverityBlock, terms[0].Severity)
	assert.Equal(t, "升级", terms[0].Note)

	// 黑名单 Upsert 幂等
	bl1, err := repo.UpsertBlacklist(ctx, domain.BlacklistEntry{
		Kind: domain.BlacklistLinkDomain, Value: "bad.example", Reason: "初次拉黑", Enabled: true,
	})
	require.NoError(t, err)
	bl2, err := repo.UpsertBlacklist(ctx, domain.BlacklistEntry{
		Kind: domain.BlacklistLinkDomain, Value: "BAD.example", Reason: "补充原因", Enabled: true,
	})
	require.NoError(t, err)
	assert.Equal(t, bl1.ID, bl2.ID)
	assert.Equal(t, "补充原因", bl2.Reason)
}

func TestModerationRepository_ReusesExistingAbsoluteDomain(t *testing.T) {
	db := setupModerationTestDB(t)
	repo := NewModerationRepository(db)
	legacyID := domainshared.NewID()
	require.NoError(t, db.Create(&model.ModerationBlacklist{
		ID: legacyID.UUID(), Kind: "link_domain", Value: "library.example.", Enabled: true,
	}).Error)

	entry := domain.BlacklistEntry{
		ID: domainshared.NewID(), Kind: domain.BlacklistLinkDomain, Value: "library.example", Enabled: true,
	}
	_, err := repo.SaveBlacklist(t.Context(), entry)
	require.Error(t, err)
	got, err := repo.UpsertBlacklist(t.Context(), entry)
	require.NoError(t, err)
	assert.Equal(t, legacyID, got.ID)
	assert.Equal(t, "library.example", got.Value)
	list, err := repo.ListBlacklist(t.Context(), domain.BlacklistFilter{})
	require.NoError(t, err)
	require.Len(t, list, 1)
	assert.Equal(t, legacyID, list[0].ID)
	assert.Equal(t, "library.example", list[0].Value)
}
