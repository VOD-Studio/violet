package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerAdminAPITokenPaths 注册 MCP PAT（个人访问令牌）管理接口：
// 列表/创建/编辑/查看/吊销，仅操作当前用户自己的令牌。
func registerAdminAPITokenPaths(t *openapi3.T) {
	secure := securityAdmin()

	registerSchema(t, "PATDTO", openapi3.Schemas{
		"id":             reqStr("令牌 ID"),
		"name":           reqStr("令牌名"),
		"scopes":         strArray("授权范围"),
		"expires_at":     optStr("过期时间（RFC3339，缺省=永不过期）"),
		"last_used_at":   optStr("最近使用时间（RFC3339，从未使用缺省）"),
		"created_at":     reqStr("创建时间（RFC3339）"),
		"token":          optStr("令牌明文（仅创建与查看凭据响应返回；列表及编辑响应不含此字段）"),
		"token_viewable": optBool("当前能否按需回看明文；false 表示历史未加密令牌、未配 API_TOKEN_KEY 或密钥已变更"),
		"interactive":    optBool("MCP 交互偏好；缺失/null 视为 true，false 表示按推荐项自动决策"),
	})

	registerSchema(t, "CreatePATRequest", openapi3.Schemas{
		"name":        reqStr("令牌名（≤100 字）"),
		"scopes":      strArray("授权范围（至少一项）；按范围在统一 MCP 入口（/api/v1/mcp）动态启用对应模块工具，usage:write 仅允许上报持有人的模型用量"),
		"expires_at":  optStr("过期日（YYYY-MM-DD 或 never；空串=90 天）"),
		"interactive": optBool("是否交互式会话令牌"),
	}, "name", "scopes")

	registerSchema(t, "UpdatePATRequest", openapi3.Schemas{
		"name":        optStr("新名称（trim 后非空且≤100 字；省略保留）"),
		"scopes":      strArray("新授权范围（至少一项且必须合法，包含 usage:write；省略保留）"),
		"expires_at":  optStr("YYYY-MM-DD 当天末尾或 never 永久；省略精确保留旧时间，空串非法；已过期令牌也可仅改名"),
		"interactive": optBool("新 MCP 交互偏好；省略保留，显式 false 生效"),
	})

	get(t, "/admin/api-tokens", &openapi3.Operation{
		Tags:        []string{"MCP 令牌"},
		Summary:     "我的令牌列表",
		Description: "需 mcp:manage-tokens 权限；仅返回当前用户自己的令牌（offset 分页）。",
		Security:    secure,
		Parameters:  openapi3.Parameters{pageParam(), limitParam(100)},
		Responses: responses(
			200, dataArrayResponse("PATDTO", "令牌列表", 200, true),
		),
	})

	post(t, "/admin/api-tokens", &openapi3.Operation{
		Tags:        []string{"MCP 令牌"},
		Summary:     "创建令牌",
		Description: "需 mcp:manage-tokens 权限。响应携带明文 token；已配置 API_TOKEN_KEY 时会同步加密落库（token_viewable=true），后续可通过 POST /admin/api-tokens/{id}/token 再次查看。",
		Security:    secure,
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("CreatePATRequest", true, "令牌参数"),
		Responses: responses(
			201, dataResponse("PATDTO", "新建令牌（含明文）", 201),
			400, errorResponse("过期日早于今天或 scope 非法"),
		),
	})

	patch(t, "/admin/api-tokens/{id}", &openapi3.Operation{
		Tags:        []string{"MCP 令牌"},
		Summary:     "编辑我的令牌",
		Description: "需 mcp:manage-tokens 权限且只能编辑自己的令牌。所有字段均可省略，未传字段原样保留。原令牌明文、ID、归属及创建时间不变，原客户端配置继续可用；后续 MCP 与 PAT REST 请求立即使用更新后的权限和到期时间。交互偏好仅用于 MCP。响应永不包含明文或哈希。",
		Security:    secure,
		Parameters:  openapi3.Parameters{pathStrParam("id", "令牌 ID"), csrfHeaderParam()},
		RequestBody: jsonBody("UpdatePATRequest", true, "需要修改的令牌字段"),
		Responses: responses(
			200, dataResponse("PATDTO", "更新后的令牌（无明文及哈希）", 200),
			400, errorResponse("名称、权限范围或过期时间非法"),
			404, errorResponse("令牌不存在或不属于当前用户"),
		),
	})

	post(t, "/admin/api-tokens/{id}/token", &openapi3.Operation{
		Tags:    []string{"MCP 令牌"},
		Summary: "查看令牌明文",
		Description: "需 mcp:manage-tokens 权限且只能查看当前用户自己的令牌。解密库中 AES-256-GCM 密文回显当前可用明文（响应带 Cache-Control: no-store），每次查看写入操作日志。" +
			"走 POST 而非 GET 以受 CSRF 保护并避免缓存。早于密文列创建、未配 API_TOKEN_KEY 或密钥已变更时返回 400。",
		Security:   secure,
		Parameters: openapi3.Parameters{pathStrParam("id", "令牌 ID"), csrfHeaderParam()},
		Responses: responses(
			200, dataResponse("PATDTO", "含明文 token 的令牌", 200),
			400, errorResponse("凭据不可查看，需重新创建令牌"),
			404, errorResponse("令牌不存在或不属于当前用户"),
		),
	})

	del(t, "/admin/api-tokens/{id}", &openapi3.Operation{
		Tags:        []string{"MCP 令牌"},
		Summary:     "吊销令牌",
		Description: "需 mcp:manage-tokens 权限。即时生效。",
		Security:    secure,
		Parameters:  openapi3.Parameters{pathStrParam("id", "令牌 ID"), csrfHeaderParam()},
		Responses: responses(
			200, messageResponse("令牌已吊销"),
			404, errorResponse("令牌不存在"),
		),
	})
}
