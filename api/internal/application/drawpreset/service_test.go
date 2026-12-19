package drawpreset

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domain "violet-api/internal/domain/drawpreset"
	"violet-api/internal/domain/shared"
)

type stubRepo struct {
	items map[string]*domain.Preset
}

func newStubRepo() *stubRepo {
	return &stubRepo{items: make(map[string]*domain.Preset)}
}

func (r *stubRepo) Create(_ context.Context, preset *domain.Preset) error {
	if _, exists := r.items[preset.Code]; exists {
		return domain.ErrCodeConflict
	}
	cp := *preset
	cp.Payload = append([]byte(nil), preset.Payload...)
	r.items[preset.Code] = &cp
	return nil
}

func (r *stubRepo) FindByCode(_ context.Context, code string) (*domain.Preset, error) {
	item, ok := r.items[code]
	if !ok {
		return nil, shared.NotFound("抽签预设")
	}
	cp := *item
	cp.Payload = append([]byte(nil), item.Payload...)
	return &cp, nil
}

func (r *stubRepo) DeleteExpired(_ context.Context, before time.Time) (int64, error) {
	var count int64
	for code, item := range r.items {
		if !before.Before(item.ExpiresAt) {
			delete(r.items, code)
			count++
		}
	}
	return count, nil
}

func TestServiceCreateRetriesOnCodeCollisionAndReadsBack(t *testing.T) {
	repo := newStubRepo()
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	existing, err := domain.NewPreset("dup123", []byte(`{"mode":"single"}`), now, time.Hour)
	require.NoError(t, err)
	require.NoError(t, repo.Create(context.Background(), existing))

	svc := NewService(repo)
	svc.now = func() time.Time { return now }
	codes := []string{"dup123", "k8m2x9"}
	idx := 0
	svc.genCode = func() (string, error) {
		c := codes[idx]
		idx++
		return c, nil
	}

	payload := []byte(`{"mode":"single","rig":{"enabled":true,"singleTrigger":"round","singleTriggerRound":1}}`)
	created, err := svc.Create(context.Background(), payload)
	require.NoError(t, err)
	assert.Equal(t, "k8m2x9", created.Code)
	assert.Equal(t, now.Add(domain.DefaultTTL), created.ExpiresAt)

	got, err := svc.Get(context.Background(), "K8M2X9")
	require.NoError(t, err)
	assert.Equal(t, "k8m2x9", got.Code)
	assert.JSONEq(t, string(payload), string(got.Payload))
}

func TestServiceGetHidesInvalidAndExpiredCodesAsNotFound(t *testing.T) {
	repo := newStubRepo()
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	expired, err := domain.NewPreset("old999", []byte(`{"mode":"single"}`), now.Add(-2*time.Hour), time.Hour)
	require.NoError(t, err)
	require.NoError(t, repo.Create(context.Background(), expired))

	svc := NewService(repo)
	svc.now = func() time.Time { return now }

	_, err = svc.Get(context.Background(), "bad-code!")
	assert.True(t, shared.IsDomainError(err, shared.CodeNotFound))

	_, err = svc.Get(context.Background(), "missing")
	assert.True(t, shared.IsDomainError(err, shared.CodeNotFound))

	_, err = svc.Get(context.Background(), "old999")
	assert.True(t, shared.IsDomainError(err, shared.CodeNotFound))
}
