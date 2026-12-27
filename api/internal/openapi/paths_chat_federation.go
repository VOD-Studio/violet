package openapi

import "github.com/getkin/kin-openapi/openapi3"

func registerChatFederationPaths(t *openapi3.T) {
	secure := securityCookie()
	registerSchema(t, "ChatFederationPrivacyPatch", openapi3.Schemas{
		"allow_federated_dm":  optBool("允许跨站私聊"),
		"share_read_receipts": optBool("跨站同步已读状态"),
		"share_presence":      optBool("跨站同步在线状态"),
	})
	registerSchema(t, "ChatFederationSettings", openapi3.Schemas{
		"address":             reqStr("当前用户的联邦地址"),
		"allow_federated_dm":  optBool("允许跨站私聊"),
		"share_read_receipts": optBool("跨站同步已读状态"),
		"share_presence":      optBool("跨站同步在线状态"),
	}, "address", "allow_federated_dm", "share_read_receipts", "share_presence")
	registerSchema(t, "ChatFederationTarget", openapi3.Schemas{
		"target_federation_id": reqStr("对端用户的联邦地址"),
		"txn_id":               optStr("操作幂等键，发起私聊时可省略"),
	}, "target_federation_id")
	registerSchema(t, "ChatFederationRoom", openapi3.Schemas{
		"local_room_id":      reqStr("本站会话 ID"),
		"name":               reqStr("会话名称"),
		"kind":               reqStr("group 或 direct"),
		"federated":          optBool("已开启联邦"),
		"federation_room_id": optStr("房间联邦地址"),
		"role":               reqStr("none、owner 或 mirror"),
		"owner_domain":       optStr("持有方域名"),
		"read_only":          optBool("已归档为只读"),
	}, "local_room_id", "name", "kind", "federated", "role", "read_only")
	registerSchema(t, "ChatFederationInvitation", openapi3.Schemas{
		"invitation_id":        reqStr("邀请记录 ID"),
		"local_room_id":        reqStr("本站会话 ID"),
		"federation_room_id":   reqStr("房间联邦地址"),
		"target_federation_id": reqStr("被邀请者的联邦地址"),
		"txn_id":               reqStr("操作幂等键"),
		"created_at":           reqStr("邀请创建时间"),
	}, "invitation_id", "local_room_id", "federation_room_id", "target_federation_id", "txn_id", "created_at")
	get(t, "/chat/federation/settings", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "读取联邦地址和隐私设置", Security: secure,
		Responses: responses(200, dataResponse("ChatFederationSettings", "联邦设置", 200)),
	})
	patch(t, "/chat/federation/settings", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "更新联邦隐私设置", Security: secure,
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("ChatFederationPrivacyPatch", true, "需要更新的隐私设置"),
		Responses:   responses(200, dataResponse("ChatFederationSettings", "更新后的联邦设置", 200)),
	})
	post(t, "/chat/federation/direct-messages", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "发起跨站私聊", Security: secure,
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("ChatFederationTarget", true, "私聊对端地址"),
		Responses:   responses(200, dataResponse("ChatFederationRoom", "跨站私聊会话", 200)),
	})
	roomParams := openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), csrfHeaderParam()}
	roomPath := "/chat/conversations/{conversationId}/federation"
	post(t, roomPath, &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "开启聊天群联邦", Security: secure, Parameters: roomParams,
		Responses: responses(200, dataResponse("ChatFederationRoom", "已开启联邦", 200)),
	})
	del(t, roomPath, &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "关闭聊天群联邦", Security: secure, Parameters: roomParams,
		Responses: responses(200, dataResponse("ChatFederationRoom", "已关闭联邦", 200)),
	})
	post(t, roomPath+"/invitations", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "邀请对端账号加入联邦群", Security: secure, Parameters: roomParams,
		RequestBody: jsonBody("ChatFederationTarget", true, "被邀请者的地址和操作幂等键"),
		Responses:   responses(200, dataResponse("ChatFederationInvitation", "邀请已受理", 200)),
	})
	registerSchema(t, "ChatFederationCardAnswer", openapi3.Schemas{
		"action": reqStr("approve 或 reject"),
		"values": &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeObject}, Description: "填写的内容，键为元素 ID；省略时采用默认值"}},
	}, "action")
	registerSchema(t, "ChatFederationActionRequest", openapi3.Schemas{
		"kind": reqStr("pat、poll、vote、close 或 card"), "txn_id": reqStr("客户端生成的操作 UUID"),
		"target_id": optStr("拍一拍的成员 ID，或投票、卡片的消息 ID"), "question": optStr("新投票的题目"),
		"options": strArray("新投票的选项"), "multi_select": optBool("新投票是否允许多选"),
		"option_ids": strArray("选中的选项 ID"), "answer": optRef("对机器人卡片的答复，kind 为 card 时必填", "ChatFederationCardAnswer"),
	}, "kind", "txn_id")
	registerSchema(t, "ChatFederationActionResult", openapi3.Schemas{
		"accepted": optBool("动作已提交给联邦发件箱"),
	}, "accepted")
	post(t, roomPath+"/actions", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "提交联邦群聊互动", Security: secure, Parameters: roomParams,
		RequestBody: jsonBody("ChatFederationActionRequest", true, "拍一拍、发起投票、投票或结束投票"),
		Responses:   responses(200, dataResponse("ChatFederationActionResult", "动作已提交", 200), 409, errorResponse("尚未联邦确认或投票已结束")),
	})
	cardParams := openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("messageId", "卡片消息 ID"), csrfHeaderParam()}
	for action, summary := range map[string]string{"withdraw": "撤回机器人的权限申请", "revoke": "收回机器人的权限"} {
		post(t, roomPath+"/cards/{messageId}/"+action, &openapi3.Operation{
			Tags: []string{"聊天"}, Summary: summary, Security: secure, Parameters: cardParams,
			Responses: responses(200, dataResponse("ChatFederationActionResult", "已提交", 200), 403, errorResponse("没有资格"), 409, errorResponse("卡片已经结束")),
		})
	}
	mediaParams := openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("messageId", "消息 ID"), pathStrParam("mediaID", "媒体联邦地址")}
	get(t, "/chat/conversations/{conversationId}/messages/{messageId}/federated-media/{mediaID}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "读取联邦消息里的媒体或文件", Security: secure,
		Description: "每次读取都校验会话成员身份。图片带 ETag，内容未变时返回 304。",
		Parameters:  mediaParams,
		Responses: responses(200, &openapi3.ResponseRef{Value: &openapi3.Response{
			Description: strPtr("媒体字节流（支持视频 Range 206）"), Content: openapi3.Content{
				"image/*":                  {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeString}, Format: "binary"}}},
				"video/*":                  {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeString}, Format: "binary"}}},
				"application/octet-stream": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeString}, Format: "binary"}}},
			},
		}}, 404, errorResponse("该消息不存在可读的媒体")),
	})
	head(t, "/chat/conversations/{conversationId}/messages/{messageId}/federated-media/{mediaID}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "探测联邦消息媒体元信息", Security: secure,
		Parameters: mediaParams,
		Responses:  responses(200, &openapi3.ResponseRef{Value: &openapi3.Response{Description: strPtr("媒体响应头")}}, 404, errorResponse("该消息不存在可读的媒体")),
	})
	fileBody := &openapi3.ResponseRef{Value: &openapi3.Response{
		Description: strPtr("文件字节流，始终作为附件下载（支持 Range 206）"), Content: openapi3.Content{
			"application/octet-stream": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeString}, Format: "binary"}}},
		},
	}}
	get(t, "/chat/conversations/{conversationId}/messages/{messageId}/files/{fileId}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "下载文件消息里的文件", Security: secure,
		Description: "只有能读到这条消息的人可以下载；消息删除后返回 404。",
		Parameters:  openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("messageId", "消息 ID"), pathStrParam("fileId", "文件 ID")},
		Responses:   responses(200, fileBody, 404, errorResponse("文件不存在或无权查看")),
	})
	get(t, "/chat/federation/files/{conversationId}/{messageId}/{fileId}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "凭签名链接下载跨站消息里的文件",
		Description: "链接写在联邦消息的 fallback_text 里，供还不认识文件消息的站点使用；不需要登录，消息删除后失效。",
		Parameters:  openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("messageId", "消息 ID"), pathStrParam("fileId", "文件 ID"), queryStrParam("sig", "链接签名")},
		Responses:   responses(200, fileBody, 404, errorResponse("链接无效或文件已删除")),
	})
	avatarParams := openapi3.Parameters{pathStrParam("mediaID", "远端头像媒体联邦地址")}
	get(t, "/chat/federation/avatars/{mediaID}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "读取联邦影子用户头像", Security: secure,
		Parameters: avatarParams,
		Responses: responses(200, &openapi3.ResponseRef{Value: &openapi3.Response{
			Description: strPtr("头像图片字节流"), Content: openapi3.Content{
				"image/*": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeString}, Format: "binary"}}},
			},
		}}, 404, errorResponse("头像不存在或无权查看")),
	})
	head(t, "/chat/federation/avatars/{mediaID}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "探测联邦影子用户头像元信息", Security: secure,
		Parameters: avatarParams,
		Responses:  responses(200, &openapi3.ResponseRef{Value: &openapi3.Response{Description: strPtr("头像响应头")}}, 404, errorResponse("头像不存在或无权查看")),
	})
}

func registerAdminChatFederationPaths(t *openapi3.T) {
	registerSchema(t, "ChatFederationPeer", openapi3.Schemas{
		"domain":              reqStr("对端的联邦域名"),
		"endpoint":            reqStr("对端服务的 HTTP 或 HTTPS 地址"),
		"allow_insecure_http": optBool("是否允许明文 HTTP 连接"),
		"blocked":             optBool("对端的阻止状态"),
	}, "domain", "endpoint")
	registerSchema(t, "ChatFederationPeerList", openapi3.Schemas{
		"enabled": optBool("本站已启用聊天联邦"),
		"items":   refArray("对端列表", "ChatFederationPeer"),
	}, "enabled", "items")
	registerSchema(t, "ChatFederationPeerResult", openapi3.Schemas{
		"status": reqStr("保存为 ok，移除为 removed"),
		"domain": reqStr("对端的联邦域名"),
	}, "status", "domain")

	secure := securityCookie()
	const peersPath = "/admin/chat-federation/peers"
	get(t, peersPath, &openapi3.Operation{
		Tags: []string{"聊天管理"}, Summary: "列出聊天联邦对端", Security: secure,
		Description: "需 chat:federation-view 权限。",
		Responses:   responses(200, dataResponse("ChatFederationPeerList", "联邦对端列表", 200)),
	})
	post(t, peersPath, &openapi3.Operation{
		Tags: []string{"聊天管理"}, Summary: "保存聊天联邦对端", Security: secure,
		Description: "需 chat:federation-view 和 chat:federation-manage 权限。",
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("ChatFederationPeer", true, "对端域名、服务地址和连接选项"),
		Responses:   responses(200, dataResponse("ChatFederationPeerResult", "对端已保存", 200)),
	})
	del(t, peersPath+"/{domain}", &openapi3.Operation{
		Tags: []string{"聊天管理"}, Summary: "移除聊天联邦对端", Security: secure,
		Description: "需 chat:federation-view 和 chat:federation-manage 权限。",
		Parameters:  openapi3.Parameters{pathStrParam("domain", "对端的联邦域名"), csrfHeaderParam()},
		Responses:   responses(200, dataResponse("ChatFederationPeerResult", "对端已移除", 200)),
	})
}
