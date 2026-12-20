package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerAdminAnnouncementPaths 注册公告管理后台接口（/admin/announcements）。
// AnnouncementDTO 已在 paths_public.go 注册，此处复用。
func registerAdminAnnouncementPaths(t *openapi3.T) {
	registerSchema(t, "AdminAnnouncementRequest", openapi3.Schemas{
		"title":        reqStr("标题"),
		"content":      reqStr("内容"),
		"type":         strEnum("公告类型（severity 同义，前端读 severity）", "info", "warning", "success", "error"),
		"display":      strEnum("展示形态", "banner", "card", "article"),
		"is_active":    optBool("是否启用（仅更新生效）"),
		"start_time":   optStr("生效时间（RFC3339）"),
		"end_time":     optStr("失效时间（RFC3339）"),
		"sort_order":   optInt("排序权重"),
		"affects":      strArray("影响范围（功能模块枚举数组）"),
		"content_md":   optStr("Markdown 源（article 形态）"),
		"content_html": optStr("渲染后 HTML（article 形态）"),
		"cover_image":  optStr("封面图 URL（article 形态）"),
		"excerpt":      optStr("摘要（card/article 形态）"),
		"link_url":     optStr("可选链接：完整 http/https 地址或单斜线开头的站内路径；更新时不传保留，空串清除地址及文字"),
		"link_text":    optStr("可选链接文字；非空时必须有链接地址；更新时不传保留，空串清除文字"),
	}, "title", "content", "type")

	idResp := func(desc string) *openapi3.ResponseRef {
		return &openapi3.ResponseRef{Value: &openapi3.Response{
			Description: strPtr(desc),
			Content: openapi3.Content{
				"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
					Type: &openapi3.Types{openapi3.TypeObject},
					Properties: openapi3.Schemas{
						"data": {Value: &openapi3.Schema{
							Type:       &openapi3.Types{openapi3.TypeObject},
							Properties: openapi3.Schemas{"id": optInt32("新建公告 ID")},
						}},
						"meta": {Ref: "#/components/schemas/" + compMeta},
					},
				}}},
			},
		}}
	}

	// GET /admin/announcements
	registerSchema(t, "AnnouncementStateCountsDTO", openapi3.Schemas{
		"all":       optInt64("全部公告数"),
		"live":      optInt64("进行中：已启用且在生效时段内"),
		"scheduled": optInt64("计划中：已启用、开始时间在未来"),
		"ended":     optInt64("已结束：已启用、结束时间已过"),
		"inactive":  optInt64("未启用：启用开关关闭"),
	})

	get(t, "/admin/announcements", &openapi3.Operation{
		Tags:        []string{"公告管理"},
		Summary:     "公告列表",
		Description: "分页获取公告（含未启用），按 sort_order ASC, created_at DESC。需 announcement:view。未填开始时间视为立即、未填结束时间视为不限，起止含边界；每条带按请求时刻计算的 state。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			queryStrParam("state", "排期状态：live / scheduled / ended / inactive；省略为全部，其他值返回 400"),
			queryStrParam("keyword", "标题或正文子串（大小写不敏感）"),
			pageParam(), limitParam(100),
		},
		Responses: responses(
			200, dataArrayResponse("AnnouncementDTO", "公告列表", 200, true),
			400, errorResponse("state 取值无效"),
		),
	})

	get(t, "/admin/announcements/counts", &openapi3.Operation{
		Tags:        []string{"公告管理"},
		Summary:     "公告排期状态计数",
		Description: "按关键字统计各排期状态的公告数。需 announcement:view。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{queryStrParam("keyword", "标题或正文子串（大小写不敏感）")},
		Responses: responses(
			200, dataResponse("AnnouncementStateCountsDTO", "各状态数量", 200),
		),
	})

	post(t, "/admin/announcements", &openapi3.Operation{
		Tags:        []string{"公告管理"},
		Summary:     "创建公告",
		Description: "创建公告。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("AdminAnnouncementRequest", true, "公告信息"),
		Responses: responses(
			201, idResp("新建公告 ID"),
			400, errorResponse("请求参数错误"),
		),
	})

	get(t, "/admin/announcements/{id}", &openapi3.Operation{
		Tags:        []string{"公告管理"},
		Summary:     "公告详情",
		Description: "按 ID 获取公告。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathIntParam("id", "公告 ID")},
		Responses: responses(
			200, dataResponse("AnnouncementDTO", "公告详情", 200),
			404, errorResponse("公告不存在"),
		),
	})

	patch(t, "/admin/announcements/{id}", &openapi3.Operation{
		Tags:        []string{"公告管理"},
		Summary:     "更新公告",
		Description: "更新公告。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathIntParam("id", "公告 ID"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("AdminAnnouncementRequest", true, "待更新字段"),
		Responses: responses(
			200, messageResponse("公告已更新"),
			404, errorResponse("公告不存在"),
		),
	})

	del(t, "/admin/announcements/{id}", &openapi3.Operation{
		Tags:        []string{"公告管理"},
		Summary:     "删除公告",
		Description: "删除公告。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathIntParam("id", "公告 ID"), csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("公告已删除"),
			404, errorResponse("公告不存在"),
		),
	})
}
