package chat

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
)

func TestFederationAdapterBotFunctionCatalog(t *testing.T) {
	const secret = "bot-function-adapter-test-secret"
	request := func(h http.Handler, method, path, body string, authorized bool) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "/adapter/v1"+path, strings.NewReader(body))
		if authorized {
			req.Header.Set("Authorization", "Bearer "+secret)
		}
		res := httptest.NewRecorder()
		h.ServeHTTP(res, req)
		return res
	}
	adapter := func(functions *appchat.FederationBotFunctions) http.Handler {
		return FederationAdapter(nil, secret, t.TempDir(), nil, nil, nil, nil, functions)
	}
	noExtension := adapter(nil)
	require.NotContains(t, request(noExtension, http.MethodGet, "/capabilities", "", true).Body.String(), "ext.bot.functions")
	require.Equal(t, http.StatusNotFound, request(noExtension, http.MethodGet, "/bot-functions", "", true).Code)

	emptyCatalog := adapter(appchat.NewFederationBotFunctions(nil, nil, []string{"member.mute"}, []string{"member.kick"}, false))
	capabilities := request(emptyCatalog, http.MethodGet, "/capabilities", "", true).Body.String()
	require.Contains(t, capabilities, `"ext.card"`)
	require.Contains(t, capabilities, `"ext.bot.functions"`)
	res := request(emptyCatalog, http.MethodGet, "/bot-functions", "", true)
	require.Equal(t, http.StatusOK, res.Code)
	require.JSONEq(t, `{"builtins":[],"approval":[],"delegation":[],"automation":[],"items":[]}`, res.Body.String())

	functions := appchat.NewFederationBotFunctions(nil,
		[]string{"member.mute", "member.invite", "member.kick", "member.mute"},
		[]string{"member.mute", "message.redact"}, []string{"member.kick", "message.redact"}, true).
		WithAutomation([]string{"member.mute", "member.invite", "message.redact"})
	enabled := adapter(functions)
	res = request(enabled, http.MethodGet, "/bot-functions", "", true)
	require.Equal(t, http.StatusOK, res.Code)
	var manifest appchat.FederationBotFunctionList
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &manifest))
	require.Equal(t, []string{"member.mute", "member.invite", "member.kick"}, manifest.Builtins)
	require.Equal(t, []string{"member.mute"}, manifest.Approval)
	require.Equal(t, []string{"member.kick"}, manifest.Delegation)
	require.Equal(t, []string{"member.mute", "member.invite"}, manifest.Automation)
	require.Len(t, manifest.Items, 1)
	item := manifest.Items[0]
	require.Equal(t, "violet.room_notifications", item.Name)
	require.NotEmpty(t, item.Category)
	require.EqualValues(t, "confirm", item.Risk)
	require.EqualValues(t, "room", item.Scope)
	require.EqualValues(t, "local_user", item.Ask)
	for _, action := range []string{"preview", "execute"} {
		path := "/bot-functions/violet.room_notifications/" + action
		require.Equal(t, http.StatusUnauthorized, request(enabled, http.MethodPost, path, `{}`, false).Code)
		require.Equal(t, http.StatusNotFound, request(emptyCatalog, http.MethodPost, path, `{}`, true).Code)
		require.Equal(t, http.StatusNotFound, request(enabled, http.MethodPost, "/bot-functions/member.mute/"+action, `{}`, true).Code)
		res = request(enabled, http.MethodPost, path, `{
			"call_id":"01J9Z8NOTIFYTEST@peer.example","bot_federation_id":"bot@peer.example",
			"actor_local_user_id":"89d374cc-866c-4aed-aabb-f1a9899b66bb","local_room_id":"a6754f46-d8d7-4cb3-90bf-95db0056a2ea",
			"arguments":{"muted":null}
		}`, true)
		require.Equal(t, http.StatusBadRequest, res.Code, res.Body.String())
	}
}
