package resume

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"

	"violet-api/internal/domain/shared"
)

func TestHashAndVerifySharePasscode_UnicodeBeyondBcrypt72Bytes(t *testing.T) {
	now := time.Now().UTC()
	resumeID := shared.NewID()
	ownerID := shared.NewID()

	// 25 个汉字（75 UTF-8 字节 > bcrypt 72 字节上限）与 64 个汉字上限都应正常哈希与校验。
	pass25 := strings.Repeat("简", 24) + "历"
	require.Greater(t, len(pass25), 72)

	link, err := NewShareLink(resumeID, ownerID, "中文访问码测试", pass25, DefaultPublicPrivacyMask(), true, nil, now)
	require.NoError(t, err)
	assert.True(t, link.HasPasscode())
	assert.True(t, link.VerifyPasscode(pass25))
	// 末尾 1 个字符（超过第 72 字节）不同时必须判定不匹配，证明没有发生 bcrypt 截断。
	assert.False(t, link.VerifyPasscode(strings.Repeat("简", 24)+"错"))

	pass64 := strings.Repeat("码", 63) + "终"
	require.Equal(t, 64, len([]rune(pass64)))
	require.Greater(t, len(pass64), 180)
	require.NoError(t, link.UpdateConfig(nil, nil, nil, nil, false, &pass64, false, now.Add(time.Second)))
	assert.True(t, link.VerifyPasscode(pass64))
	assert.False(t, link.VerifyPasscode(strings.Repeat("码", 63)+"差"))

	// 超过 64 个字符或不足 4 个字符仍应返回校验错误。
	_, err = HashSharePasscode(strings.Repeat("码", 65))
	assert.Error(t, err)
	_, err = HashSharePasscode("短码一")
	assert.Error(t, err)
}

func TestVerifySharePasscode_LegacyRawBcryptCompatible(t *testing.T) {
	now := time.Now().UTC()
	legacyHash, err := bcrypt.GenerateFromPassword([]byte("HR2026"), bcrypt.MinCost)
	require.NoError(t, err)

	link := ReconstituteShareLink(
		shared.NewID(), shared.NewID(), shared.NewID(),
		"legacy-token-1234567890", "旧版哈希", string(legacyHash),
		DefaultPublicPrivacyMask(), true, nil, nil, 0, 0, nil, now, now,
	)
	assert.True(t, link.VerifyPasscode("HR2026"))
	assert.False(t, link.VerifyPasscode("WRONG"))
	assert.False(t, link.VerifyPasscode(strings.Repeat("汉", 30)))
}
