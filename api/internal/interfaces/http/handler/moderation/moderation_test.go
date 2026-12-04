package moderation

import (
	"bytes"
	"context"
	"encoding/json"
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
	domain "blog-api/internal/domain/moderation"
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

	// 场景列表不应把仅有领域默认值的场景展示为已接入。
	req := httptest.NewRequest(http.MethodGet, "/admin/moderation/policies", nil)
	rr := httptest.NewRecorder()
	h.ListPolicies(rr, req)
	require.Equal(t, http.StatusOK, rr.Code)
	var list struct{ Data []appmod.ScenePolicyView }
	require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &list))
	require.Len(t, list.Data, 1)
	assert.Equal(t, domain.SceneComment, list.Data[0].Scene)

	for _, scene := range []domain.Scene{domain.SceneFriendLink, domain.SceneChat, domain.SceneTweet, domain.SceneProfile, domain.SceneCustomEmoji} {
		policy := domain.DefaultScenePolicies()[scene]
		payload, err := json.Marshal(policy)
		require.NoError(t, err)
		badReq := httptest.NewRequest(http.MethodPut, "/admin/moderation/policies/"+string(scene), bytes.NewReader(payload))
		badReq.SetPathValue("scene", string(scene))
		badRR := httptest.NewRecorder()
		h.UpdatePolicy(badRR, badReq)
		assert.Equal(t, http.StatusBadRequest, badRR.Code, scene)

		sandbox := httptest.NewRecorder()
		h.TestEvaluate(sandbox, httptest.NewRequest(http.MethodPost, "/admin/moderation/test", bytes.NewReader(payload)))
		assert.Equal(t, http.StatusBadRequest, sandbox.Code, scene)
	}

	policy := list.Data[0].ScenePolicy
	policy.LLMEnabled = true
	payload, err := json.Marshal(policy)
	require.NoError(t, err)
	llmReq := httptest.NewRequest(http.MethodPut, "/admin/moderation/policies/comment", bytes.NewReader(payload))
	llmReq.SetPathValue("scene", "comment")
	llmRR := httptest.NewRecorder()
	h.UpdatePolicy(llmRR, llmReq)
	assert.Equal(t, http.StatusBadRequest, llmRR.Code)

	// 3. 创建一条轻度词并通过试测沙箱看到打码预览
	createReq := httptest.NewRequest(http.MethodPost, "/admin/moderation/terms", bytes.NewBufferString(`{
		"kind":"word","pattern":"笨蛋","category":"abuse","severity":"mask","note":"轻度不雅词"
	}`))
	createRR := httptest.NewRecorder()
	h.CreateTerm(createRR, createReq)
	require.Equal(t, http.StatusCreated, createRR.Code)

	testReq := httptest.NewRequest(http.MethodPost, "/admin/moderation/test", bytes.NewBufferString(`{
		"scene":"comment","text":"别当笨*蛋啦"
	}`))
	testRR := httptest.NewRecorder()
	h.TestEvaluate(testRR, testReq)
	require.Equal(t, http.StatusOK, testRR.Code)
	assert.Contains(t, testRR.Body.String(), `"action":"mask"`)
	assert.Contains(t, testRR.Body.String(), `别当***啦`)
}
