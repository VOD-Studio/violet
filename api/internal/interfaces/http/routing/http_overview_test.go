package routing

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"

	appsystem "violet-api/internal/application/system"
	systemhttp "violet-api/internal/interfaces/http/handler/system"
	"violet-api/internal/version"
)

type overviewGrants map[string]bool

func (g overviewGrants) HasPermission(_ string, _ bool, codes ...string) bool {
	for _, code := range codes {
		if !g[code] {
			return false
		}
	}
	return true
}

func TestSystemHTTPOverviewReadPermissionAndEmptyContract(t *testing.T) {
	const timestamp = "2026-08-12T14:15:16Z"
	for _, tc := range []struct {
		name       string
		grants     overviewGrants
		deployedAt string
		status     int
	}{
		{"无系统读取权", overviewGrants{"admin:access": true, "stats:view": true}, "", http.StatusForbidden},
		{"无后台入口权", overviewGrants{"system:view": true}, "", http.StatusForbidden},
		{"仅系统读取权", overviewGrants{"admin:access": true, "system:view": true}, "", http.StatusOK},
		{"忽略无效部署记录", overviewGrants{"admin:access": true, "system:view": true}, "yesterday", http.StatusOK},
		{"部署事务时间", overviewGrants{"admin:access": true, "system:view": true}, timestamp, http.StatusOK},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("API_DEPLOYED_AT", tc.deployedAt)
			d := fullRouterDeps()
			d.PermissionChecker = tc.grants
			d.System = systemhttp.NewHandler(appsystem.NewService(nil, nil, nil, nil, nil, nil))
			w := httptest.NewRecorder()
			NewAdminRouter(d).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/system/http-overview", nil))
			require.Equal(t, tc.status, w.Code)
			if tc.status != http.StatusOK {
				require.NotContains(t, w.Body.String(), "samples")
				return
			}
			var envelope struct {
				Data map[string]any `json:"data"`
			}
			require.NoError(t, json.Unmarshal(w.Body.Bytes(), &envelope))
			want := map[string]any{"version": version.Version, "status": "unknown", "lastMs": nil, "p95Ms": nil, "samples": 0.0, "hourly": []any{}}
			if tc.deployedAt == timestamp {
				want["deployedAt"] = timestamp
			}
			require.Equal(t, want, envelope.Data)
		})
	}
}
