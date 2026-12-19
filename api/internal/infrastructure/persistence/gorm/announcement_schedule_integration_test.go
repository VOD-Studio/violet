package gorm

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/announcement"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// SQL 谓词与 Announcement.ScheduleState 必须逐条一致，含边界与开关优先。
func TestAnnouncementRepositoryIntegration_ScheduleState(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	past, future := now.Add(-time.Hour), now.Add(time.Hour)
	rows := []model.Announcement{
		{Title: "立即不限", Content: "横幅正文", IsActive: true},
		{Title: "恰好开始", Content: "x", IsActive: true, StartTime: &now, EndTime: &future},
		{Title: "恰好结束", Content: "x", IsActive: true, StartTime: &past, EndTime: &now},
		{Title: "未来", Content: "x", IsActive: true, StartTime: &future},
		{Title: "过期", Content: "x", IsActive: true, EndTime: &past},
		{Title: "停用中", Content: "横幅", IsActive: true},
	}
	for i := range rows {
		rows[i].Type, rows[i].Display, rows[i].SortOrder = "info", "banner", i
		require.NoError(t, db.Create(&rows[i]).Error)
	}
	// gorm 对 default:true 的 bool 零值不写入，停用单独更新
	require.NoError(t, db.Model(&model.Announcement{}).Where("id = ?", rows[5].ID).Update("is_active", false).Error)

	repo := NewAnnouncementRepository(db)
	titles := func(state, keyword string) []string {
		page, err := repo.FindFilteredPage(ctx, announcement.ListFilter{State: state, Keyword: keyword, Now: now}, domainshared.PageQuery{Page: 1, Limit: 20})
		require.NoError(t, err)
		out := make([]string, 0, len(page.Items))
		for _, a := range page.Items {
			assert.Equal(t, state, a.ScheduleState(now), a.Title())
			out = append(out, a.Title())
		}
		return out
	}
	assert.Equal(t, []string{"立即不限", "恰好开始", "恰好结束"}, titles(announcement.StateLive, ""))
	assert.Equal(t, []string{"未来"}, titles(announcement.StateScheduled, ""))
	assert.Equal(t, []string{"过期"}, titles(announcement.StateEnded, ""))
	assert.Equal(t, []string{"停用中"}, titles(announcement.StateInactive, ""))

	all, err := repo.FindFilteredPage(ctx, announcement.ListFilter{Keyword: "横幅", Now: now}, domainshared.PageQuery{Page: 1, Limit: 20})
	require.NoError(t, err)
	assert.Equal(t, int64(2), all.Total)

	counts, err := repo.CountByState(ctx, "", now)
	require.NoError(t, err)
	assert.Equal(t, announcement.StateCounts{All: 6, Live: 3, Scheduled: 1, Ended: 1, Inactive: 1}, counts)
	counts, err = repo.CountByState(ctx, "横幅", now)
	require.NoError(t, err)
	assert.Equal(t, announcement.StateCounts{All: 2, Live: 1, Inactive: 1}, counts)

	// 文章型公告正文只在 content_md，关键字同样要能搜到并计数。
	article := model.Announcement{Title: "长公告", Content: "", ContentMD: "维护窗口说明", ContentHTML: "<p>维护窗口说明</p>", IsActive: true, Type: "info", Display: "article"}
	require.NoError(t, db.Create(&article).Error)
	assert.Equal(t, []string{"长公告"}, titles(announcement.StateLive, "维护窗口"))
	counts, err = repo.CountByState(ctx, "维护窗口", now)
	require.NoError(t, err)
	assert.Equal(t, announcement.StateCounts{All: 1, Live: 1}, counts)

	// 编辑器只存 HTML 的文章型公告，content_md 为空也要能搜到。
	htmlOnly := model.Announcement{Title: "停机通知", Content: "", ContentHTML: "<p>数据库迁移安排</p>", IsActive: true, Type: "info", Display: "article"}
	require.NoError(t, db.Create(&htmlOnly).Error)
	assert.Equal(t, []string{"停机通知"}, titles(announcement.StateLive, "迁移安排"))
	counts, err = repo.CountByState(ctx, "迁移安排", now)
	require.NoError(t, err)
	assert.Equal(t, announcement.StateCounts{All: 1, Live: 1}, counts)

	active, err := repo.FindActive(ctx)
	require.NoError(t, err)
	assert.NotEmpty(t, active, "前台生效规则未受影响")
}
