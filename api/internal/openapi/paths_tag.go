package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerTagPaths 注册标签接口。
func registerTagPaths(t *openapi3.T) {
	registerSchema(t, "TagDTO", openapi3.Schemas{
		"id":   optInt32("标签 ID"),
		"name": reqStr("标签名"),
		"slug": reqStr("URL slug"),
	})

	registerSchema(t, "CreateTagRequest", openapi3.Schemas{
		"name": reqStr("标签名"),
	}, "name")

	registerSchema(t, "UpdateTagRequest", openapi3.Schemas{
		"name": reqStr("标签名"),
	}, "name")

	// GET /tags（公开，非分页）
	get(t, "/tags", &openapi3.Operation{
		Tags:    []string{"标签"},
		Summary: "标签列表",
		Responses: responses(
			200, dataArrayResponse("TagDTO", "标签列表", 200, false),
		),
	})

	// POST /tags（管理员）
	post(t, "/tags", &openapi3.Operation{
		Tags:        []string{"标签"},
		Summary:     "创建标签",
		Description: "需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("CreateTagRequest", true, "标签名"),
		Responses: responses(
			201, dataResponse("TagDTO", "新建标签", 201),
			400, errorResponse("请求参数错误或标签名重复"),
		),
	})

	// PATCH /tags/{id}（需 tag:update 权限）
	patch(t, "/tags/{id}", &openapi3.Operation{
		Tags:        []string{"标签"},
		Summary:     "更新标签",
		Description: "需 tag:update 权限。slug 按 name 自动重算。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathIntParam("id", "标签 ID"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("UpdateTagRequest", true, "新标签名"),
		Responses: responses(
			200, dataResponse("TagDTO", "更新后的标签", 200),
			400, errorResponse("标签名不能为空"),
			404, errorResponse("标签不存在"),
		),
	})

	// DELETE /tags/{id}（管理员）
	del(t, "/tags/{id}", &openapi3.Operation{
		Tags:        []string{"标签"},
		Summary:     "删除标签",
		Description: "需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathIntParam("id", "标签 ID"), csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("标签已删除"),
			404, errorResponse("标签不存在"),
		),
	})
}

// registerAdminTagPaths 注册后台标签用量接口。
func registerAdminTagPaths(t *openapi3.T) {
	registerSchema(t, "TagUsageDTO", openapi3.Schemas{
		"id":                optInt32("标签 ID"),
		"name":              reqStr("标签名"),
		"slug":              reqStr("URL slug"),
		"post_count":        optInt64("关联的已发布且未删除文章数"),
		"note_count":        optInt64("关联的已发布手记数"),
		"topic_tweet_count": optInt64("话题文本与标签名（小写）相同的公开推文数；同名话题不是标签关联，改名不会改写推文"),
		"in_use":            optBool("是否至少关联一篇已发布文章或一则已发布手记"),
		"last_published_at": nullableStr("关联文章与手记中最近一次发布时间（RFC3339），无关联时为 null"),
	})
	registerSchema(t, "TagUsageCountsDTO", openapi3.Schemas{
		"all":    optInt64("全部标签数"),
		"in_use": optInt64("使用中标签数"),
		"idle":   optInt64("闲置标签数"),
	})

	get(t, "/admin/tags", &openapi3.Operation{
		Tags:        []string{"标签"},
		Summary:     "标签用量列表",
		Description: "需 tag:view。按 id 升序分页；文章与手记只统计已发布内容，与前台按标签筛选口径一致。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			queryStrParam("keyword", "名称或 slug 子串（大小写不敏感）"),
			queryStrParam("usage", "用量视图：all（默认）、in_use（有已发布文章或手记关联）、idle（关联数为零）"),
			pageParam(), limitParam(100),
		},
		Responses: responses(
			200, dataArrayResponse("TagUsageDTO", "标签用量", 200, true),
			401, errorResponse("未登录"),
			403, errorResponse("无权查看标签"),
		),
	})

	get(t, "/admin/tags/counts", &openapi3.Operation{
		Tags:        []string{"标签"},
		Summary:     "标签用量计数",
		Description: "需 tag:view。按关键字统计全部、使用中与闲置标签数。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{queryStrParam("keyword", "名称或 slug 子串（大小写不敏感）")},
		Responses: responses(
			200, dataResponse("TagUsageCountsDTO", "用量计数", 200),
			401, errorResponse("未登录"),
			403, errorResponse("无权查看标签"),
		),
	})
}
