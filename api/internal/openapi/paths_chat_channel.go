package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerChatChannelPaths 注册公开频道接口：登录用户浏览、预览、加入；站长在后台维护。
// 退出与静音沿用会话接口（DELETE /chat/conversations/{id}/members/me、PATCH .../mute）。
func registerChatChannelPaths(t *openapi3.T) {
	registerSchema(t, "ChatBotRef", openapi3.Schemas{
		"id":   reqStr("Bot ID"),
		"name": reqStr("Bot 名称"),
	}, "id", "name")
	registerSchema(t, "ChatChannelDTO", openapi3.Schemas{
		"id":           reqStr("频道 ID（即会话 ID）"),
		"title":        reqStr("频道名称"),
		"description":  reqStr("频道简介，可为空串"),
		"member_count": optInt("当前在场人数，含 Bot"),
		"joined":       optBool("查看者是否已加入"),
		"muted":        optBool("查看者是否静音该频道"),
		"archived_at":  nullableStr("归档时间；未归档为 null"),
		"created_at":   reqStr("RFC3339 时间"),
		"bots":         refArray("在场的 Bot，仅后台列表返回", "ChatBotRef"),
	}, "id", "title", "description", "archived_at", "created_at")
	registerSchema(t, "AdminChatChannelRequest", openapi3.Schemas{
		"title":       reqStr("频道名称，1 到 80 字"),
		"description": optStr("频道简介，最多 200 字"),
		"bot_ids":     strArray("在场的 Bot ID；省略表示不改，空数组表示全部移出"),
	}, "title")

	secure := securityCookie()
	channelID := pathStrParam("channelId", "频道 ID")
	get(t, "/chat/channels", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "频道目录", Description: "列出全部未归档的公开频道及查看者的加入状态；查看者已加入的归档频道也会列出（archived_at 非空），供成员回看历史。", Security: secure,
		Responses: responses(200, dataArrayResponse("ChatChannelDTO", "频道列表", 200, false)),
	})
	get(t, "/chat/channels/{channelId}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "频道资料", Description: "归档的频道只对已加入的成员可见。", Security: secure,
		Parameters: openapi3.Parameters{channelID}, Responses: responses(200, dataResponse("ChatChannelDTO", "频道资料", 200)),
	})
	get(t, "/chat/channels/{channelId}/messages", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "预览频道消息", Description: "未加入也能看最近 30 条；翻看更早的历史需要加入后走会话消息接口。", Security: secure,
		Parameters: openapi3.Parameters{channelID}, Responses: responses(200, dataArrayResponse("ChatMessageDTO", "最近的消息，新的在前", 200, true)),
	})
	post(t, "/chat/channels/{channelId}/join", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "加入频道", Description: "无需邀请；重复加入幂等。归档的频道不能加入。", Security: secure,
		Parameters: openapi3.Parameters{channelID, csrfHeaderParam()}, Responses: responses(200, dataResponse("ChatConversationDTO", "频道会话详情", 200)),
	})

	get(t, "/admin/chat-channels", &openapi3.Operation{
		Tags: []string{"聊天管理"}, Summary: "后台频道列表", Description: "需 chat:channel-manage 权限，含已归档频道与在场 Bot。", Security: secure,
		Responses: responses(200, dataArrayResponse("ChatChannelDTO", "频道列表", 200, false)),
	})
	get(t, "/admin/chat-channels/bots", &openapi3.Operation{
		Tags: []string{"聊天管理"}, Summary: "可以加进频道的机器人", Description: "需 chat:channel-manage 权限。没有启用 MofuBot 或它的账号已停用时为空。", Security: secure,
		Responses: responses(200, dataArrayResponse("ChatBotRef", "机器人列表", 200, false)),
	})
	post(t, "/admin/chat-channels", &openapi3.Operation{
		Tags: []string{"聊天管理"}, Summary: "创建频道", Description: "需 chat:channel-manage 权限。", Security: secure,
		Parameters: openapi3.Parameters{csrfHeaderParam()}, RequestBody: jsonBody("AdminChatChannelRequest", true, "频道参数"),
		Responses: responses(201, dataResponse("ChatChannelDTO", "新频道", 201)),
	})
	patch(t, "/admin/chat-channels/{channelId}", &openapi3.Operation{
		Tags: []string{"聊天管理"}, Summary: "修改频道", Description: "需 chat:channel-manage 权限。", Security: secure,
		Parameters: openapi3.Parameters{channelID, csrfHeaderParam()}, RequestBody: jsonBody("AdminChatChannelRequest", true, "频道参数"),
		Responses: responses(200, dataResponse("ChatChannelDTO", "频道", 200)),
	})
	post(t, "/admin/chat-channels/{channelId}/archive", &openapi3.Operation{
		Tags: []string{"聊天管理"}, Summary: "归档频道", Description: "需 chat:channel-manage 权限。归档后保留成员与历史，不能再加入或发言。", Security: secure,
		Parameters: openapi3.Parameters{channelID, csrfHeaderParam()}, Responses: responses(200, dataResponse("ChatChannelDTO", "频道", 200)),
	})
	post(t, "/admin/chat-channels/{channelId}/unarchive", &openapi3.Operation{
		Tags: []string{"聊天管理"}, Summary: "恢复频道", Description: "需 chat:channel-manage 权限。", Security: secure,
		Parameters: openapi3.Parameters{channelID, csrfHeaderParam()}, Responses: responses(200, dataResponse("ChatChannelDTO", "频道", 200)),
	})
}
