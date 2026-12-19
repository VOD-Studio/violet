package drawpreset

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

	appdrawpreset "violet-api/internal/application/drawpreset"
	domain "violet-api/internal/domain/drawpreset"
	"violet-api/internal/domain/shared"
)

type memRepo struct {
	items map[string]*domain.Preset
}

func (m *memRepo) Create(_ context.Context, preset *domain.Preset) error {
	if _, exists := m.items[preset.Code]; exists {
		return domain.ErrCodeConflict
	}
	cp := *preset
	m.items[preset.Code] = &cp
	return nil
}

func (m *memRepo) FindByCode(_ context.Context, code string) (*domain.Preset, error) {
	item, ok := m.items[code]
	if !ok {
		return nil, shared.NotFound("抽签预设")
	}
	cp := *item
	return &cp, nil
}

func (m *memRepo) DeleteExpired(_ context.Context, before time.Time) (int64, error) {
	var count int64
	for code, item := range m.items {
		if !before.Before(item.ExpiresAt) {
			delete(m.items, code)
			count++
		}
	}
	return count, nil
}

func TestHandlerCreateAndGet(t *testing.T) {
	repo := &memRepo{items: make(map[string]*domain.Preset)}
	h := NewHandler(appdrawpreset.NewService(repo))

	r := chi.NewRouter()
	r.Post("/admin/draw-presets", h.Create)
	r.Get("/draw-presets/{code}", h.Get)

	body := bytes.NewBufferString(`{"payload":{"mode":"single","rig":{"enabled":true,"singleTrigger":"round","singleTriggerRound":1}}}`)
	createRec := httptest.NewRecorder()
	r.ServeHTTP(createRec, httptest.NewRequest(http.MethodPost, "/admin/draw-presets", body))
	require.Equal(t, http.StatusCreated, createRec.Code)
	assert.Equal(t, "no-store", createRec.Header().Get("Cache-Control"))

	var created struct {
		Data struct {
			Code      string `json:"code"`
			ExpiresAt string `json:"expires_at"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(createRec.Body.Bytes(), &created))
	require.Len(t, created.Data.Code, domain.DefaultCodeLength)
	require.NotEmpty(t, created.Data.ExpiresAt)

	getRec := httptest.NewRecorder()
	r.ServeHTTP(getRec, httptest.NewRequest(http.MethodGet, "/draw-presets/"+created.Data.Code, nil))
	require.Equal(t, http.StatusOK, getRec.Code)
	assert.Equal(t, "no-store", getRec.Header().Get("Cache-Control"))
	assert.Contains(t, getRec.Body.String(), `"singleTrigger":"round"`)

	notFoundRec := httptest.NewRecorder()
	r.ServeHTTP(notFoundRec, httptest.NewRequest(http.MethodGet, "/draw-presets/unknown", nil))
	assert.Equal(t, http.StatusNotFound, notFoundRec.Code)

	badBodyRec := httptest.NewRecorder()
	r.ServeHTTP(badBodyRec, httptest.NewRequest(http.MethodPost, "/admin/draw-presets", bytes.NewBufferString(`{"payload":[1,2]}`)))
	assert.Equal(t, http.StatusBadRequest, badBodyRec.Code)
}
