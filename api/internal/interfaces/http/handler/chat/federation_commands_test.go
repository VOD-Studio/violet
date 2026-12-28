package chat

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

func TestFederationAdapterListsBotCommands(t *testing.T) {
	const secret = "test-commands-secret"
	bot, room := shared.NewID(), shared.NewID()
	commands := func(_ context.Context, askedBot, askedRoom shared.ID) ([]appchat.BotCommand, error) {
		if askedBot != bot || askedRoom != room {
			return nil, domainchat.ErrConversationNotFound
		}
		return []appchat.BotCommand{{Name: "roll", Source: "百宝箱"}}, nil
	}
	get := func(t *testing.T, handler http.Handler, path string) (int, string) {
		t.Helper()
		req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/adapter/v1"+path, nil)
		req.Header.Set("Authorization", "Bearer "+secret)
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		return res.Code, res.Body.String()
	}
	store := &memoryFederationPrivacyStore{}
	adapter := FederationAdapter(store, secret, t.TempDir(), nil, nil, nil, commands, nil)
	path := "/users/" + bot.String() + "/commands"

	status, body := get(t, adapter, "/capabilities")
	require.Equal(t, http.StatusOK, status)
	require.Contains(t, body, `"ext.bot.commands"`)
	status, body = get(t, adapter, path+"?local_room_id="+room.String())
	require.Equal(t, http.StatusOK, status)
	require.JSONEq(t, `{"items":[{"name":"roll","source":"百宝箱"}]}`, body)
	status, _ = get(t, adapter, path+"?local_room_id="+shared.NewID().String())
	require.Equal(t, http.StatusNotFound, status)
	status, _ = get(t, adapter, path)
	require.Equal(t, http.StatusBadRequest, status)

	_, body = get(t, FederationAdapter(store, secret, t.TempDir(), nil, nil, nil, nil, nil), "/capabilities")
	require.NotContains(t, body, "ext.bot.commands", "查不到命令时不声明")
}

func TestFederatedBotCommands(t *testing.T) {
	room := shared.NewID()
	status, body := http.StatusOK, `{"items":[{"name":"weather","description":"查天气"}]}`
	sidecar := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "/local/v1/rooms/"+room.String()+"/members/mofu@site-b.example/commands", r.URL.Path)
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	defer sidecar.Close()
	controls := &federationControls{url: sidecar.URL, secret: "secret", client: sidecar.Client()}

	list, err := controls.botCommands(t.Context(), room, "mofu@site-b.example")
	require.NoError(t, err)
	require.Equal(t, []appchat.BotCommand{{Name: "weather", Description: "查天气"}}, list)

	status, body = http.StatusConflict, `{"error":{"code":"CAPABILITY_UNSUPPORTED","message":""}}`
	list, err = controls.botCommands(t.Context(), room, "mofu@site-b.example")
	require.NoError(t, err)
	require.Empty(t, list)
	status = http.StatusBadGateway
	_, err = controls.botCommands(t.Context(), room, "mofu@site-b.example")
	require.Error(t, err)
}
