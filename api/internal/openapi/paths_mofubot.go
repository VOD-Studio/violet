package openapi

import "github.com/getkin/kin-openapi/openapi3"

func registerMofuBotPaths(t *openapi3.T) {
	registerSchema(t, "MofuBotEmbed", openapi3.Schemas{
		"site_id":    reqStr("本站在 MofuBot 的站点编号，用于 data-site"),
		"script_url": reqStr("聊天窗口脚本地址"),
		"icon_url":   reqStr("来源网站图标的地址前缀，后面接域名"),
	}, "site_id", "script_url", "icon_url")
	registerSchema(t, "MofuBotIdentity", openapi3.Schemas{"token": reqStr("Ed25519 签名的短期身份令牌，10 分钟内有效")}, "token")
	registerSchema(t, "MofuBotDecision", openapi3.Schemas{"approve": optBool("true 执行操作，false 取消")}, "approve")
	registerSchema(t, "MofuBotDecisionResult", openapi3.Schemas{
		"status":  strEnum("执行结果", "ok", "error", "rejected"),
		"message": reqStr("失败原因；成功或取消时为空"),
	}, "status", "message")

	setOp(t, "/mofubot", "GET", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "读取聊天窗口嵌入信息",
		Description: "没有启用 MofuBot 或尚未连接时 data 为 null。",
		Responses:   responses(200, dataResponse("MofuBotEmbed", "嵌入信息", 200)),
	})
	setOp(t, "/mofubot/identity", "POST", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "签发聊天窗口身份", Security: securityCookie(),
		Description: "令牌只包含用户编号、昵称、头像和是否能进入后台，不包含登录会话；退出登录后立即失效。",
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		Responses:   responses(201, dataResponse("MofuBotIdentity", "身份令牌", 201), 401, errorResponse("未登录")),
	})
	registerSchema(t, "MofuBotConfirmationDetail", openapi3.Schemas{
		"label": reqStr("参数名称"),
		"value": reqStr("参数内容"),
	}, "label", "value")
	registerSchema(t, "MofuBotConfirmation", openapi3.Schemas{
		"id":         reqStr("确认编号"),
		"title":      reqStr("操作名称"),
		"details":    refArray("操作对象与参数", "MofuBotConfirmationDetail"),
		"danger":     optBool("难以撤销或影响较大"),
		"expires_at": reqStr("过期时间"),
	}, "id", "title", "expires_at")
	setOp(t, "/mofubot/confirmations/{id}", "GET", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "读取等待确认的操作", Security: securityCookie(),
		Description: "在聊天室里让 MofuBot 代办时，用于显示确认卡片。操作对象的名称以当前用户的身份读取。",
		Parameters:  openapi3.Parameters{pathStrParam("id", "确认编号")},
		Responses: responses(200, dataResponse("MofuBotConfirmation", "等待确认的操作", 200),
			403, errorResponse("不是提出要求的人"), 404, errorResponse("确认不存在、已过期或已处理")),
	})
	setOp(t, "/mofubot/confirmations/{id}", "POST", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "确认或取消 MofuBot 发起的操作", Security: securityCookie(),
		Description: "只有发起操作的用户本人可以决定，每次确认只能使用一次，聊天窗口里的 5 分钟后过期，聊天室里的 30 分钟后过期。执行时仍校验该操作自身的权限。",
		Parameters:  openapi3.Parameters{csrfHeaderParam(), pathStrParam("id", "确认编号")},
		RequestBody: jsonBody("MofuBotDecision", true, "用户的决定"),
		Responses:   responses(200, dataResponse("MofuBotDecisionResult", "处理结果", 200), 404, errorResponse("确认不存在、已过期或已处理")),
	})

	registerSchema(t, "MofuBotLinkedAccount", openapi3.Schemas{
		"person":     reqStr("平台上的编号，解除时使用"),
		"name":       reqStr("平台上的名字"),
		"handle":     reqStr("平台上的用户名，不含 @，没有时为空"),
		"created_at": reqStr("绑定时间"),
	}, "person", "name", "handle", "created_at")
	registerSchema(t, "MofuBotLinkChannel", openapi3.Schemas{
		"id":        reqStr("平台账号编号"),
		"kind":      reqStr("平台种类，例如 telegram"),
		"platform":  reqStr("平台名称"),
		"name":      reqStr("在那里接待的机器人"),
		"avatar":    reqStr("机器人的头像，data URL 或 https 地址，没有时为空"),
		"available": optBool("现在能否绑定"),
		"links":     refArray("当前用户在这里绑定的账号", "MofuBotLinkedAccount"),
	}, "id", "kind", "platform", "name", "avatar", "available", "links")
	registerSchema(t, "StartMofuBotLinkRequest", openapi3.Schemas{"channel": reqStr("平台账号编号")}, "channel")
	registerSchema(t, "MofuBotLinkStarted", openapi3.Schemas{
		"url":        reqStr("打开平台上和机器人的私聊，不支持的平台为空"),
		"text":       reqStr("没有 url 时，请用户私聊发给机器人的一句话"),
		"expires_at": reqStr("过期时间"),
	}, "url", "text", "expires_at")
	setOp(t, "/mofubot/links", "GET", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "列出能绑定账号的聊天平台", Security: securityCookie(),
		Description: "只包含当前用户自己的绑定。没有启用 MofuBot 或尚未连接时为空。",
		Responses:   responses(200, dataArrayResponse("MofuBotLinkChannel", "聊天平台", 200, false), 401, errorResponse("未登录")),
	})
	setOp(t, "/mofubot/links", "POST", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "开始绑定聊天平台的账号", Security: securityCookie(),
		Description: "结果 10 分钟内有效，只能使用一次，再次开始会使之前的失效。用户在平台上确认以后才算绑好。",
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("StartMofuBotLinkRequest", true, "要绑定的平台"),
		Responses:   responses(201, dataResponse("MofuBotLinkStarted", "绑定链接", 201), 400, errorResponse("现在不能绑定"), 404, errorResponse("平台不存在或没有启用 MofuBot")),
	})
	setOp(t, "/mofubot/links", "DELETE", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "解除聊天平台账号的绑定", Security: securityCookie(),
		Description: "只能解除自己的绑定。",
		Parameters:  openapi3.Parameters{csrfHeaderParam(), queryStrParam("channel", "平台账号编号"), queryStrParam("person", "平台上的编号")},
		Responses:   responses(204, noContentResponse("已解除"), 404, errorResponse("绑定不存在")),
	})

	registerSchema(t, "MofuBotAdminStatus", openapi3.Schemas{
		"chat_configured": optBool("是否已为对话指定模型；未指定时聊天窗口不会出现"),
		"site_model":      reqStr("可以沿用的站点模型名称，不能沿用时为空"),
	}, "chat_configured", "site_model")
	registerSchema(t, "MofuBotAdminLogin", openapi3.Schemas{"url": reqStr("MofuBot 后台地址，附带 1 分钟内有效的一次性登录码")}, "url")
	registerSchema(t, "MofuBotModelResult", openapi3.Schemas{"chat_configured": optBool("已为对话指定模型")}, "chat_configured")
	setOp(t, "/admin/mofubot", "GET", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "读取 MofuBot 配置进度", Security: securityAdmin(),
		Description: "API 没有 MofuBot 后台凭据时 data 为 null。需 system:manage 权限。",
		Responses:   responses(200, dataResponse("MofuBotAdminStatus", "配置进度", 200), 404, errorResponse("没有启用 MofuBot")),
	})
	setOp(t, "/admin/mofubot/login", "POST", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "免凭据打开 MofuBot 后台", Security: securityAdmin(),
		Description: "返回的地址只能使用一次。需 system:manage 权限。",
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		Responses:   responses(201, dataResponse("MofuBotAdminLogin", "后台地址", 201), 404, errorResponse("没有启用 MofuBot")),
	})
	setOp(t, "/admin/mofubot/model", "POST", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "让 MofuBot 沿用站点的 LLM 设置", Security: securityAdmin(),
		Description: "把站点 LLM 设置中的地址、密钥和模型交给 MofuBot 用于对话，不覆盖已有配置。需 system:manage 权限。",
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		Responses: responses(200, dataResponse("MofuBotModelResult", "处理结果", 200),
			400, errorResponse("站点的 LLM 设置不完整"), 404, errorResponse("没有启用 MofuBot"), 409, errorResponse("已经指定了对话模型")),
	})

	registerSchema(t, "MofuBotAccount", openapi3.Schemas{
		"username":           reqStr("用户名，@ 与邀请时使用"),
		"name":               reqStr("显示名"),
		"description":        reqStr("一句话简介，未填为空"),
		"avatar_id":          reqStr("头像文件 ID，未设置为空"),
		"avatar_url":         reqStr("头像地址，未设置为空"),
		"enabled":            optBool("是否启用；停用后不接收也不发送站内消息"),
		"federation_address": reqStr("供其他站点邀请的地址，没有启用联邦时为空"),
	}, "username", "name", "description", "avatar_id", "avatar_url", "enabled", "federation_address")
	registerSchema(t, "UpdateMofuBotAccountRequest", openapi3.Schemas{
		"name":        optStr("显示名，最多 32 字；缺省表示不改"),
		"description": optStr("一句话简介，最多 80 字；空白清空，缺省表示不改"),
		"avatar_id":   optStr("素材库图片 ID；空串清除头像，缺省表示不改"),
		"enabled":     optBool("启停；缺省表示不改"),
	})
	setOp(t, "/admin/mofubot/account", "GET", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "读取 MofuBot 的站内账号", Security: securityAdmin(),
		Description: "需 system:manage 权限。",
		Responses:   responses(200, dataResponse("MofuBotAccount", "账号资料", 200), 404, errorResponse("没有启用 MofuBot"), 409, errorResponse("用户名已被其他账号使用")),
	})
	setOp(t, "/admin/mofubot/account", "PATCH", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "修改 MofuBot 的站内账号", Security: securityAdmin(),
		Description: "需 system:manage 权限。",
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("UpdateMofuBotAccountRequest", true, "待改字段"),
		Responses:   responses(200, dataResponse("MofuBotAccount", "更新后的账号资料", 200), 400, errorResponse("参数无效"), 404, errorResponse("没有启用 MofuBot"), 409, errorResponse("用户名已被其他账号使用")),
	})
}
