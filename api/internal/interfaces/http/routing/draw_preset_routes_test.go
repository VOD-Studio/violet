package routing

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/config"
	appauth "violet-api/internal/application/auth/command"
	appdrawpreset "violet-api/internal/application/drawpreset"
	domaindrawpreset "violet-api/internal/domain/drawpreset"
	"violet-api/internal/domain/shared"
	authhttp "violet-api/internal/interfaces/http/handler/auth"
	drawpresethttp "violet-api/internal/interfaces/http/handler/drawpreset"
	"violet-api/internal/middleware"
)

type routeDrawPresetRepo struct {
	items map[string]*domaindrawpreset.Preset
}

func (r *routeDrawPresetRepo) Create(_ context.Context, preset *domaindrawpreset.Preset) error {
	if _, exists := r.items[preset.Code]; exists {
		return domaindrawpreset.ErrCodeConflict
	}
	cp := *preset
	r.items[preset.Code] = &cp
	return nil
}

func (r *routeDrawPresetRepo) FindByCode(_ context.Context, code string) (*domaindrawpreset.Preset, error) {
	item, ok := r.items[code]
	if !ok {
		return nil, shared.NotFound("抽签预设")
	}
	cp := *item
	return &cp, nil
}

func (r *routeDrawPresetRepo) DeleteExpired(_ context.Context, before time.Time) (int64, error) {
	var count int64
	for code, item := range r.items {
		if !before.Before(item.ExpiresAt) {
			delete(r.items, code)
			count++
		}
	}
	return count, nil
}

func TestDrawPresetRoutesSupportCSRFCreateAndPublicRead(t *testing.T) {
	cookieCfg := config.CookieConfig{CSRFName: "violet_csrf", SameSite: "lax"}
	authHandler := authhttp.NewHandler(
		nil, nil, nil, nil, nil, nil, nil, nil, nil,
		nil, nil, nil, nil, nil, nil, nil,
		appauth.NewOAuthCredentials("", "", ""),
		cookieCfg,
		config.SessionConfig{},
	)
	repo := &routeDrawPresetRepo{items: make(map[string]*domaindrawpreset.Preset)}
	handler := drawpresethttp.NewHandler(appdrawpreset.NewService(repo))

	router := chi.NewRouter()
	router.Route("/api/v1", func(v1 chi.Router) {
		v1.Use(middleware.CSRF(cookieCfg, nil))
		v1.Get("/auth/csrf-token", authHandler.GetCSRFToken)
		registerDrawPresetPublicRoutes(v1, &Deps{
			Cfg:        &config.Config{Cookie: cookieCfg},
			DrawPreset: handler,
		})
	})

	// 缺少 CSRF 时拒绝写入
	noCSRF := httptest.NewRecorder()
	router.ServeHTTP(noCSRF, httptest.NewRequest(http.MethodPost, "/api/v1/draw-presets", bytes.NewBufferString(`{"payload":{"mode":"single"}}`)))
	assert.Equal(t, http.StatusForbidden, noCSRF.Code)

	// 获取 CSRF Token 后创建短链成功
	csrfRec := httptest.NewRecorder()
	router.ServeHTTP(csrfRec, httptest.NewRequest(http.MethodGet, "/api/v1/auth/csrf-token", nil))
	require.Equal(t, http.StatusOK, csrfRec.Code)
	var csrfBody struct {
		Data struct {
			Token string `json:"csrf_token"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(csrfRec.Body.Bytes(), &csrfBody))
	var csrfCookie *http.Cookie
	for _, c := range csrfRec.Result().Cookies() {
		if c.Name == cookieCfg.CSRFName {
			csrfCookie = c
			break
		}
	}
	require.NotNil(t, csrfCookie)

	createReq := httptest.NewRequest(http.MethodPost, "/api/v1/draw-presets", bytes.NewBufferString(`{"payload":{"mode":"single","rig":{"singleTrigger":"round","singleTriggerRound":1}}}`))
	createReq.AddCookie(csrfCookie)
	createReq.Header.Set(middleware.CSRFHeaderName, csrfBody.Data.Token)
	createRec := httptest.NewRecorder()
	router.ServeHTTP(createRec, createReq)
	require.Equal(t, http.StatusCreated, createRec.Code)

	var created struct {
		Data struct {
			Code string `json:"code"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(createRec.Body.Bytes(), &created))
	require.Len(t, created.Data.Code, domaindrawpreset.DefaultCodeLength)

	// 匿名公开读取短链成功
	getRec := httptest.NewRecorder()
	router.ServeHTTP(getRec, httptest.NewRequest(http.MethodGet, "/api/v1/draw-presets/"+created.Data.Code, nil))
	require.Equal(t, http.StatusOK, getRec.Code)
	assert.Contains(t, getRec.Body.String(), `"singleTrigger":"round"`)
}
