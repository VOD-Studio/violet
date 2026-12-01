package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerAdminStatsPaths 注册后台统计接口（/admin/stats）。
func registerAdminStatsPaths(t *openapi3.T) {
	// PostSummary：统计内的文章摘要
	registerSchema(t, "PostSummary", openapi3.Schemas{
		"id":           reqStr("文章 ID（UUID）"),
		"title":        reqStr("标题"),
		"slug":         reqStr("slug"),
		"status":       optStr("状态（popular 列表不填充）"),
		"view_count":   optInt("浏览数"),
		"published_at": optStr("发布时间（RFC3339，可空）"),
	})

	registerSchema(t, "DashboardStats", openapi3.Schemas{
		"total_posts":      optInt64("文章总数"),
		"total_comments":   optInt64("评论总数"),
		"pending_comments": optInt64("待审核评论数"),
		"total_views":      optInt64("总浏览量"),
		"total_users":      optInt64("用户总数"),
		"recent_posts":     refArray("最近文章", "PostSummary"),
		"popular_posts":    refArray("热门文章", "PostSummary"),
	})

	registerSchema(t, "ViewPoint", openapi3.Schemas{
		"label": reqStr("时间标签（YYYY-MM-DD 或 YYYY-MM）"),
		"count": optInt64("浏览量"),
	})

	registerSchema(t, "ViewTrends", openapi3.Schemas{
		"daily":   refArray("近 30 天每日浏览量", "ViewPoint"),
		"monthly": refArray("近 12 个月每月浏览量", "ViewPoint"),
	})

	// ---- GET /admin/stats ----
	get(t, "/admin/stats", &openapi3.Operation{
		Tags:        []string{"统计"},
		Summary:     "仪表盘总览统计",
		Description: "返回仪表盘总览统计数据。需管理员权限。",
		Security:    securityAdmin(),
		Responses: responses(
			200, dataResponse("DashboardStats", "总览统计", 200),
		),
	})

	// ---- GET /admin/stats/views ----
	get(t, "/admin/stats/views", &openapi3.Operation{
		Tags:        []string{"统计"},
		Summary:     "浏览量趋势",
		Description: "返回近 30 天每日与近 12 个月每月的浏览量趋势。需管理员权限。",
		Security:    securityAdmin(),
		Responses: responses(
			200, dataResponse("ViewTrends", "浏览量趋势", 200),
		),
	})

	registerSchema(t, "NavigationDraft", openapi3.Schemas{
		"id": reqStr("文章 ID（UUID）"), "title": reqStr("可编辑草稿的标题"),
	}, "id", "title")
	registerSchema(t, "NavigationPending", openapi3.Schemas{
		"content":     optInt64("有权查看的抓取异常订阅数"),
		"interaction": optInt64("有权查看的待审评论与待审友链申请之和"),
	})
	registerSchema(t, "NavigationStats", openapi3.Schemas{
		"counts": {Value: &openapi3.Schema{
			Type:                 &openapi3.Types{openapi3.TypeObject},
			Description:          "本分区可见指标。栏目键为站点 /admin/... 路由；概览另含 today_views 与有权查看的待办来源。",
			AdditionalProperties: openapi3.AdditionalProperties{Schema: optInt64("实际计数")},
		}},
		"pending": optRef("所有分区共用的待办角标；无权限的分区键省略", "NavigationPending"),
		"draft":   optRef("仅内容分区；本人优先，没有可编辑草稿则省略", "NavigationDraft"),
	}, "counts", "pending")
	section := queryStrParam("section", "当前侧栏面板")
	section.Value.Required = true
	section.Value.Schema.Value.Enum = []any{"overview", "content", "interaction", "resources", "management"}
	get(t, "/admin/stats/navigation", &openapi3.Operation{
		Tags:        []string{"统计"},
		Summary:     "读取当前后台导航分区与待办角标",
		Description: "需 admin:access；仅从会话角色和操作者身份决定各项可见范围，不接收客户端权限。无权与零条记录不同；查询失败不返回零值。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{section},
		Responses: responses(
			200, dataResponse("NavigationStats", "导航分区统计", 200),
			400, errorResponse("缺少或不支持的分区"),
			401, errorResponse("缺少会话或会话失效"),
			403, errorResponse("无后台访问权限"),
			500, errorResponse("查询导航统计失败"),
		),
	})
}
