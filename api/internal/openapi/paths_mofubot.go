package openapi

import "github.com/getkin/kin-openapi/openapi3"

func registerMofuBotPaths(t *openapi3.T) {
	registerSchema(t, "MofuBotEmbed", openapi3.Schemas{
		"site_id":    reqStr("本站在 MofuBot 的站点编号，用于 data-site"),
		"script_url": reqStr("聊天窗口脚本地址"),
	}, "site_id", "script_url")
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
	setOp(t, "/mofubot/confirmations/{id}", "POST", &openapi3.Operation{
		Tags: []string{"MofuBot"}, Summary: "确认或取消 MofuBot 发起的操作", Security: securityCookie(),
		Description: "只有发起操作的用户本人可以决定，每次确认只能使用一次，5 分钟后过期。执行时仍校验该操作自身的权限。",
		Parameters:  openapi3.Parameters{csrfHeaderParam(), pathStrParam("id", "确认编号")},
		RequestBody: jsonBody("MofuBotDecision", true, "用户的决定"),
		Responses:   responses(200, dataResponse("MofuBotDecisionResult", "处理结果", 200), 404, errorResponse("确认不存在、已过期或已处理")),
	})
}
