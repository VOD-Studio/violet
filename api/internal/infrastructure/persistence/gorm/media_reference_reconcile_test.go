package gorm

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func TestBuildFileLookupIndex_DeduplicatesSameFileBasename(t *testing.T) {
	uniqueID := uuid.New()
	dupID1 := uuid.New()
	dupID2 := uuid.New()

	idx := buildFileLookupIndex([]model.File{
		{
			ID:           uniqueID,
			URL:          "/uploads/post/2026/01/01/Hero-Banner.webp",
			OriginalName: "hero-banner.webp",
		},
		{
			ID:           dupID1,
			URL:          "/uploads/post/2026/01/01/shared.webp",
			OriginalName: "shared.webp",
		},
		{
			ID:           dupID2,
			URL:          "/uploads/post/2026/02/01/other-name.webp",
			OriginalName: "shared.webp",
		},
	})

	// URL 与 OriginalName 命中同一文件 basename 时不应被误判为歧义。
	got := idx.matchCandidateBySuffix("/uploads/legacy/2025/hero-banner.webp")
	require.NotNil(t, got)
	assert.Equal(t, uniqueID, *got)

	// 不同文件共享同一 basename 时仍应判定为歧义，避免错误关联。
	assert.Nil(t, idx.matchCandidateBySuffix("/uploads/legacy/2025/shared.webp"))
	assert.Nil(t, idx.matchCandidateBySuffix(""))
	assert.Nil(t, idx.matchCandidateBySuffix("/"))
}
