package mofubot

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"

	app "violet-api/internal/application/mofubot"
)

func TestUseModelAssignsItToChatAndCleansUpOnFailure(t *testing.T) {
	var seen []string
	fail := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "Bearer admin", r.Header.Get("Authorization"))
		seen = append(seen, r.Method+" "+r.URL.Path)
		var in map[string]any
		_ = json.NewDecoder(r.Body).Decode(&in)
		switch r.URL.Path {
		case "/v1/admin/providers":
			require.Equal(t, "sk", in["api_key"])
			_, _ = w.Write([]byte(`{"id":"p1"}`))
		case "/v1/admin/models":
			require.Equal(t, "p1", in["provider_id"])
			_, _ = w.Write([]byte(`{"id":"m1"}`))
		case "/v1/admin/routes/chat":
			if fail {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			require.Equal(t, []any{"m1"}, in["models"])
			_, _ = w.Write([]byte(`{}`))
		}
	}))
	defer server.Close()
	client := NewAdminClient(server.URL, "admin")
	model := app.Model{BaseURL: "https://llm.test/v1", APIKey: "sk", Name: "m"}

	require.NoError(t, client.UseModel(t.Context(), model))
	require.NotContains(t, seen, "DELETE /v1/admin/providers/p1")
	fail = true
	require.Error(t, client.UseModel(t.Context(), model))
	require.Contains(t, seen, "DELETE /v1/admin/providers/p1")
}
