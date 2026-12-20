package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerAdminBotPaths 注册聊天 Bot 的后台管理接口（需 chat:bot-manage 权限）。
func registerAdminBotPaths(t *openapi3.T) {
	secure := securityAdmin()

	registerSchema(t, "BotDTO", openapi3.Schemas{
		"id":                        reqStr("bot 凭证 ID"),
		"user_id":                   reqStr("对应虚拟用户 ID，消息 sender.id 即此值"),
		"federation_address":        optStr("供其他站点邀请的 Bot 联邦地址"),
		"username":                  reqStr("虚拟用户名，@提及与私聊寻址用"),
		"name":                      reqStr("显示名"),
		"description":               optStr("角色简介，未填为空串"),
		"avatar_id":                 optStr("头像文件 ID，未设置为空"),
		"avatar_url":                optStr("头像地址"),
		"enabled":                   optBool("是否启用；禁用后 token 鉴权即拒"),
		"show_thinking":             optBool("是否允许展示 bot 思考内容，默认关闭"),
		"thinking_default_expanded": optBool("思考内容是否默认展开，默认折叠"),
		"token":                     optStr("明文 token：创建/重置/查看凭据时返回；列表与详情恒空"),
		"token_viewable":            optBool("当前能否取回明文；false 表示库里无可用密文，只能重置"),
		"created_at":                reqStr("创建时间（RFC3339）"),
		"updated_at":                reqStr("最近更新时间（RFC3339）"),
	})
	registerSchema(t, "CreateBotRequest", openapi3.Schemas{
		"name":      reqStr("显示名（≤32 字符，同时作为虚拟用户展示名）"),
		"username":  reqStr("虚拟用户名：3-32 位字母、数字、下划线或连字符，全站唯一"),
		"avatar_id": optStr("头像文件 ID，缺省表示不设头像"),
	}, "name", "username")
	registerSchema(t, "UpdateBotRequest", openapi3.Schemas{
		"name":                      nullableStr("新显示名；缺省表示不改"),
		"description":               nullableStr("新简介（最多 80 个字符）；空白清空，缺省表示不改"),
		"avatar_id":                 nullableStr("新头像文件 ID；空串清除头像，缺省表示不改"),
		"enabled":                   optBool("启停；缺省表示不改"),
		"show_thinking":             optBool("是否允许展示思考内容；缺省表示不改"),
		"thinking_default_expanded": optBool("思考内容是否默认展开；缺省表示不改"),
	})

	get(t, "/admin/chat-bots", &openapi3.Operation{
		Tags: []string{"聊天 Bot"}, Summary: "Bot 列表",
		Description: "需 chat:bot-manage 权限。token 恒为空：明文凭据只在「查看凭据」响应里逐个返回，不随列表广播。",
		Security:    secure,
		Parameters:  openapi3.Parameters{pageParam(), limitParam(100)},
		Responses:   responses(200, dataArrayResponse("BotDTO", "bot 列表", 200, true)),
	})

	post(t, "/admin/chat-bots", &openapi3.Operation{
		Tags: []string{"聊天 Bot"}, Summary: "注册 Bot",
		Description: "需 chat:bot-manage 权限。同时创建虚拟用户（无密码，不能用于登录）。token 明文随本次响应返回，之后可随时经「查看 token」回看。",
		Security:    secure,
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("CreateBotRequest", true, "bot 参数"),
		Responses:   responses(201, dataResponse("BotDTO", "新 bot（含明文 token）", 201), 409, errorResponse("用户名已被占用")),
	})

	patch(t, "/admin/chat-bots/{botId}", &openapi3.Operation{
		Tags: []string{"聊天 Bot"}, Summary: "改名换像与启停", Description: "需 chat:bot-manage 权限。",
		Security:    secure,
		Parameters:  openapi3.Parameters{pathStrParam("botId", "bot ID"), csrfHeaderParam()},
		RequestBody: jsonBody("UpdateBotRequest", true, "待改字段"),
		Responses:   responses(200, dataResponse("BotDTO", "更新后的 bot", 200), 404, errorResponse("bot 不存在")),
	})

	post(t, "/admin/chat-bots/{botId}/token", &openapi3.Operation{
		Tags: []string{"聊天 Bot"}, Summary: "查看 token 明文",
		Description: "需 chat:bot-manage 权限。解密库里存的密文回显当前可用凭据，每次查看进操作日志。" +
			"走 POST 而非 GET 是为了不让凭据出现在 URL（浏览器历史与反代理日志）。" +
			"未配 BOT_TOKEN_KEY、或 bot 早于密文列创建时无密文可解，返回 400，只能重置。",
		Security:   secure,
		Parameters: openapi3.Parameters{pathStrParam("botId", "bot ID"), csrfHeaderParam()},
		Responses: responses(200, dataResponse("BotDTO", "含明文 token 的 bot", 200),
			400, errorResponse("凭据不可查看，需重置"), 404, errorResponse("bot 不存在")),
	})

	post(t, "/admin/chat-bots/{botId}/regenerate-token", &openapi3.Operation{
		Tags: []string{"聊天 Bot"}, Summary: "重置 token",
		Description: "需 chat:bot-manage 权限。旧 token 即刻失效，新明文同时以密文形式落库，之后可反复查看。",
		Security:    secure,
		Parameters:  openapi3.Parameters{pathStrParam("botId", "bot ID"), csrfHeaderParam()},
		Responses:   responses(200, dataResponse("BotDTO", "新 token", 200), 404, errorResponse("bot 不存在")),
	})

	registerSchema(t, "AdminBotCommandCatalog", openapi3.Schemas{
		"revision":   reqStr("目录修订；未发布为空串"),
		"updated_at": nullableStr("目录内容最近变化时间；未发布为 null"),
		"commands":   refArray("当前完整目录", "BotCommand"),
	}, "revision", "updated_at", "commands")
	get(t, "/admin/chat-bots/{botId}/commands", &openapi3.Operation{
		Tags: []string{"聊天 Bot"}, Summary: "查看命令目录",
		Description: "需 chat:bot-manage 权限。只读查看 bot 通过 Bot API 发布的斜杠命令目录，不论是否启用。",
		Security:    secure,
		Parameters:  openapi3.Parameters{pathStrParam("botId", "bot ID")},
		Responses:   responses(200, dataResponse("AdminBotCommandCatalog", "命令目录", 200), 404, errorResponse("bot 不存在")),
	})

	del(t, "/admin/chat-bots/{botId}", &openapi3.Operation{
		Tags: []string{"聊天 Bot"}, Summary: "吊销 Bot",
		Description: "需 chat:bot-manage 权限。删凭证并停用虚拟用户；历史消息保留（删用户会级联删掉它发过的消息）。",
		Security:    secure,
		Parameters:  openapi3.Parameters{pathStrParam("botId", "bot ID"), csrfHeaderParam()},
		Responses:   responses(200, messageResponse("Bot 已吊销"), 404, errorResponse("bot 不存在")),
	})
}
