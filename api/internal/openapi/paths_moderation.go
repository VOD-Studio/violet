package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerModerationPaths 注册内容风控后台管理与试测沙箱接口。
func registerModerationPaths(t *openapi3.T) {
	tags := []string{"内容风控"}

	okAny := func(desc string) *openapi3.ResponseRef {
		return &openapi3.ResponseRef{Value: &openapi3.Response{
			Description: strPtr(desc),
			Content: openapi3.Content{
				"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
					Type: &openapi3.Types{openapi3.TypeObject},
					Properties: openapi3.Schemas{
						"data": {Value: &openapi3.Schema{}},
						"meta": {Ref: "#/components/schemas/" + compMeta},
					},
				}}},
			},
		}}
	}
	jsonObjBody := func(desc string) *openapi3.RequestBodyRef {
		return &openapi3.RequestBodyRef{Value: &openapi3.RequestBody{
			Required:    true,
			Description: desc,
			Content: openapi3.Content{
				"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeObject}}}},
			},
		}}
	}

	get(t, "/admin/moderation/policies", &openapi3.Operation{
		Tags: tags, Summary: "获取已接入的评论风控策略", Security: securityAdmin(),
		Responses: responses(200, okAny("场景风控策略列表")),
	})
	put(t, "/admin/moderation/policies/{scene}", &openapi3.Operation{
		Tags: tags, Summary: "更新指定场景风控策略", Security: securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("scene", "已接入的风控场景（目前仅 comment）"), csrfHeaderParam()},
		RequestBody: jsonObjBody("场景风控策略配置"),
		Responses:   responses(200, okAny("更新后的场景策略"), 400, errorResponse("参数校验失败")),
	})

	get(t, "/admin/moderation/terms", &openapi3.Operation{
		Tags: tags, Summary: "查询风控词库、白名单与正则规则", Security: securityAdmin(),
		Responses: responses(200, okAny("规则列表")),
	})
	post(t, "/admin/moderation/terms", &openapi3.Operation{
		Tags: tags, Summary: "新增风控规则条目", Security: securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonObjBody("规则条目"),
		Responses:   responses(201, okAny("已创建的规则条目"), 400, errorResponse("规则校验失败")),
	})
	patch(t, "/admin/moderation/terms/{id}", &openapi3.Operation{
		Tags: tags, Summary: "修改风控规则条目", Security: securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "规则 ID（UUID）"), csrfHeaderParam()},
		RequestBody: jsonObjBody("规则修改内容"),
		Responses:   responses(200, okAny("更新后的规则条目"), 404, errorResponse("规则不存在")),
	})
	del(t, "/admin/moderation/terms/{id}", &openapi3.Operation{
		Tags: tags, Summary: "删除风控规则条目", Security: securityAdmin(),
		Parameters: openapi3.Parameters{pathStrParam("id", "规则 ID（UUID）"), csrfHeaderParam()},
		Responses:  responses(200, messageResponse("规则已删除"), 404, errorResponse("规则不存在")),
	})
	post(t, "/admin/moderation/terms/import", &openapi3.Operation{
		Tags: tags, Summary: "批量导入 TXT/CSV 词库", Security: securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonObjBody("批量导入内容"),
		Responses:   responses(200, okAny("导入统计结果")),
	})
	get(t, "/admin/moderation/terms/export", &openapi3.Operation{
		Tags: tags, Summary: "导出 TXT/CSV 词库", Security: securityAdmin(),
		Responses: responses(200, okAny("导出文本")),
	})
	post(t, "/admin/moderation/terms/reset-builtin", &openapi3.Operation{
		Tags: tags, Summary: "恢复内置基础种子规则", Security: securityAdmin(),
		Parameters: openapi3.Parameters{csrfHeaderParam()},
		Responses:  responses(200, okAny("恢复结果")),
	})

	get(t, "/admin/moderation/blacklist", &openapi3.Operation{
		Tags: tags, Summary: "查询黑名单列表", Security: securityAdmin(),
		Responses: responses(200, okAny("黑名单列表")),
	})
	post(t, "/admin/moderation/blacklist", &openapi3.Operation{
		Tags: tags, Summary: "新增黑名单条目", Security: securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonObjBody("黑名单条目"),
		Responses:   responses(201, okAny("已创建的黑名单条目")),
	})
	patch(t, "/admin/moderation/blacklist/{id}", &openapi3.Operation{
		Tags: tags, Summary: "修改黑名单条目", Security: securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "黑名单 ID（UUID）"), csrfHeaderParam()},
		RequestBody: jsonObjBody("黑名单修改内容"),
		Responses:   responses(200, okAny("更新后的黑名单条目")),
	})
	del(t, "/admin/moderation/blacklist/{id}", &openapi3.Operation{
		Tags: tags, Summary: "删除黑名单条目", Security: securityAdmin(),
		Parameters: openapi3.Parameters{pathStrParam("id", "黑名单 ID（UUID）"), csrfHeaderParam()},
		Responses:  responses(200, messageResponse("黑名单条目已删除")),
	})

	post(t, "/admin/moderation/test", &openapi3.Operation{
		Tags: tags, Summary: "风控规则在线试测沙箱", Security: securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonObjBody("评论场景（comment）与样本文本"),
		Responses:   responses(200, okAny("风控判定结果"), 400, errorResponse("未接入的场景或无效参数")),
	})
}
