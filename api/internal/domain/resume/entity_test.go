package resume

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"blog-api/internal/domain/shared"
)

func TestDocumentValidationAndSafeMarkdown(t *testing.T) {
	t.Run("accepts valid structured document and normalizes whitespace", func(t *testing.T) {
		doc := Document{
			SchemaVersion: 1,
			Basics: Basics{
				Name:      "  张三  ",
				Headline:  "全栈工程师",
				Email:     "zhangsan@example.com",
				Phone:     "13800001111",
				AvatarURL: "/uploads/avatars/a.png",
				Website:   "https://example.com",
				Links: []Link{
					{Label: "GitHub", URL: "https://github.com/zhangsan"},
				},
				SummaryMD: "擅长 **Go** 与 `TypeScript`，主页见 [博客](https://example.com)。",
			},
			Sections: []Section{
				{
					ID:      "exp",
					Type:    SectionExperience,
					Title:   "工作经历",
					Visible: true,
					Items: []SectionItem{
						{
							ID:            "exp-1",
							Visible:       true,
							Title:         "示例公司",
							Subtitle:      "高级工程师",
							StartDate:     "2023-01",
							EndDate:       "2026-01",
							IsCurrent:     true,
							DescriptionMD: "- 架构重构\n- 性能优化",
							Tags:          []string{"Go", "  ", "React"},
						},
					},
				},
			},
		}

		clean, err := doc.NormalizeAndValidate()
		require.NoError(t, err)
		assert.Equal(t, "张三", clean.Basics.Name)
		assert.Equal(t, "", clean.Sections[0].Items[0].EndDate, "is_current=true 应清空 end_date")
		assert.Equal(t, []string{"Go", "React"}, clean.Sections[0].Items[0].Tags)
		assert.NoError(t, clean.ValidateForPublish())
	})

	t.Run("rejects unsafe html, external images, tables and javascript links", func(t *testing.T) {
		cases := []struct {
			name string
			md   string
		}{
			{"raw script tag", "hello <script>alert(1)</script>"},
			{"raw div tag", "<div>hi</div>"},
			{"markdown image", "![avatar](https://evil.com/x.png)"},
			{"markdown table", "| a | b |\n| --- | --- |\n| 1 | 2 |"},
			{"javascript link", "[click](javascript:alert(1))"},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				doc := DefaultDocument("zh-CN")
				doc.Basics.SummaryMD = tc.md
				_, err := doc.NormalizeAndValidate()
				require.Error(t, err)
			})
		}
	})

	t.Run("rejects external avatar url to prevent SSRF", func(t *testing.T) {
		doc := DefaultDocument("zh-CN")
		doc.Basics.AvatarURL = "https://evil.internal/avatar.png"
		_, err := doc.NormalizeAndValidate()
		require.Error(t, err)
	})

	t.Run("rejects publishing empty resume", func(t *testing.T) {
		doc := DefaultDocument("zh-CN")
		require.Error(t, doc.ValidateForPublish())

		doc.Basics.Name = "张三"
		require.Error(t, doc.ValidateForPublish(), "只有姓名没有简介或条目不允许发布")
	})
}

func TestApplyPrivacyMask(t *testing.T) {
	doc := Document{
		SchemaVersion: 1,
		Basics: Basics{
			Name:      "李四",
			Email:     "lisi@example.com",
			Phone:     "13900002222",
			Location:  "上海",
			AvatarURL: "/uploads/avatar.webp",
		},
		Sections: []Section{
			{
				ID:      "sec-exp",
				Type:    SectionExperience,
				Title:   "工作经历",
				Visible: true,
				Items: []SectionItem{
					{ID: "i1", Visible: true, Title: "公开经历"},
					{ID: "i2", Visible: false, Title: "隐藏经历"},
				},
			},
			{
				ID:      "sec-secret",
				Type:    SectionCustom,
				Title:   "内部备注",
				Visible: true,
				Items: []SectionItem{
					{ID: "s1", Visible: true, Title: "仅发特定 HR"},
				},
			},
		},
	}

	masked := ApplyPrivacyMask(doc, PrivacyMask{
		HidePhone:        true,
		HideEmail:        true,
		HideLocation:     false,
		HideAvatar:       true,
		HiddenSectionIDs: []string{"sec-secret"},
	})

	assert.Equal(t, "李四", masked.Basics.Name)
	assert.Empty(t, masked.Basics.Phone)
	assert.Empty(t, masked.Basics.Email)
	assert.Equal(t, "上海", masked.Basics.Location)
	assert.Empty(t, masked.Basics.AvatarURL)
	require.Len(t, masked.Sections, 1)
	assert.Equal(t, "sec-exp", masked.Sections[0].ID)
	require.Len(t, masked.Sections[0].Items, 1)
	assert.Equal(t, "i1", masked.Sections[0].Items[0].ID)
}

func TestResumeLifecycleInvariants(t *testing.T) {
	now := time.Now().UTC()
	ownerID := shared.NewID()

	r, err := NewResume(ownerID, "前端全栈简历", "zh-CN", "classic-mono", nil, nil, now)
	require.NoError(t, err)
	assert.Equal(t, int64(1), r.Version())
	assert.True(t, r.PublicPrivacyMask().HidePhone, "默认公开脱敏应隐藏手机号")
	assert.False(t, r.IsPublished())

	// 未发布不能设为主简历
	err = r.SetPrimaryPublic(true, nil, nil, now)
	assert.ErrorIs(t, err, ErrNotPublished)

	// 编辑工作稿并发布
	doc := DefaultDocument("zh-CN")
	doc.Basics.Name = "王五"
	doc.Basics.Phone = "13700003333"
	doc.Basics.SummaryMD = "8 年后端架构经验。"
	require.NoError(t, r.SaveDraft("后端架构简历", "zh-CN", "classic-mono", DefaultThemeConfig(), doc, now.Add(time.Minute)))
	assert.Equal(t, int64(2), r.Version())

	rev, err := r.Publish(1, "首版上线", now.Add(2*time.Minute))
	require.NoError(t, err)
	assert.Equal(t, 1, rev.RevisionNo())
	assert.True(t, r.IsPublished())
	assert.False(t, r.HasUnpublishedChanges())

	// 设为公开主简历并验证公开视图脱敏
	require.NoError(t, r.SetPrimaryPublic(true, nil, nil, now.Add(3*time.Minute)))
	assert.True(t, r.IsPrimaryPublic())
	pubView := r.PublicView()
	require.NotNil(t, pubView)
	assert.Empty(t, pubView.Basics.Phone, "默认脱敏应隐藏手机号")

	// 再次改工作稿不影响已发布快照
	doc.Basics.SummaryMD = "修改中的半成品"
	require.NoError(t, r.SaveDraft("后端架构简历", "zh-CN", "classic-mono", DefaultThemeConfig(), doc, now.Add(4*time.Minute)))
	assert.True(t, r.HasUnpublishedChanges())
	assert.Equal(t, "8 年后端架构经验。", r.PublishedDoc().Basics.SummaryMD)

	// 管理员下架清除发布态与主简历标记并产生审计事件
	require.NoError(t, r.UnpublishByAdmin("含违规广告内容", now.Add(5*time.Minute)))
	assert.False(t, r.IsPublished())
	assert.False(t, r.IsPrimaryPublic())
	events := r.PullEvents()
	require.Len(t, events, 1)
	assert.Equal(t, "resume.unpublished_by_admin", events[0].EventName())
}
