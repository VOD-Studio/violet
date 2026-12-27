package mofubot

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	app "violet-api/internal/application/mofubot"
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
		_, _ = io.WriteString(w, `{"enabled":true,"admins_only":true}`)
	}))
	defer server.Close()
	policy, err := NewClient(server.URL, "key").ChatPolicy(t.Context())
	require.NoError(t, err)
	require.True(t, policy.Enabled)
	require.True(t, policy.AdminsOnly)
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
