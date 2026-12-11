package chat

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/rs/zerolog"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/shared"
	"violet-api/internal/middleware"
)

type memoryFederationPrivacyStore struct {
	appchat.FederationStore
	mu      sync.Mutex
	privacy map[uuid.UUID]v1.UserPrivacySettings
}

func (s *memoryFederationPrivacyStore) LocalUser(_ context.Context, id uuid.UUID) (v1.LocalUser, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	privacy, ok := s.privacy[id]
	if !ok {
		privacy = v1.UserPrivacySettings{AllowFederatedDM: true, ShareReadReceipts: true}
	}
	return v1.LocalUser{
		LocalUserID: id.String(),
		DisplayName: "test-user",
		CanLogin:    true,
		Privacy:     privacy,
	}, nil
}

func (s *memoryFederationPrivacyStore) UpdatePrivacy(_ context.Context, id uuid.UUID, allow, read, presence *bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	privacy, ok := s.privacy[id]
	if !ok {
		privacy = v1.UserPrivacySettings{AllowFederatedDM: true, ShareReadReceipts: true}
	}
	if allow != nil {
		privacy.AllowFederatedDM = *allow
	}
	if read != nil {
		privacy.ShareReadReceipts = *read
	}
	if presence != nil {
		privacy.SharePresence = *presence
	}
	s.privacy[id] = privacy
	return nil
}

func TestFederationSettingsPresenceSharingWithdrawsAndRenewsLease(t *testing.T) {
	const secret = "test-presence-secret"
	userID := shared.NewID()
	store := &memoryFederationPrivacyStore{
		privacy: map[uuid.UUID]v1.UserPrivacySettings{
			userID.UUID(): {AllowFederatedDM: true, ShareReadReceipts: true, SharePresence: true},
		},
	}

	adapter := httptest.NewServer(FederationAdapter(store, secret, t.TempDir(), nil, nil))
	defer adapter.Close()

	var (
		mu        sync.Mutex
		received  []appchat.FederationEphemeral
		forwarded []appchat.FederationEphemeral
	)
	// 模拟 Kizuna 边车真实行为：转发 presence 前先回调 adapter /users/{id} 校验 SharePresence。
	sidecar := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+secret {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		if r.Method != http.MethodPost || r.URL.Path != "/local/v1/ephemeral" {
			http.NotFound(w, r)
			return
		}
		var ev appchat.FederationEphemeral
		if err := json.NewDecoder(r.Body).Decode(&ev); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		mu.Lock()
		received = append(received, ev)
		mu.Unlock()

		req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, adapter.URL+"/adapter/v1/users/"+ev.UserID, nil)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		req.Header.Set("Authorization", "Bearer "+secret)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadGateway)
			return
		}
		defer res.Body.Close()
		var local v1.LocalUser
		if err := json.NewDecoder(res.Body).Decode(&local); err != nil {
			http.Error(w, err.Error(), http.StatusBadGateway)
			return
		}
		if local.Privacy.SharePresence {
			mu.Lock()
			forwarded = append(forwarded, ev)
			mu.Unlock()
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer sidecar.Close()

	manager := appchat.NewConnectionManager(zerolog.New(io.Discard))
	svc := appchat.NewService(nil, nil, nil, nil, nil, "", nil, nil, nil, nil, nil).WithPresence(manager, nil)
	handler := NewHandler(svc)
	handler.WithFederation(store, sidecar.URL, secret, "local.example")

	patchSettings := func(body string) v1.UserPrivacySettings {
		t.Helper()
		req := httptest.NewRequest(http.MethodPatch, "/federation/settings", strings.NewReader(body))
		req = req.WithContext(context.WithValue(req.Context(), middleware.UserIDKey, userID.String()))
		rec := httptest.NewRecorder()
		handler.federationSettings(rec, req)
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
		var envelope struct {
			Data v1.UserPrivacySettings `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &envelope))
		return envelope.Data
	}

	// 1. 在线用户关闭 share_presence：必须在落库前向边车撤回租约，否则边车会因 SharePresence=false 丢弃。
	_, disconnect := manager.Register(userID)
	got := patchSettings(`{"share_presence":false}`)
	require.False(t, got.SharePresence)
	mu.Lock()
	require.Len(t, forwarded, 1, "关闭共享时边车应放行一次离线撤回")
	require.Equal(t, v1.EphemeralKindPresence, forwarded[0].Kind)
	require.False(t, forwarded[0].Active)
	require.Equal(t, userID.String(), forwarded[0].UserID)
	received, forwarded = nil, nil
	mu.Unlock()

	// 2. 已关闭共享时重复提交 false：边车依据 LocalUser.Privacy.SharePresence=false 拦住不出站。
	got = patchSettings(`{"share_presence":false}`)
	require.False(t, got.SharePresence)
	mu.Lock()
	require.Empty(t, forwarded, "原本未共享时不应向对端泄露撤回事件")
	received, forwarded = nil, nil
	mu.Unlock()

	// 3. 在线用户重新开启 share_presence：必须在落库后向边车续租，边车看到 SharePresence=true 才放行。
	got = patchSettings(`{"share_presence":true}`)
	require.True(t, got.SharePresence)
	mu.Lock()
	require.Len(t, forwarded, 1, "重新开启共享时边车应放行一次在线续租")
	require.True(t, forwarded[0].Active)
	received, forwarded = nil, nil
	mu.Unlock()

	// 4. 仅修改其他隐私项时，不应触发 presence ephemeral 请求。
	got = patchSettings(`{"allow_federated_dm":false}`)
	require.False(t, got.AllowFederatedDM)
	require.True(t, got.SharePresence)
	mu.Lock()
	require.Empty(t, received)
	mu.Unlock()

	// 5. 离线用户关闭 share_presence：不发撤回请求，仍正常落库。
	disconnect()
	got = patchSettings(`{"share_presence":false}`)
	require.False(t, got.SharePresence)
	mu.Lock()
	require.Empty(t, received)
	mu.Unlock()
}
