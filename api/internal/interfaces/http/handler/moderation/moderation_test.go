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

	appmod "violet-api/internal/application/moderation"
	domain "violet-api/internal/domain/moderation"
	"violet-api/internal/domain/shared"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	"violet-api/internal/infrastructure/persistence/gorm/model"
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

func TestModerationRowIDCanAddressListedEntry(t *testing.T) {
	h := newTestHandler(t)
	for _, tc := range []struct {
		path   string
		create http.HandlerFunc
		list   http.HandlerFunc
		update http.HandlerFunc
		body   string
	}{
		{"terms", h.CreateTerm, h.ListTerms, h.UpdateTerm, `{"kind":"word","pattern":"样张","category":"custom","severity":"review"}`},
		{"blacklist", h.CreateBlacklist, h.ListBlacklist, h.UpdateBlacklist, `{"kind":"email","value":"reader@example.test"}`},
	} {
		t.Run(tc.path, func(t *testing.T) {
			type row struct {
				ID      string `json:"id"`
				Enabled bool   `json:"enabled"`
			}
			base := "/admin/moderation/" + tc.path
			created := httptest.NewRecorder()
			tc.create(created, httptest.NewRequest(http.MethodPost, base, bytes.NewBufferString(tc.body)))
			require.Equal(t, http.StatusCreated, created.Code)
			var item struct{ Data row }
			require.NoError(t, json.Unmarshal(created.Body.Bytes(), &item))
			_, err := shared.ParseID(item.Data.ID)
			require.NoError(t, err)
			assert.True(t, item.Data.Enabled)

			listed := httptest.NewRecorder()
			tc.list(listed, httptest.NewRequest(http.MethodGet, base, nil))
			var list struct{ Data []row }
			require.NoError(t, json.Unmarshal(listed.Body.Bytes(), &list))
			require.Equal(t, []row{item.Data}, list.Data)

			req := httptest.NewRequest(http.MethodPatch, base+"/"+list.Data[0].ID, bytes.NewBufferString(`{"enabled":false}`))
			req.SetPathValue("id", list.Data[0].ID)
			updated := httptest.NewRecorder()
			tc.update(updated, req)
			require.Equal(t, http.StatusOK, updated.Code)
			var patched struct{ Data row }
			require.NoError(t, json.Unmarshal(updated.Body.Bytes(), &patched))
			assert.Equal(t, row{ID: item.Data.ID, Enabled: false}, patched.Data)
		})
	}
}
