package resume

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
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

func TestExtendedContentModelAndPrivacyMask(t *testing.T) {
	// 七套模板全部通过校验
	for _, tpl := range []string{"classic-mono", "editorial-split", "compact-ats", "airy-grid", "timeline", "soft-band", "serif-center"} {
		got, err := ValidateTemplateID(tpl)
		require.NoError(t, err)
		assert.Equal(t, tpl, got)
	}

	doc := Document{
		SchemaVersion: 1,
		Basics: Basics{
			Name:        "林间",
			EnglishName: "Lin Jian",
			Headline:    "后端工程师 · Go / PostgreSQL",
			Email:       "linjian@hey.com",
			Phone:       "138 0571 2046",
			Wechat:      "linjian_dev",
			Location:    "杭州",
			PersonalInfo: []KeyValueItem{
				{ID: "pi-1", Label: "籍贯", Value: "浙江绍兴"},
			},
			Intent: &JobIntent{
				Role:         "后端工程师",
				City:         "杭州",
				Salary:       "40–50k × 15",
				Availability: "一个月内",
				WorkType:     "全职",
			},
		},
		Sections: []Section{
			{
				ID:      "sec-exp",
				Type:    SectionExperience,
				Title:   "工作经历",
				Visible: true,
				Items: []SectionItem{
					{
						ID:          "co-1",
						Visible:     true,
						Title:       "云栖支付",
						PublicAlias: "某头部支付公司",
						OrgNote:     "金融科技 · 约 2,000 人",
						Roles: []ExperienceRole{
							{
								ID:        "r1",
								Title:     "高级后端工程师",
								StartDate: "2024.04",
								IsCurrent: true,
								EndDate:   "2026.01",
								Bullets: []Bullet{
									{ID: "b1", Kind: BulletRes, Text: "对账时延由 T+1 缩短到 **15 分钟**。"},
									{ID: "b2h", Kind: BulletHard, Text: "夜间批处理重跑耗时 6 小时。"},
									{ID: "b2s", Kind: BulletSol, Text: "改为 Kafka 事务流式对账。"},
									{ID: "b3", Kind: BulletDo, Text: "隐藏要点", Hidden: true},
								},
								SubProjects: []SubProject{
									{
										ID:    "sp1",
										Title: "实时对账看板",
										Bullets: []Bullet{
											{ID: "spb1", Kind: BulletDo, Text: "分钟级差错发现。"},
										},
									},
								},
							},
						},
						Links: []TypedLink{
							{ID: "lk1", Kind: LinkKindRepo, Label: "内部仓库", URL: "https://git.internal.example/pay", IsPrivate: true},
						},
					},
				},
			},
			{
				ID:      "sec-cert",
				Type:    SectionCertifications,
				Title:   "证书",
				Visible: true,
				Items:   []SectionItem{{ID: "c1", Visible: true, Title: "系统架构设计师"}},
			},
			{
				ID:      "sec-lang",
				Type:    SectionLanguages,
				Title:   "语言",
				Visible: true,
				Items:   []SectionItem{{ID: "l1", Visible: true, Title: "英语", Subtitle: "CET-6"}},
			},
		},
	}

	clean, err := doc.NormalizeAndValidate()
	require.NoError(t, err)
	assert.Empty(t, clean.Sections[0].Items[0].Roles[0].EndDate, "is_current=true 应清空职位 end_date")
	assert.NoError(t, clean.ValidateForPublish())

	// 服务端脱敏：隐藏微信、期望薪资、个人信息，启用雇主代称，隐藏 b2h（连带隐藏配对的 b2s），剥离私有仓库 URL
	masked := ApplyPrivacyMask(clean, PrivacyMask{
		HidePhone:        true,
		HideWechat:       true,
		HideSalary:       true,
		ShowPersonalInfo: false,
		AliasOrg:         true,
		HiddenBulletIDs:  []string{"b2h"},
	})
	assert.Empty(t, masked.Basics.Phone)
	assert.Empty(t, masked.Basics.Wechat)
	assert.Empty(t, masked.Basics.PersonalInfo)
	require.NotNil(t, masked.Basics.Intent)
	assert.Empty(t, masked.Basics.Intent.Salary)
	assert.Equal(t, "后端工程师", masked.Basics.Intent.Role)

	co := masked.Sections[0].Items[0]
	assert.Equal(t, "某头部支付公司", co.Title)
	assert.Empty(t, co.OrgNote)
	assert.Empty(t, co.PublicAlias)
	require.Len(t, co.Roles[0].Bullets, 1, "b2h、配对的 b2s 与自身 hidden 的 b3 均应裁剪")
	assert.Equal(t, "b1", co.Roles[0].Bullets[0].ID)
	assert.Empty(t, co.Links[0].URL, "私有链接不应泄露真实 URL")
}
