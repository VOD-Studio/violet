package diary

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
)

func TestNewDiaryValidation(t *testing.T) {
	now := time.Date(2026, 12, 31, 14, 0, 0, 0, time.UTC)
	id, author := shared.NewID(), shared.NewID()

	d, err := NewDiary(id, author, "2026-12-31", " 岁末记 ", " 今天聊了很多 ", "<p>今天聊了很多</p>", " 开心 ", []string{"/uploads/a.png", " "}, now)
	require.NoError(t, err)
	assert.Equal(t, "2026-12-31", d.DiaryDate())
	assert.Equal(t, "岁末记", d.Title())
	assert.Equal(t, "今天聊了很多", d.ContentMD())
	assert.Equal(t, "开心", d.Mood())
	assert.Equal(t, []string{"/uploads/a.png"}, d.Images())

	_, err = NewDiary(id, author, "2026-02-30", "", "正文", "<p>正文</p>", "", nil, now)
	require.Error(t, err, "非法公历日期必须拒绝")

	_, err = NewDiary(id, author, "2026-12-31", strings.Repeat("字", MaxTitleRunes+1), "正文", "<p>正文</p>", "", nil, now)
	require.Error(t, err)

	_, err = NewDiary(id, author, "2026-12-31", "", "   ", "", "", nil, now)
	require.Error(t, err)

	_, err = NewDiary(id, author, "2026-12-31", "", "正文", "<p>正文</p>", strings.Repeat("心", MaxMoodRunes+1), nil, now)
	require.Error(t, err)

	_, err = NewDiary(id, author, "2026-12-31", "", "正文", "<p>正文</p>", "", []string{"1", "2", "3", "4", "5"}, now)
	require.Error(t, err)
}
