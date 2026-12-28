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
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/go-chi/chi/v5"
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
	avatars map[string]uuid.UUID
	media   map[string]appchat.FederationMediaFile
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

func (s *memoryFederationPrivacyStore) ShadowAvatarMedia(_ context.Context, viewer uuid.UUID, mediaID string) (string, error) {
	if allowed, ok := s.avatars[mediaID]; ok && allowed == viewer {
		return mediaID, nil
	}
	return "", appchat.FederationError{Status: http.StatusNotFound, Code: v1.ErrorCodeNotFound}
}

func (s *memoryFederationPrivacyStore) LocalMedia(_ context.Context, id string) (appchat.FederationMediaFile, error) {
	if file, ok := s.media[id]; ok {
		return file, nil
	}
	return appchat.FederationMediaFile{}, appchat.FederationError{Status: http.StatusNotFound, Code: v1.ErrorCodeNotFound}
}

func TestFederationSettingsPresenceSharingWithdrawsAndRenewsLease(t *testing.T) {
	const secret = "test-presence-secret"
	userID := shared.NewID()
	store := &memoryFederationPrivacyStore{
		privacy: map[uuid.UUID]v1.UserPrivacySettings{
			userID.UUID(): {AllowFederatedDM: true, ShareReadReceipts: true, SharePresence: true},
		},
	}

	adapter := httptest.NewServer(FederationAdapter(store, secret, t.TempDir(), nil, nil, nil, nil, nil))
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

func TestServeFederatedAvatarAndLocalAvatarAdapter(t *testing.T) {
	const secret = "test-avatar-secret"
	const mediaID = "avatar-137-f07ba8b6dbc03c6480263d895a25b0a6@lxq.info"
	viewer := shared.NewID()
	stranger := shared.NewID()
	pngBytes := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 0}

	var gotPath, gotExp, gotSig string
	sidecar := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotExp = r.URL.Query().Get("exp")
		gotSig = r.URL.Query().Get("sig")
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(pngBytes)
	}))
	defer sidecar.Close()

	store := &memoryFederationPrivacyStore{
		avatars: map[string]uuid.UUID{mediaID: viewer.UUID()},
	}
	handler := NewHandler(nil)
	handler.WithFederation(store, sidecar.URL, secret, "local.example")
	router := chi.NewRouter()
	handler.RegisterFederationControls(router, func(next http.Handler) http.Handler { return next })

	// 1. 授权成员读取远端影子用户头像：重签请求边车并透传图片字节流。
	req := httptest.NewRequest(http.MethodGet, "/federation/avatars/"+mediaID, nil)
	req = req.WithContext(context.WithValue(req.Context(), middleware.UserIDKey, viewer.String()))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, "image/png", rec.Header().Get("Content-Type"))
	require.Equal(t, "private, max-age=300", rec.Header().Get("Cache-Control"))
	require.Equal(t, pngBytes, rec.Body.Bytes())
	require.Equal(t, "/local/v1/media/"+mediaID, gotPath)
	require.NotEmpty(t, gotExp)
	require.NotEmpty(t, gotSig)

	// 2. 非同室陌生人请求返回 404，防止任意 mediaID 探测。
	reqDenied := httptest.NewRequest(http.MethodGet, "/federation/avatars/"+mediaID, nil)
	reqDenied = reqDenied.WithContext(context.WithValue(reqDenied.Context(), middleware.UserIDKey, stranger.String()))
	recDenied := httptest.NewRecorder()
	router.ServeHTTP(recDenied, reqDenied)
	require.Equal(t, http.StatusNotFound, recDenied.Code)
}

func TestProxyFederatedMedia_ForwardsVideoRange(t *testing.T) {
	const secret = "test-video-secret"
	const mediaID = "video-1@lxq.info"
	videoPayload := []byte("0123456789abcdefghij")

	var gotRange, gotAuth, gotMethod string
	sidecar := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotRange = r.Header.Get("Range")
		gotAuth = r.Header.Get("Authorization")
		gotMethod = r.Method
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Accept-Ranges", "bytes")
		if r.Method == http.MethodHead {
			w.Header().Set("Content-Length", "20")
			w.WriteHeader(http.StatusOK)
			return
		}
		w.Header().Set("Content-Range", "bytes 0-9/20")
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(videoPayload[:10])
	}))
	defer sidecar.Close()

	handler := NewHandler(nil)
	handler.WithFederation(&memoryFederationPrivacyStore{}, sidecar.URL, secret, "local.example")

	req := httptest.NewRequest(http.MethodGet, "/federated-media", nil)
	req.Header.Set("Range", "bytes=0-9")
	rec := httptest.NewRecorder()
	handler.proxyFederatedMedia(rec, req, mediaID, "private, no-store", "", true)

	require.Equal(t, "Bearer "+secret, gotAuth)
	require.Equal(t, http.MethodGet, gotMethod)
	require.Equal(t, "bytes=0-9", gotRange)
	require.Equal(t, http.StatusPartialContent, rec.Code)
	require.Equal(t, "video/mp4", rec.Header().Get("Content-Type"))
	require.Equal(t, "bytes", rec.Header().Get("Accept-Ranges"))
	require.Equal(t, "bytes 0-9/20", rec.Header().Get("Content-Range"))
	require.Equal(t, videoPayload[:10], rec.Body.Bytes())

	headReq := httptest.NewRequest(http.MethodHead, "/federated-media", nil)
	headRec := httptest.NewRecorder()
	handler.proxyFederatedMedia(headRec, headReq, mediaID, "private, no-store", "", true)
	require.Equal(t, http.MethodHead, gotMethod)
	require.Equal(t, http.StatusOK, headRec.Code)
	require.Empty(t, headRec.Body.Bytes())
}

func TestServeFederatedImage_RevalidatesWithoutDownloading(t *testing.T) {
	downloads, status := 0, http.StatusOK
	sidecar := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		downloads++
		w.Header().Set("Content-Type", "image/png")
		w.WriteHeader(status)
		_, _ = w.Write([]byte("png"))
	}))
	defer sidecar.Close()
	handler := NewHandler(nil)
	handler.WithFederation(&memoryFederationPrivacyStore{}, sidecar.URL, "secret", "local.example")
	get := func(mediaID, etag string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/federated-media", nil)
		req.Header.Set("If-None-Match", etag)
		rec := httptest.NewRecorder()
		handler.serveFederatedImage(rec, req, mediaID)
		return rec
	}

	first := get("a@lxq.info", "")
	etag := first.Header().Get("ETag")
	require.Equal(t, http.StatusOK, first.Code)
	require.Equal(t, "private, no-cache", first.Header().Get("Cache-Control"))
	require.NotEmpty(t, etag)

	for _, known := range []string{etag, "W/" + etag} {
		again := get("a@lxq.info", known)
		require.Equal(t, http.StatusNotModified, again.Code)
		require.Equal(t, etag, again.Header().Get("ETag"))
		require.Empty(t, again.Body.Bytes())
	}
	require.Equal(t, 1, downloads)

	require.Equal(t, http.StatusOK, get("b@lxq.info", etag).Code)

	status = http.StatusBadGateway
	failed := get("c@lxq.info", "")
	require.Equal(t, http.StatusBadGateway, failed.Code)
	require.Empty(t, failed.Header().Get("ETag"))
}

func TestPrefetchFederatedMedia(t *testing.T) {
	paths := make(chan string, 4)
	sidecar := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths <- r.URL.Path
		w.Header().Set("Content-Type", "audio/mpeg")
		_, _ = w.Write([]byte("voice"))
	}))
	defer sidecar.Close()
	handler := NewHandler(nil)
	handler.WithFederation(&memoryFederationPrivacyStore{}, sidecar.URL, "secret", "local.example")

	send := func(eventType string, items ...v1.MediaItem) {
		content, err := json.Marshal(v1.MediaMessageContent{Items: items})
		require.NoError(t, err)
		handler.PrefetchFederatedMedia(v1.WriteMessageRequest{EventType: eventType, Content: content})
	}
	send(v1.EventMessageText, v1.MediaItem{MediaID: "text@lxq.info", MimeType: "audio/mpeg", Size: 5})
	send(v1.EventMessageMedia,
		v1.MediaItem{MediaID: "clip@lxq.info", MimeType: "video/mp4", Size: 5},
		v1.MediaItem{MediaID: "album@lxq.info", MimeType: "audio/mpeg", Size: federatedVoicePrefetchMax + 1},
		v1.MediaItem{MediaID: "voice@lxq.info", MimeType: "audio/mpeg", Size: 5},
		v1.MediaItem{MediaID: "picture@lxq.info", MimeType: "image/png", Size: 5},
		v1.MediaItem{MediaID: "poster@lxq.info", MimeType: "image/png", Size: appchat.MaxFederationImageSize + 1},
	)
	require.ElementsMatch(t, []string{"/local/v1/media/voice@lxq.info", "/local/v1/media/picture@lxq.info"}, []string{<-paths, <-paths})
	require.Eventually(t, func() bool { return len(handler.federation.prefetches) == 0 }, time.Second, time.Millisecond)
	require.Empty(t, paths)
}
