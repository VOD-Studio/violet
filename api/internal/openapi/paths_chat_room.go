package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerChatRoomPaths 注册房间治理接口：规则、加入申请、举报、名单、操作记录和转让。
func registerChatRoomPaths(t *openapi3.T) {
	secure := securityCookie()
	user := &openapi3.SchemaRef{Ref: "#/components/schemas/ChatUserDTO"}
	list := func(name string) *openapi3.SchemaRef {
		return &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeArray}, Items: &openapi3.SchemaRef{Ref: "#/components/schemas/" + name}}}
	}
	registerSchema(t, "ChatRemovedDTO", openapi3.Schemas{"at": reqStr("被移出的时间，之后的消息看不到"), "by": user}, "at")
	registerSchema(t, "ChatJoinRequestDTO", openapi3.Schemas{"user": user, "invited_by": user, "created_at": reqStr("RFC3339 时间")}, "user", "invited_by", "created_at")
	registerSchema(t, "ChatReportReasonDTO", openapi3.Schemas{"user": user, "reason": reqStr("举报原因"), "created_at": reqStr("RFC3339 时间")}, "user", "reason", "created_at")
	registerSchema(t, "ChatMessageReportDTO", openapi3.Schemas{"message": &openapi3.SchemaRef{Ref: "#/components/schemas/ChatMessageDTO"}, "reasons": list("ChatReportReasonDTO")}, "message", "reasons")
	registerSchema(t, "ChatRoomLogDTO", openapi3.Schemas{
		"id":     optInt64("递增序号"),
		"actor":  user,
		"action": strEnum("做了什么", "mute", "unmute", "remove", "unban", "promote", "demote", "transfer", "only_admins_speak", "slow_mode", "join_approval", "accept_join", "decline_join", "resolve_report"),
		"target": user, "detail": optStr("禁言时长；移出时的 clear_messages、ban（逗号分隔）；或规则改成的值"), "created_at": reqStr("RFC3339 时间"),
	}, "id", "action", "created_at")
	registerSchema(t, "ChatRoomManagementDTO", openapi3.Schemas{
		"join_requests": list("ChatJoinRequestDTO"), "reports": list("ChatMessageReportDTO"), "banned": list("ChatUserDTO"), "logs": list("ChatRoomLogDTO"),
	}, "join_requests", "reports", "banned", "logs")
	registerSchema(t, "ChatRoomRulesRequest", openapi3.Schemas{
		"only_admins_speak": optBool("只让房主、房管和灵伴说话"), "slow_mode_seconds": optInt("0、10、60 或 300 秒"), "join_approval": optBool("普通成员邀请的人要先同意"),
	})
	registerSchema(t, "ChatJoinDecisionRequest", openapi3.Schemas{"accept": optBool("是否同意")}, "accept")
	registerSchema(t, "ChatReportRequest", openapi3.Schemas{"reason": reqStr("原因，最多 200 字")}, "reason")

	base := "/chat/conversations/{conversationId}"
	room := func(extra ...*openapi3.ParameterRef) openapi3.Parameters {
		return append(openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), csrfHeaderParam()}, extra...)
	}
	member, message := pathStrParam("userId", "用户 ID"), pathStrParam("messageId", "消息 ID")
	tags := []string{"聊天"}
	get(t, base+"/management", &openapi3.Operation{Tags: tags, Summary: "房间管理内容", Description: "房主和房管可用，频道里需要 chat:manage 权限。举报和操作记录最多各 50 条。", Security: secure, Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID")}, Responses: responses(200, dataResponse("ChatRoomManagementDTO", "加入申请、举报、名单与操作记录", 200))})
	patch(t, base+"/rules", &openapi3.Operation{Tags: tags, Summary: "修改房间规则", Description: "房主和房管可用，省略的项不变，跨站群不支持。", Security: secure, Parameters: room(), RequestBody: jsonBody("ChatRoomRulesRequest", true, "规则"), Responses: responses(200, dataResponse("ChatConversationDTO", "更新后的会话", 200))})
	put(t, base+"/owner", &openapi3.Operation{Tags: tags, Summary: "转让房主", Description: "仅房主可用，转让后自己成为房管。", Security: secure, Parameters: room(), RequestBody: jsonBody("ChatMemberRequest", true, "新房主"), Responses: responses(204, noContentResponse("已转让"))})
	post(t, base+"/join-requests/{userId}", &openapi3.Operation{Tags: tags, Summary: "处理加入申请", Security: secure, Parameters: room(member), RequestBody: jsonBody("ChatJoinDecisionRequest", true, "是否同意"), Responses: responses(204, noContentResponse("已处理"))})
	del(t, base+"/bans/{userId}", &openapi3.Operation{Tags: tags, Summary: "放行不能再加入的人", Description: "只从名单去掉，不会自动把他加回来。", Security: secure, Parameters: room(member), Responses: responses(204, noContentResponse("已放行"))})
	post(t, base+"/messages/{messageId}/report", &openapi3.Operation{Tags: tags, Summary: "举报消息", Description: "交给房主和房管处理，频道里由站长处理。再次举报同一条会换成新的原因。", Security: secure, Parameters: room(message), RequestBody: jsonBody("ChatReportRequest", true, "原因"), Responses: responses(204, noContentResponse("已举报"))})
	del(t, base+"/messages/{messageId}/report", &openapi3.Operation{Tags: tags, Summary: "处理完对消息的举报", Security: secure, Parameters: room(message), Responses: responses(204, noContentResponse("已处理"))})
}
