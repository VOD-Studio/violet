// Package settings 提供 settings 模块的 HTTP handler 测试。
//
// settings.Handler 持有具体 *appsettings.Service（非接口），无法直接注入 stub service。
// 故构造真实 appsettings.Service，替换其依赖的 domainsettings.SettingsStore 为手写 stub。
package settings

import (
	"bytes"
	"context"
	"encoding/json"
	"maps"
	"net/http"
	"net/http/httptest"
	"testing"
	authcmd "violet-api/internal/application/auth/command"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appsettings "violet-api/internal/application/settings"
	domainsettings "violet-api/internal/domain/settings"
	infraeventbus "violet-api/internal/infrastructure/eventbus"
)

// stubSettingsStore 手写 stub，实现 domainsettings.SettingsStore。
type stubSettingsStore struct {
	all map[string]string
	err error
}

func (s *stubSettingsStore) GetAll(context.Context) (map[string]string, error) {
	return s.all, s.err
}

func (s *stubSettingsStore) Upsert(context.Context, string, string) error {
	return nil
}

func (s *stubSettingsStore) UpsertMany(_ context.Context, updates map[string]string) error {
	if s.err != nil {
		return s.err
	}
	if s.all == nil {
		s.all = make(map[string]string)
	}
	maps.Copy(s.all, updates)
	return nil
}

var _ domainsettings.SettingsStore = (*stubSettingsStore)(nil)

func newSettingsHandler(store *stubSettingsStore) *Handler {
	svc := appsettings.NewService(store, infraeventbus.NewInMemory())
	svc.SetRuntimePolicies(newHTTPRuntimePolicies())
	return NewHandler(svc, authcmd.NewOAuthCredentials("", "", ""))
}

func newJSONRequest(method, target, body string) *http.Request {
	req := httptest.NewRequest(method, target, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	return req
}

// =====================================================================
// GetPublicSettings（公开）—— 只暴露安全字段
// =====================================================================

func TestGetPublicSettings_OK_ReturnsPublicFields(t *testing.T) {
	store := &stubSettingsStore{all: map[string]string{
		"site_name": "Violet Blog",
		"site_url":  "https://violet.dev",
	}}
	h := newSettingsHandler(store)

	rr := httptest.NewRecorder()
	h.GetPublicSettings(rr, httptest.NewRequest(http.MethodGet, "/settings", nil))

	require.Equal(t, http.StatusOK, rr.Code)

	var got struct {
		Data map[string]any `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &got))
	assert.Equal(t, "Violet Blog", got.Data["site_name"])
	assert.Equal(t, "https://violet.dev", got.Data["site_url"])
	assert.Equal(t, true, got.Data["home_footprint_enabled"])
	assert.Equal(t, float64(7), got.Data["home_footprint_aggregation_days"])
}

// TestGetPublicSettings_OmitsSensitiveFields 公开配置不得泄露敏感字段（如 github_token / llm_api_key）。
func TestGetPublicSettings_OmitsSensitiveFields(t *testing.T) {
	store := &stubSettingsStore{all: map[string]string{
		"site_name":          "Violet",
		"github_token":       "secret-should-not-leak",
		"llm_api_key":        "sk-should-not-leak",
		"overview_view_goal": "25000",
	}}
	h := newSettingsHandler(store)

	rr := httptest.NewRecorder()
	h.GetPublicSettings(rr, httptest.NewRequest(http.MethodGet, "/settings", nil))

	require.Equal(t, http.StatusOK, rr.Code)

	raw := rr.Body.String()
	assert.NotContains(t, raw, "secret-should-not-leak", "公开配置不得泄露 github_token")
	assert.NotContains(t, raw, "sk-should-not-leak", "公开配置不得泄露 llm_api_key")
	assert.NotContains(t, raw, "overview_view_goal")
}

func TestGetPublicSettings_OnlyAdvertisesConfiguredOAuthClients(t *testing.T) {
	for _, tc := range []struct {
		name, googleID, githubID, githubSecret string
		wantGoogle, wantGitHub                 string
	}{
		{name: "incomplete", googleID: "not-a-google-client", githubID: "github-id"},
		{name: "configured", googleID: "test.apps.googleusercontent.com", githubID: "github-id",
			githubSecret: "private-client-secret", wantGoogle: "test.apps.googleusercontent.com", wantGitHub: "github-id"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := newSettingsHandler(&stubSettingsStore{})
			h.creds = authcmd.NewOAuthCredentials(tc.googleID, tc.githubID, tc.githubSecret)
			rr := httptest.NewRecorder()
			h.GetPublicSettings(rr, httptest.NewRequest(http.MethodGet, "/settings", nil))
			require.Equal(t, http.StatusOK, rr.Code)

			var got struct {
				Data map[string]any `json:"data"`
			}
			require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &got))
			assert.Equal(t, tc.wantGoogle, got.Data["google_client_id"])
			assert.Equal(t, tc.wantGitHub, got.Data["github_client_id"])
			assert.NotContains(t, rr.Body.String(), "private-client-secret")
		})
	}
}

// =====================================================================
// UpdateGeneral —— 参数校验（空 body → 400，不触达 service）
// =====================================================================

func TestUpdateGeneral_EmptyBody_Returns400(t *testing.T) {
	h := newSettingsHandler(&stubSettingsStore{})

	rr := httptest.NewRecorder()
	h.UpdateGeneral(rr, newJSONRequest(http.MethodPut, "/admin/settings/general", ""))

	assert.Equal(t, http.StatusBadRequest, rr.Code, "空 body 应 400")
}

func TestUpdateGeneral_InvalidJSON_Returns400(t *testing.T) {
	h := newSettingsHandler(&stubSettingsStore{})

	rr := httptest.NewRecorder()
	h.UpdateGeneral(rr, newJSONRequest(http.MethodPut, "/admin/settings/general", "<<<"))

	assert.Equal(t, http.StatusBadRequest, rr.Code, "非法 JSON 应 400")
}

func TestGeneralOverviewViewGoal(t *testing.T) {
	store := &stubSettingsStore{all: map[string]string{}}
	h := newSettingsHandler(store)
	const endpoint = "/admin/settings/general"

	getGoal := func() string {
		t.Helper()
		rr := httptest.NewRecorder()
		h.GetGeneral(rr, httptest.NewRequest(http.MethodGet, endpoint, nil))
		require.Equal(t, http.StatusOK, rr.Code)
		var got struct {
			Data map[string]json.RawMessage `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &got))
		return string(got.Data["overview_view_goal"])
	}
	put := func(body string, status int) {
		t.Helper()
		rr := httptest.NewRecorder()
		h.UpdateGeneral(rr, newJSONRequest(http.MethodPut, endpoint, body))
		require.Equal(t, status, rr.Code, rr.Body.String())
	}

	require.Equal(t, "null", getGoal())
	require.NotContains(t, store.all, "overview_view_goal")
	put(`{"overview_view_goal":9007199254740991}`, http.StatusOK)
	require.Equal(t, "9007199254740991", store.all["overview_view_goal"])
	put(`{"site_name":"Violet"}`, http.StatusOK)
	for _, raw := range []string{"-1", "1.5", `"1000"`, "9007199254740992", "999999999999999999999"} {
		put(`{"site_name":"invalid","overview_view_goal":`+raw+`}`, http.StatusBadRequest)
		require.Equal(t, "9007199254740991", getGoal())
		require.Equal(t, "Violet", store.all["site_name"])
	}
	for _, raw := range []string{"null", "0"} {
		put(`{"overview_view_goal":123}`, http.StatusOK)
		require.Equal(t, "123", getGoal())
		put(`{"overview_view_goal":`+raw+`}`, http.StatusOK)
		require.Equal(t, "null", getGoal())
	}
}

func TestGeneralBeianSettings(t *testing.T) {
	store := &stubSettingsStore{all: map[string]string{}}
	h := newSettingsHandler(store)

	// 写入备案号（自动裁剪首尾空白）
	rr := httptest.NewRecorder()
	h.UpdateGeneral(rr, newJSONRequest(
		http.MethodPut,
		"/admin/settings/general",
		`{"icp_number":" 京ICP备2025000001号 ","police_beian":" 京公网安备 11000002000001号 "}`,
	))
	require.Equal(t, http.StatusOK, rr.Code, rr.Body.String())

	var generalResp struct {
		Data struct {
			ICPNumber   string `json:"icp_number"`
			PoliceBeian string `json:"police_beian"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &generalResp))
	assert.Equal(t, "京ICP备2025000001号", generalResp.Data.ICPNumber)
	assert.Equal(t, "京公网安备 11000002000001号", generalResp.Data.PoliceBeian)

	// 公开设置接口同步返回
	pubRR := httptest.NewRecorder()
	h.GetPublicSettings(pubRR, httptest.NewRequest(http.MethodGet, "/settings", nil))
	require.Equal(t, http.StatusOK, pubRR.Code)
	var pubResp struct {
		Data map[string]any `json:"data"`
	}
	require.NoError(t, json.Unmarshal(pubRR.Body.Bytes(), &pubResp))
	assert.Equal(t, "京ICP备2025000001号", pubResp.Data["icp_number"])
	assert.Equal(t, "京公网安备 11000002000001号", pubResp.Data["police_beian"])

	// 传空串清除 ICP，同时未传 police_beian 时保留原值
	clearRR := httptest.NewRecorder()
	h.UpdateGeneral(clearRR, newJSONRequest(http.MethodPut, "/admin/settings/general", `{"icp_number":""}`))
	require.Equal(t, http.StatusOK, clearRR.Code)
	require.NoError(t, json.Unmarshal(clearRR.Body.Bytes(), &generalResp))
	assert.Equal(t, "", generalResp.Data.ICPNumber)
	assert.Equal(t, "京公网安备 11000002000001号", generalResp.Data.PoliceBeian)
}
