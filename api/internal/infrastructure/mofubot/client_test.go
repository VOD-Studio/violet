package mofubot

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	app "violet-api/internal/application/mofubot"
	domainshared "violet-api/internal/domain/shared"
)

func TestChatPolicyBeforeResuming(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/v1/site/chat/policy" || r.ContentLength != 0 {
			http.Error(w, "invalid policy request", http.StatusBadRequest)
			return
		}
		if r.Header.Get("Authorization") != "Bearer key" {
			http.Error(w, "unknown site", http.StatusUnauthorized)
			return
		}
		_, _ = io.WriteString(w, `{"enabled":true,"admins_only":true,"peer_admins_only":{"open.example":false,"restricted.example":true}}`)
	}))
	defer server.Close()
	policy, err := NewClient(server.URL, "key").ChatPolicy(t.Context())
	require.NoError(t, err)
	require.True(t, policy.Enabled)
	require.True(t, policy.AdminsOnly)
	require.Equal(t, map[string]bool{"open.example": false, "restricted.example": true}, policy.PeerAdminsOnly)
	_, err = NewClient(server.URL, "wrong").ChatPolicy(t.Context())
	require.Error(t, err, "不能把查询失败当成允许所有人指挥")
}

func TestChatCommands(t *testing.T) {
	status, body := http.StatusOK, `{"commands":[{"name":"roll","aliases":["掷骰子"],"description":"掷骰子","source":"百宝箱","requires_mention":true}]}`
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "/v1/site/chat/commands", r.URL.Path)
		in, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		require.JSONEq(t, `{"room":{"id":"r","direct":true},"admin":true}`, string(in))
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	defer server.Close()
	client := NewClient(server.URL, "key")
	in := app.CommandsRequest{Room: app.Room{ID: "r", Direct: true}, Admin: true}

	list, err := client.ChatCommands(t.Context(), in)
	require.NoError(t, err)
	require.Equal(t, []appchat.BotCommand{{Name: "roll", Aliases: []string{"掷骰子"}, Description: "掷骰子", Source: "百宝箱", RequiresMention: true}}, list)

	status, body = http.StatusNotFound, `404 page not found`
	list, err = client.ChatCommands(t.Context(), in)
	require.NoError(t, err, "旧版本没有这个接口")
	require.Empty(t, list)

	status, body = http.StatusConflict, `{"error":{"code":"chat_disabled","message":"聊天没有启用"}}`
	_, err = client.ChatCommands(t.Context(), in)
	require.ErrorIs(t, err, app.ErrChatDisabled)
}

func TestLinks(t *testing.T) {
	status, body, want := http.StatusOK, "", ""
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		in, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		require.JSONEq(t, want, string(in))
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	defer server.Close()
	client := NewClient(server.URL, "key")

	want = `{"user_id":"42"}`
	body = `{"channels":[{"id":"pf_1","kind":"telegram","platform":"Telegram","name":"大肥鱼","available":true,"links":[{"person":"5","name":"小禾","handle":"ahe","created_at":"2026-01-01T00:00:00Z"}]}]}`
	list, err := client.LinkChannels(t.Context(), "42")
	require.NoError(t, err)
	require.Len(t, list, 1)
	require.Equal(t, "ahe", list[0].Links[0].Handle)
	status, body = http.StatusNotFound, "404 page not found"
	list, err = client.LinkChannels(t.Context(), "42")
	require.NoError(t, err, "旧版本没有这个接口")
	require.Empty(t, list)

	want = `{"user_id":"42","user_name":"阿禾","channel":"pf_1"}`
	status, body = http.StatusBadRequest, `{"error":{"code":"invalid","message":"它在那里没有连上，现在不能绑定"}}`
	_, err = client.StartLink(t.Context(), app.User{ID: "42", Name: "阿禾"}, "pf_1")
	var shown *domainshared.DomainError
	require.ErrorAs(t, err, &shown, "原因要能显示给用户")
	require.ErrorContains(t, err, "没有连上")

	want = `{"user_id":"42","channel":"pf_1","person":"5"}`
	status, body = http.StatusNotFound, `{"error":{"code":"not_found"}}`
	require.ErrorAs(t, client.RemoveLink(t.Context(), "42", "pf_1", "5"), &shown)
}

func TestConnectDeclaresFiles(t *testing.T) {
	var hello string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/site":
			raw, err := io.ReadAll(r.Body)
			require.NoError(t, err)
			hello = string(raw)
			_, _ = io.WriteString(w, `{"site_id":"s1"}`)
		case "/v1/site/functions":
			w.WriteHeader(http.StatusNoContent)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	siteID, err := NewClient(server.URL, "key").Connect(t.Context(), app.Site{Name: "站", URL: "https://example.com"}, nil)
	require.NoError(t, err)
	require.Equal(t, "s1", siteID)
	require.Contains(t, hello, `"files":true`)
}

func TestFinishRoomAndConnectRooms(t *testing.T) {
	var hello, roomBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/site":
			raw, err := io.ReadAll(r.Body)
			require.NoError(t, err)
			hello = string(raw)
			_, _ = io.WriteString(w, `{"site_id":"s1"}`)
		case "/v1/site/functions":
			w.WriteHeader(http.StatusNoContent)
		case "/v1/site/rooms/rm_1/result":
			raw, err := io.ReadAll(r.Body)
			require.NoError(t, err)
			roomBody = string(raw)
			w.WriteHeader(http.StatusNoContent)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	client := NewClient(server.URL, "key")
	_, err := client.Connect(t.Context(), app.Site{Name: "站", URL: "https://example.com", Rooms: true}, nil)
	require.NoError(t, err)
	require.Contains(t, hello, `"rooms":true`)

	err = client.FinishRoom(t.Context(), "rm_1", app.RoomResult{Access: true, Manage: true, Name: "茶话群"})
	require.NoError(t, err)
	require.JSONEq(t, `{"access":true,"manage":true,"name":"茶话群"}`, roomBody)
}
