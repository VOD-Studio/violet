package drawpreset

import (
	"bytes"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
)

func TestParseCode(t *testing.T) {
	code, err := ParseCode("  AbC129  ")
	require.NoError(t, err)
	assert.Equal(t, "abc129", code)

	for _, bad := range []string{"", "ab", "abc-12", "abc_12", strings.Repeat("a", 17), "../etc"} {
		_, err := ParseCode(bad)
		assert.True(t, shared.IsDomainError(err, shared.CodeBadRequest), "expected bad request for %q", bad)
	}
}

func TestNormalizePayload(t *testing.T) {
	out, err := NormalizePayload([]byte("  { \"mode\": \"single\", \"rig\": { \"singleTrigger\": \"round\" } } \n"))
	require.NoError(t, err)
	assert.Equal(t, `{"mode":"single","rig":{"singleTrigger":"round"}}`, string(out))

	for _, bad := range [][]byte{
		nil,
		[]byte("   "),
		[]byte(`["not-an-object"]`),
		[]byte(`"string"`),
		[]byte(`{"broken":`),
		bytes.Repeat([]byte("a"), MaxPayloadBytes+1),
	} {
		_, err := NormalizePayload(bad)
		assert.True(t, shared.IsDomainError(err, shared.CodeBadRequest))
	}
}

func TestGenerateCodeAndExpiry(t *testing.T) {
	code, err := GenerateCode(DefaultCodeLength)
	require.NoError(t, err)
	assert.Len(t, code, DefaultCodeLength)
	parsed, err := ParseCode(code)
	require.NoError(t, err)
	assert.Equal(t, code, parsed)

	now := time.Date(2026, 12, 19, 10, 0, 0, 0, time.UTC)
	preset, err := NewPreset(code, []byte(`{"mode":"single"}`), now, time.Hour)
	require.NoError(t, err)
	assert.False(t, preset.IsExpired(now.Add(59*time.Minute)))
	assert.True(t, preset.IsExpired(now.Add(time.Hour)))
	assert.True(t, preset.IsExpired(now.Add(2*time.Hour)))
}
