package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerLinkCardPaths 注册链接卡片通用端点（PRD-0038）。
//
// POST /link-cards/lookup：批量取 OG 卡片快照（公开 + IP 限流）。
// 返回当前可展示的卡片；miss/过期由服务端后台异步抓取，下次请求生效。
func registerLinkCardPaths(t *openapi3.T) {
	registerSchema(t, "LinkCardDTO", openapi3.Schemas{
		"url":         reqStr("规范化后的原文链接（卡片点击目标）"),
		"title":       optStr("卡片标题（og:title 等逐级回退），空串由前端用域名兜底"),
		"description": optStr("摘要，可空"),
		"site_name":   optStr("来源站点名，可空"),
		"image_url":   optStr("封面本站访问路径，无封面为空串"),
	}, "url")

	registerSchema(t, "LinkCardLookupRequest", openapi3.Schemas{
		"urls": &openapi3.SchemaRef{Value: &openapi3.Schema{
			Type:        &openapi3.Types{openapi3.TypeArray},
			Description: "原文链接列表；非法项由服务端规范化丢弃",
			MinItems:    1,
			MaxItems:    new(uint64(10)),
			Items:       &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeString}}},
		}},
	}, "urls")

	// key 为规范化 URL、value 为 LinkCardDTO 的开放映射。
	t.Components.Schemas["LinkCardMap"] = &openapi3.SchemaRef{Value: &openapi3.Schema{
		Type:                 &openapi3.Types{openapi3.TypeObject},
		Description:          "可展示卡片的映射（key 为规范化 URL；不可展示的 URL 不出现）",
		AdditionalProperties: openapi3.AdditionalProperties{Schema: &openapi3.SchemaRef{Ref: "#/components/schemas/LinkCardDTO"}},
	}}

	registerSchema(t, "LinkCardLookupData", openapi3.Schemas{
		"cards":       {Ref: "#/components/schemas/LinkCardMap"},
		"pending":     strArray("尚未完成的规范化 URL；非空时客户端继续查询，完成后停止"),
		"unavailable": strArray("已经结束且没有可展示快照的规范化 URL；403 等失败仅保留正文链接"),
	}, "cards", "pending", "unavailable")

	registerSchema(t, "BilibiliVideo", openapi3.Schemas{
		"id":         reqStr("视频 BV 号或 av 编号"),
		"title":      optStr("视频标题"),
		"owner":      optStr("UP 主"),
		"duration":   optInt("视频总时长（秒）"),
		"image_url":  optStr("本站缓存封面"),
		"page":       optInt("短链接指向的分 P，从 1 起"),
		"start":      optInt("短链接起播秒数"),
		"restricted": optBool("原站明确限制访问，仅显示原链接"),
	}, "id")
	ref := queryStrParam("ref", "BV 号、av 编号或 b23.tv/短码，不传完整分享参数")
	ref.Value.Required = true
	get(t, "/link-cards/bilibili", &openapi3.Operation{
		Tags:       []string{"链接卡片"},
		Summary:    "解析 B 站视频分享",
		Security:   securityCookie(),
		Parameters: openapi3.Parameters{ref},
		Responses: responses(
			200, dataResponse("BilibiliVideo", "公开资料，资料不可用时仍返回已解析的视频编号", 200),
			400, errorResponse("编号或短链接无效"),
			401, errorResponse("未登录"),
			404, errorResponse("短链接不是视频"),
			429, errorResponse("请求过于频繁"),
			500, errorResponse("短链接解析失败"),
		),
	})
	id := queryStrParam("id", "BV 号或 av 编号")
	id.Value.Required = true
	get(t, "/link-cards/bilibili/related", &openapi3.Operation{
		Tags:       []string{"链接卡片"},
		Summary:    "查询 B 站当前视频的公开相关推荐",
		Security:   securityCookie(),
		Parameters: openapi3.Parameters{id},
		Responses: responses(
			200, dataArrayResponse("BilibiliVideo", "最多五条，不含当前视频", 200, false),
			400, errorResponse("视频编号无效"),
			401, errorResponse("未登录"),
			429, errorResponse("请求过于频繁"),
			500, errorResponse("推荐暂不可用"),
		),
	})

	post(t, "/link-cards/lookup", &openapi3.Operation{
		Tags:        []string{"链接卡片"},
		Summary:     "批量取链接卡片",
		Description: "返回缓存快照与 pending、unavailable 状态。pending 尚未完成，可继续查询；成功或失败后停止。过期快照可先展示，刷新结果在后续查询中替换。",
		Security:    &openapi3.SecurityRequirements{},
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("LinkCardLookupRequest", true, "URL 列表"),
		Responses: responses(
			200, dataResponse("LinkCardLookupData", "卡片映射", 200),
			400, errorResponse("请求体非法或链接数量超上限"),
			429, errorResponse("请求过于频繁"),
		),
	})
}
