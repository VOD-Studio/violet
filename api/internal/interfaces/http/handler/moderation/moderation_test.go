package moderation

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	appmod "blog-api/internal/application/moderation"
	gormrepo "blog-api/internal/infrastructure/persistence/gorm"
	"blog-api/internal/infrastructure/persistence/gorm/model"
)

func newTestHandler(t *testing.T) *Handler {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "mod_http.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ModerationScenePolicy{}, &model.ModerationTerm{}, &model.ModerationBlacklist{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
	svc := appmod.NewService(context.Background(), gormrepo.NewModerationRepository(db), nil)
	return NewHandler(svc)
}

func TestHandler_PolicyTermsAndTestSandbox(t *testing.T) {
	h := newTestHandler(t)

	// 1. 列出 6 个场景策略
	req := httptest.NewRequest(http.MethodGet, "/admin/moderation/policies", nil)
	rr := httptest.NewRecorder()
	h.ListPolicies(rr, req)
	require.Equal(t, http.StatusOK, rr.Code)
	assert.Contains(t, rr.Body.String(), `"comment"`)
	assert.Contains(t, rr.Body.String(), `"custom_emoji"`)

	// 2. 更新聊天室策略非法动作（spam 不适用 chat）返回 400
	badReq := httptest.NewRequest(http.MethodPut, "/admin/moderation/policies/chat", bytes.NewBufferString(`{
		"enabled":true,"exempt_admin":true,
		"prohibited_action":"block","sensitive_action":"spam","mild_action":"mask",
		"ad_action":"block","blacklist_action":"block","max_links":2,
		"trust_approved_threshold":0,"llm_enabled":false,"llm_fallback_action":"allow"
	}`))
	badReq.SetPathValue("scene", "chat")
	badRR := httptest.NewRecorder()
	h.UpdatePolicy(badRR, badReq)
	assert.Equal(t, http.StatusBadRequest, badRR.Code)

	// 3. 创建一条轻度词并通过试测沙箱看到打码预览
	createReq := httptest.NewRequest(http.MethodPost, "/admin/moderation/terms", bytes.NewBufferString(`{
		"kind":"word","pattern":"笨蛋","category":"abuse","severity":"mask","note":"轻度不雅词"
	}`))
	createRR := httptest.NewRecorder()
	h.CreateTerm(createRR, createReq)
	require.Equal(t, http.StatusCreated, createRR.Code)

	testReq := httptest.NewRequest(http.MethodPost, "/admin/moderation/test", bytes.NewBufferString(`{
		"scene":"chat","text":"别当笨*蛋啦"
	}`))
	testRR := httptest.NewRecorder()
	h.TestEvaluate(testRR, testReq)
	require.Equal(t, http.StatusOK, testRR.Code)
	assert.Contains(t, testRR.Body.String(), `"action":"mask"`)
	assert.Contains(t, testRR.Body.String(), `别当***啦`)
}
