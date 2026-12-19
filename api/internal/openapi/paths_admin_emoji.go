package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerAdminEmojiPaths 注册表情后台管理接口（/admin/emojis/*）。
// EmojiGroupDTO/EmojiDTO 已在 paths_public.go 注册，此处复用。
func registerAdminEmojiPaths(t *openapi3.T) {
	registerSchema(t, "CreateEmojiGroupRequest", openapi3.Schemas{
		"name":       reqStr("分组名称"),
		"source":     optStr("来源（缺省 system）"),
		"cover_url":  optStr("分组封面图 URL"),
		"sort_order": optInt("排序权重"),
		"is_enabled": optBool("是否启用（缺省 true）"),
		"type":       optInt("分组类型：1=文字（颜文字组）2=图片（缺省 2）"),
		"meta":       optRef("分组元数据（size 默认尺寸，1=小 2=大）", "EmojiMetaDTO"),
	}, "name")

	registerSchema(t, "UpdateEmojiGroupRequest", openapi3.Schemas{
		"name":       optStr("分组名称"),
		"source":     optStr("来源"),
		"cover_url":  optStr("分组封面图 URL"),
		"sort_order": optInt("排序权重"),
		"is_enabled": optBool("是否启用"),
		"type":       optInt("分组类型：1=文字（颜文字组）2=图片"),
		"meta":       optRef("分组元数据；其中 size 不在这里修改（沿用分组当前档位），改尺寸用 PUT /admin/emojis/groups/{id}/size", "EmojiMetaDTO"),
	})

	registerSchema(t, "BatchEmojiGroupStatusRequest", openapi3.Schemas{
		"ids":        intArray("分组 ID 列表（int32）"),
		"is_enabled": optBool("是否启用"),
	}, "ids")

	registerSchema(t, "CreateEmojiRequest", openapi3.Schemas{
		"name":         reqStr("表情名称"),
		"url":          optStr("表情图片 URL"),
		"text_content": optStr("文字内容"),
		"gif_url":      optStr("GIF 动图 URL"),
		"source_url":   optStr("来源 URL"),
		"sort_order":   optInt("排序权重"),
		"meta":         optRef("表情元数据（alias/size/type）", "EmojiMetaDTO"),
	}, "name")

	registerSchema(t, "UpdateEmojiRequest", openapi3.Schemas{
		"name":         optStr("表情名称（短码）。创建后不能修改，只能传原值或省略"),
		"url":          optStr("表情图片 URL"),
		"text_content": optStr("文字内容"),
		"gif_url":      optStr("GIF 动图 URL"),
		"source_url":   optStr("来源 URL"),
		"sort_order":   optInt("排序权重"),
		"meta":         optRef("表情元数据（alias/size/type）", "EmojiMetaDTO"),
	})

	// EmojiUploadResult schema 已随 POST /uploads/emoji 端点迁移至 paths_media.go

	affectedResp := func(desc string) *openapi3.ResponseRef {
		return &openapi3.ResponseRef{Value: &openapi3.Response{
			Description: strPtr(desc),
			Content: openapi3.Content{
				"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
					Type: &openapi3.Types{openapi3.TypeObject},
					Properties: openapi3.Schemas{
						"data": {Value: &openapi3.Schema{
							Type:       &openapi3.Types{openapi3.TypeObject},
							Properties: openapi3.Schemas{"affected": optInt64("受影响数量")},
						}},
						"meta": {Ref: "#/components/schemas/" + compMeta},
					},
				}}},
			},
		}}
	}

	// ---- 分组管理 ----
	get(t, "/admin/emojis/groups", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "所有分组（含未启用）",
		Description: "获取所有表情分组（含禁用）。需管理员权限。",
		Security:    securityAdmin(),
		Responses: responses(
			200, dataArrayResponse("EmojiGroupDTO", "表情分组列表", 200, false),
		),
	})

	post(t, "/admin/emojis/groups", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "创建分组",
		Description: "创建表情分组。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("CreateEmojiGroupRequest", true, "分组信息"),
		Responses: responses(
			200, &openapi3.ResponseRef{Value: &openapi3.Response{
				Description: strPtr("新建分组 ID"),
				Content: openapi3.Content{
					"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
						Type: &openapi3.Types{openapi3.TypeObject},
						Properties: openapi3.Schemas{
							"data": {Value: &openapi3.Schema{
								Type:       &openapi3.Types{openapi3.TypeObject},
								Properties: openapi3.Schemas{"id": optInt32("新建分组 ID")},
							}},
							"meta": {Ref: "#/components/schemas/" + compMeta},
						},
					}}},
				},
			}},
			400, errorResponse("请求参数错误"),
		),
	})

	patch(t, "/admin/emojis/groups/batch-status", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "批量启用/禁用分组",
		Description: "批量修改分组启用状态。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("BatchEmojiGroupStatusRequest", true, "分组 ID 列表与目标状态"),
		Responses: responses(
			200, affectedResp("批量更新结果"),
		),
	})

	patch(t, "/admin/emojis/groups/{id}", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "更新分组",
		Description: "更新表情分组。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathIntParam("id", "分组 ID"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("UpdateEmojiGroupRequest", true, "待更新字段"),
		Responses: responses(
			200, messageResponse("分组已更新"),
			404, errorResponse("分组不存在"),
		),
	})

	registerSchema(t, "SetEmojiGroupSizeRequest", openapi3.Schemas{
		"size": optInt("尺寸档位：1=小表情（行内 20px），2=贴纸（单发 120px）"),
	}, "size")
	put(t, "/admin/emojis/groups/{id}/size", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "切换分组尺寸",
		Description: "把分组切换为小表情或贴纸，并同步到组内每个图片表情；颜文字不受影响。需 emoji:manage-group 权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathIntParam("id", "分组 ID"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("SetEmojiGroupSizeRequest", true, "目标尺寸"),
		Responses: responses(
			200, messageResponse("尺寸已更新"),
			400, errorResponse("尺寸取值无效"),
			404, errorResponse("分组不存在"),
		),
	})

	del(t, "/admin/emojis/groups/{id}", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "删除分组",
		Description: "删除表情分组。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathIntParam("id", "分组 ID"), csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("分组已删除"),
			404, errorResponse("分组不存在"),
		),
	})

	// ---- 分组内表情 ----
	get(t, "/admin/emojis/groups/{id}/emojis", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "分组内表情列表",
		Description: "获取指定分组内的表情。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathIntParam("id", "分组 ID")},
		Responses: responses(
			200, dataArrayResponse("EmojiDTO", "表情列表", 200, false),
			404, errorResponse("分组不存在"),
		),
	})

	post(t, "/admin/emojis/groups/{id}/emojis", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "在分组内创建表情",
		Description: "在指定分组内创建表情。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathIntParam("id", "分组 ID"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("CreateEmojiRequest", true, "表情信息"),
		Responses: responses(
			200, &openapi3.ResponseRef{Value: &openapi3.Response{
				Description: strPtr("新建表情 ID"),
				Content: openapi3.Content{
					"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
						Type: &openapi3.Types{openapi3.TypeObject},
						Properties: openapi3.Schemas{
							"data": {Value: &openapi3.Schema{
								Type:       &openapi3.Types{openapi3.TypeObject},
								Properties: openapi3.Schemas{"id": optInt32("新建表情 ID")},
							}},
							"meta": {Ref: "#/components/schemas/" + compMeta},
						},
					}}},
				},
			}},
			400, errorResponse("请求参数错误"),
		),
	})

	// ---- 单个表情 ----
	// 表情图片上传已收敛到 POST /uploads/emoji（见 paths_media.go）

	patch(t, "/admin/emojis/{id}", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "更新表情",
		Description: "更新单个表情。名称即正文里的 [name] 短码，已写进历史内容，创建后不能修改（传入不同名称返回 400）。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathIntParam("id", "表情 ID"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("UpdateEmojiRequest", true, "待更新字段"),
		Responses: responses(
			200, messageResponse("表情已更新"),
			400, errorResponse("尝试修改表情短码"),
			404, errorResponse("表情不存在"),
		),
	})

	del(t, "/admin/emojis/{id}", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "删除表情",
		Description: "删除单个表情。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathIntParam("id", "表情 ID"), csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("表情已删除"),
			404, errorResponse("表情不存在"),
		),
	})

	// ---- 用户自定义表情 ----
	registerSchema(t, "AdminCustomEmojiOwnerDTO", openapi3.Schemas{
		"id":           reqStr("上传者用户 ID"),
		"username":     reqStr("上传者用户名"),
		"display_name": optStr("上传者展示名"),
		"avatar_url":   optStr("上传者头像 URL"),
	})
	registerSchema(t, "AdminCustomEmojiDTO", openapi3.Schemas{
		"id":         reqStr("自定义表情 ID"),
		"name":       reqStr("表情展示名"),
		"url":        reqStr("图片 URL"),
		"owner":      optRef("上传者", "AdminCustomEmojiOwnerDTO"),
		"created_at": reqStr("创建时间（RFC3339）"),
	})

	get(t, "/admin/emojis/custom", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "用户自定义表情列表",
		Description: "分页列出全站用户上传的自定义表情（未软删除），按创建时间倒序。需 customemoji:manage 权限。下架走 DELETE /custom-emojis/{id}。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pageParam(), limitParam(100),
			queryStrParam("keyword", "关键词（表情名/上传者用户名/展示名，模糊匹配）"),
		},
		Responses: responses(
			200, dataArrayResponse("AdminCustomEmojiDTO", "用户自定义表情列表", 200, true),
		),
	})

	// ---- B站表情种子抓取 ----

	registerSchema(t, "BilibiliCookieResponse", openapi3.Schemas{
		"cookie": reqStr("当前生效的 B站 Cookie（启动期 env 配置，供弹窗预填）"),
	})

	registerSchema(t, "BilibiliRefetchRequest", openapi3.Schemas{
		"cookie": optStr("覆盖 env 配置的 B站 Cookie（缺省=用 env）"),
	})

	registerSchema(t, "BilibiliRefetchStatus", openapi3.Schemas{
		"state":        strEnum("任务状态", "running", "done", "failed", "idle"),
		"started_at":   optStr("开始时间（RFC3339）"),
		"finished_at":  optStr("结束时间（RFC3339）"),
		"groups_done":  optInt("已完成分组数"),
		"groups_total": optInt("总分组数"),
		"error":        optStr("失败原因（成功时缺省）"),
	})

	get(t, "/admin/emojis/bilibili/cookie", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "读取 B站种子 Cookie",
		Description: "需 emoji:refetch 权限。",
		Security:    securityAdmin(),
		Responses: responses(
			200, dataResponse("BilibiliCookieResponse", "当前 Cookie", 200),
		),
	})

	post(t, "/admin/emojis/bilibili/refetch", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "触发 B站表情重抓",
		Description: "需 emoji:refetch 权限。异步执行；已在运行时 409。响应 202，" +
			"data 为 RefetchStatus 形态（进度经 /refetch/status 轮询）。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("BilibiliRefetchRequest", true, "Cookie 覆盖"),
		Responses: responses(
			202, dataResponse("BilibiliRefetchStatus", "任务受理（含初始进度）", 202),
			409, errorResponse("已有任务在运行"),
		),
	})

	get(t, "/admin/emojis/bilibili/refetch/status", &openapi3.Operation{
		Tags:        []string{"表情管理"},
		Summary:     "B站重抓进度",
		Description: "需 emoji:refetch 权限。无任务时 state=idle。",
		Security:    securityAdmin(),
		Responses: responses(
			200, dataResponse("BilibiliRefetchStatus", "任务进度", 200),
		),
	})
}
