package moderation_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	appmod "blog-api/internal/application/moderation"
	domain "blog-api/internal/domain/moderation"
	gormrepo "blog-api/internal/infrastructure/persistence/gorm"
	"blog-api/internal/infrastructure/persistence/gorm/model"
)

func newTestService(t *testing.T) *appmod.Service {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "mod_svc.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ModerationScenePolicy{}, &model.ModerationTerm{}, &model.ModerationBlacklist{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
	return appmod.NewService(context.Background(), gormrepo.NewModerationRepository(db), nil)
}

func TestService_HotReloadImportExportAndResetBuiltin(t *testing.T) {
	ctx := context.Background()
	svc := newTestService(t)

	// 1. 恢复内置种子后立即可在 Check 中生效
	resetRes, err := svc.ResetBuiltinTerms(ctx)
	require.NoError(t, err)
	assert.Equal(t, len(domain.BuiltinTerms()), resetRes.Created)

	d1, err := svc.Check(ctx, domain.CheckInput{
		Scene:  domain.SceneComment,
		Fields: map[string]string{"body": "需要办证刻章找我"},
	})
	require.NoError(t, err)
	assert.Equal(t, domain.ActionReview, d1.Action)

	// 2. TXT 批量导入新词（带注释和重复行）并热生效
	imp, err := svc.ImportTerms(ctx, appmod.ImportTermsInput{
		Format:          "txt",
		Content:         "# 注释行\n推广返利\n推广返利\n",
		DefaultKind:     domain.TermKindWord,
		DefaultCategory: domain.CategoryAd,
		DefaultSeverity: domain.SeverityBlock,
	})
	require.NoError(t, err)
	assert.Equal(t, 1, imp.Created)
	assert.Equal(t, 1, imp.Skipped)

	d2, err := svc.Check(ctx, domain.CheckInput{
		Scene:  domain.SceneComment,
		Fields: map[string]string{"body": "点我领取推广返利"},
	})
	require.NoError(t, err)
	assert.Equal(t, domain.ActionBlock, d2.Action)

	// 3. CSV 导入含非法正则时跳过报错行，合法行照常导入
	csvRes, err := svc.ImportTerms(ctx, appmod.ImportTermsInput{
		Format: "csv",
		Content: "kind,pattern,category,severity,note\n" +
			"whitelist,推广返利测试文档,custom,none,技术文档白名单\n" +
			"regex,[invalid-regex,ad,review,坏正则\n",
	})
	require.NoError(t, err)
	assert.Equal(t, 1, csvRes.Created)
	assert.Equal(t, 1, csvRes.Skipped)
	assert.Len(t, csvRes.Errors, 1)

	// 白名单词立即可放行
	d3, err := svc.Check(ctx, domain.CheckInput{
		Scene:  domain.SceneComment,
		Fields: map[string]string{"body": "阅读推广返利测试文档"},
	})
	require.NoError(t, err)
	assert.Equal(t, domain.ActionAllow, d3.Action)

	// 4. 导出 CSV
	csvOut, contentType, err := svc.ExportTerms(ctx, "csv", domain.TermFilter{})
	require.NoError(t, err)
	assert.Contains(t, contentType, "text/csv")
	assert.Contains(t, csvOut, "推广返利测试文档")
}
