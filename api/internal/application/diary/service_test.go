package diary

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domaindiary "violet-api/internal/domain/diary"
	"violet-api/internal/domain/shared"
)

type memoryRepo struct {
	items []*domaindiary.Diary
}

func (m *memoryRepo) Create(_ context.Context, d *domaindiary.Diary) error {
	m.items = append(m.items, d)
	return nil
}

func (m *memoryRepo) FindByID(_ context.Context, id shared.ID) (*domaindiary.Diary, error) {
	for _, item := range m.items {
		if item.ID().Equal(id) {
			return item, nil
		}
	}
	return nil, domaindiary.ErrNotFound
}

func (m *memoryRepo) FindPublicPage(_ context.Context, cursor *domaindiary.Cursor, filter domaindiary.ListFilter, limit int) ([]*domaindiary.Diary, error) {
	rows := slices.Clone(m.items)
	slices.SortFunc(rows, func(a, b *domaindiary.Diary) int {
		if a.DiaryDate() != b.DiaryDate() {
			if a.DiaryDate() > b.DiaryDate() {
				return -1
			}
			return 1
		}
		if !a.CreatedAt().Equal(b.CreatedAt()) {
			if a.CreatedAt().After(b.CreatedAt()) {
				return -1
			}
			return 1
		}
		if a.ID().String() > b.ID().String() {
			return -1
		}
		if a.ID().String() < b.ID().String() {
			return 1
		}
		return 0
	})
	var out []*domaindiary.Diary
	for _, d := range rows {
		if filter.Mood != "" && d.Mood() != filter.Mood {
			continue
		}
		if cursor != nil {
			afterDate := d.DiaryDate() < cursor.DiaryDate
			sameDateEarlier := d.DiaryDate() == cursor.DiaryDate && d.CreatedAt().Before(cursor.CreatedAt)
			sameAllEarlierID := d.DiaryDate() == cursor.DiaryDate && d.CreatedAt().Equal(cursor.CreatedAt) && d.ID().String() < cursor.ID.String()
			if !afterDate && !sameDateEarlier && !sameAllEarlierID {
				continue
			}
		}
		out = append(out, d)
		if len(out) >= limit {
			break
		}
	}
	return out, nil
}

func (m *memoryRepo) Delete(_ context.Context, id shared.ID) error {
	for i, item := range m.items {
		if item.ID().Equal(id) {
			m.items = append(m.items[:i], m.items[i+1:]...)
			return nil
		}
	}
	return domaindiary.ErrNotFound
}

func TestDiaryServiceLifecycle(t *testing.T) {
	repo := &memoryRepo{}
	svc := NewService(repo, nil)
	svc.clock = func() time.Time {
		return time.Date(2026, 12, 31, 15, 30, 0, 0, time.UTC) // 上海时间 23:30
	}
	botID := shared.NewID().String()

	first, err := svc.Create(t.Context(), CreateInput{
		AuthorID:  botID,
		Title:     "跨年夜",
		ContentMD: "今天和大家聊得很开心，**晚安**。",
		Mood:      "开心",
		Images:    []string{"/uploads/mofu-1.png"},
	})
	require.NoError(t, err)
	assert.Equal(t, "2026-12-31", first.DiaryDate)
	assert.Contains(t, first.ContentHTML, "<strong>晚安</strong>")
	assert.Equal(t, "开心", first.Mood)

	second, err := svc.Create(t.Context(), CreateInput{
		AuthorID:  botID,
		DiaryDate: "2026-12-30",
		ContentMD: "昨天整理了一堆旧书。",
		Mood:      "平静",
	})
	require.NoError(t, err)

	// 分页游标读取
	page1, next, err := svc.ListPublic(t.Context(), ListQuery{Limit: 1})
	require.NoError(t, err)
	require.Len(t, page1, 1)
	assert.Equal(t, first.ID, page1[0].ID)
	require.NotEmpty(t, next)

	page2, next2, err := svc.ListPublic(t.Context(), ListQuery{Cursor: next, Limit: 1})
	require.NoError(t, err)
	require.Len(t, page2, 1)
	assert.Equal(t, second.ID, page2[0].ID)
	assert.Empty(t, next2)

	// 详情与删除
	got, err := svc.GetPublic(t.Context(), first.ID)
	require.NoError(t, err)
	assert.Equal(t, "跨年夜", got.Title)

	require.NoError(t, svc.Delete(t.Context(), first.ID))
	_, err = svc.GetPublic(t.Context(), first.ID)
	require.ErrorIs(t, err, domaindiary.ErrNotFound)

	// 非法月份参数拦截
	_, _, err = svc.ListPublic(t.Context(), ListQuery{Month: 12})
	require.Error(t, err)
}
