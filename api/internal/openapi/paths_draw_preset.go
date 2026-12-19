package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerDrawPresetPaths 注册抽签短链预设的创建与读取接口。
func registerDrawPresetPaths(t *openapi3.T) {
	payloadSchema := &openapi3.SchemaRef{Value: &openapi3.Schema{
		Type:        &openapi3.Types{openapi3.TypeObject},
		Description: "完整抽签配置 JSON 对象快照（最大 64 KiB）",
	}}
	registerSchema(t, "DrawPresetCreateRequest", openapi3.Schemas{
		"payload": payloadSchema,
	}, "payload")
	registerSchema(t, "DrawPresetCreated", openapi3.Schemas{
		"code":       reqStr("随机生成的 URL 短码（默认 6 位无歧义小写字母数字）"),
		"expires_at": reqStr("短链过期时间（RFC3339 UTC）"),
	}, "code", "expires_at")
	registerSchema(t, "DrawPreset", openapi3.Schemas{
		"code":       reqStr("短链码"),
		"payload":    payloadSchema,
		"expires_at": reqStr("短链过期时间（RFC3339 UTC）"),
	}, "code", "payload", "expires_at")

	post(t, "/draw-presets", &openapi3.Operation{
		Tags:        []string{"抽签"},
		Summary:     "创建抽签短链预设",
		Description: "将完整抽签配置保存为短期随机短链（默认有效 30 天），需携带 CSRF Token 并受 IP 限流保护。",
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("DrawPresetCreateRequest", true, "抽签配置快照"),
		Responses: responses(
			201, dataResponse("DrawPresetCreated", "创建成功的短链信息", 201),
			400, errorResponse("请求体或配置 JSON 对象不合法"),
			403, errorResponse("CSRF Token 缺失或无效"),
			429, errorResponse("创建过于频繁"),
		),
	})
	get(t, "/draw-presets/{code}", &openapi3.Operation{
		Tags:        []string{"抽签"},
		Summary:     "按短码读取抽签预设",
		Description: "公开读取指定短码对应的完整抽签配置快照，供 /draw/{code} 跨设备加载。短码不存在或已过期返回 404。",
		Parameters:  openapi3.Parameters{pathStrParam("code", "抽签短链码（4-16 位字母数字）")},
		Responses: responses(
			200, dataResponse("DrawPreset", "抽签预设快照", 200),
			404, errorResponse("短链不存在或已过期"),
			429, errorResponse("读取过于频繁"),
		),
	})
}
