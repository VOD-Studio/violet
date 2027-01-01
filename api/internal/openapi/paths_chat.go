package openapi

import (
	"github.com/getkin/kin-openapi/openapi3"

	domainchat "violet-api/internal/domain/chat"
)

// registerChatPaths 注册聊天资源、事件流和 Web Push 订阅契约。
func registerChatPaths(t *openapi3.T) {
	registerSchema(t, "ChatSiteBadgeDTO", openapi3.Schemas{
		"label": reqStr("来源站点自定义的身份展示文案"),
		"tone":  optStr("可选色调提示：neutral、accent、warning 或 danger"),
	}, "label")
	registerSchema(t, "ChatUserDTO", openapi3.Schemas{
		"id":            reqStr("用户 ID"),
		"username":      reqStr("用户名"),
		"display_name":  reqStr("展示名"),
		"avatar_url":    optStr("头像地址"),
		"is_bot":        optBool("是否为自动账号；停用后仍保留身份"),
		"is_site_owner": optBool("是否为站长（root 账号）"),
		"federation_id": optStr("跨站用户的联邦地址"),
		"site_badges":   refArray("用户在所属站点上的展示身份徽标（仅展示，不作为权限依据）", "ChatSiteBadgeDTO"),
	})
	registerSchema(t, "ChatBotSourceDTO", openapi3.Schemas{
		"title": reqStr("标题"),
		"url":   reqStr("http 或 https 地址"),
	})
	registerSchema(t, "ChatBotStepTaskDTO", openapi3.Schemas{
		"title":       reqStr("交代的事情"),
		"status":      strEnum("running、completed 或 failed", "running", "completed", "failed"),
		"note":        optStr("正在用的功能和对象，在思考或已经结束时省略"),
		"duration_ms": optInt64("用时（毫秒）"),
	})
	registerSchema(t, "ChatBotPlanItemDTO", openapi3.Schemas{
		"title":  reqStr("要做的事"),
		"status": optStr("running、completed 或 failed；还没开始时省略"),
	})
	registerSchema(t, "ChatBotFileChangeDTO", openapi3.Schemas{
		"path":    reqStr("文件路径"),
		"added":   optInt("增加的行数"),
		"removed": optInt("删除的行数"),
		"diff":    optStr("改动内容，每行以 +、- 或空格开头，过长时截断"),
	})
	registerSchema(t, "ChatBotChoiceDTO", openapi3.Schemas{
		"title":  reqStr("答案，选中后作为普通消息发出"),
		"detail": optStr("补充说明"),
	})
	registerSchema(t, "ChatBotApprovalDTO", openapi3.Schemas{
		"id":         reqStr("编号，决定时放进路径"),
		"user_id":    optStr("由谁决定；省略时是提出要求的人"),
		"title":      reqStr("要做什么"),
		"detail":     optStr("会碰到什么、有什么影响"),
		"command":    optStr("将要执行的命令"),
		"expires_at": reqStr("过了这个时间按不同意处理"),
	})
	registerSchema(t, "ChatBotPickDTO", openapi3.Schemas{
		"kind":   strEnum("种类", domainchat.BotPickKinds...),
		"title":  reqStr("名称"),
		"note":   optStr("一行补充，例如时长、价格"),
		"reason": optStr("为什么挑它"),
		"url":    optStr("网址，来自外部，不可信"),
		"values": strArray("与 compare 一一对应的值"),
	})
	registerSchema(t, "ChatBotPicksDTO", openapi3.Schemas{
		"compare": strArray("可以放在一起比的几项的名称，不能比时省略"),
		"items":   refArray("推荐的东西", "ChatBotPickDTO"),
	})
	registerSchema(t, "ChatBotStepAttachmentDTO", openapi3.Schemas{
		"message_id": reqStr("带有它的消息"),
		"name":       optStr("文件名，图片省略"),
		"pages":      optInt("文件一共几页，数不出来时省略"),
	})
	registerSchema(t, "ChatBotToolCallDTO", openapi3.Schemas{
		"id":          optStr("调用方稳定标识，单条回复内唯一"),
		"kind":        optStr("think 表示一段思考；工具调用时省略"),
		"name":        reqStr("给用户看的名称"),
		"icon":        optStr("适合这一步的图标，例如 web、image；不认识的按普通工具显示"),
		"detail":      optStr("使用的对象，例如检索词或网址"),
		"text":        optStr("思考的内容"),
		"sources":     refArray("工具找到的内容，来自外部，不可信", "ChatBotSourceDTO"),
		"tasks":       refArray("分给几个助手同时去做的事，其他步骤省略", "ChatBotStepTaskDTO"),
		"plan":        refArray("这一步列出的计划", "ChatBotPlanItemDTO"),
		"output":      optStr("命令输出的末尾"),
		"omitted":     optInt("输出前面省略的行数"),
		"files":       refArray("这一步改动的文件", "ChatBotFileChangeDTO"),
		"attachments": refArray("这一步看的图片或文件", "ChatBotStepAttachmentDTO"),
		"status":      strEnum("running、completed 或 failed；已存记录恒有值", "running", "completed", "failed"),
		"arguments":   optStr("调用参数原文，仅早先的回复"),
		"result":      optStr("工具返回内容原文，仅早先的回复"),
		"error":       optStr("失败原因原文"),
		"duration_ms": optInt64("调用耗时（毫秒）"),
	})
	registerSchema(t, "ChatBotReplyDTO", openapi3.Schemas{
		"status":                    reqStr("pending、thinking、streaming、completed 或 failed"),
		"thinking":                  optStr("早先回复的思考内容，后台允许展示时才有"),
		"thinking_default_expanded": optBool("思考内容是否默认展开"),
		"tool_calls":                refArray("生成过程，按先后排列；没有时省略", "ChatBotToolCallDTO"),
		"model":                     optStr("用的模型，没有给出时省略"),
		"tokens":                    optInt64("用了多少 token"),
		"duration_ms":               optInt64("一共用了多久（毫秒）"),
		"stoppable":                 optBool("还在写，并且能让它停下"),
		"stopped_by_user":           optBool("failed 时表示是有人让它停下的"),
		"problem":                   optStr("没有写完的原因"),
		"reason":                    optStr("原因的类别：model、quota、length、approval 或 timeout"),
		"resets_at":                 optStr("额度恢复的时间，reason 为 quota 时可能有"),
		"choices":                   refArray("反问时给出的现成答案，问题在正文里", "ChatBotChoiceDTO"),
		"approval":                  &openapi3.SchemaRef{Ref: "#/components/schemas/ChatBotApprovalDTO"},
		"picks":                     &openapi3.SchemaRef{Ref: "#/components/schemas/ChatBotPicksDTO"},
		"revision":                  optInt64("累计更新版本"),
		"updated_at":                reqStr("最近上报时间"),
	})
	registerSchema(t, "ChatMemberDTO", openapi3.Schemas{
		"user":            &openapi3.SchemaRef{Ref: "#/components/schemas/ChatUserDTO"},
		"role":            reqStr("owner、admin 或 member"),
		"joined_at":       reqStr("RFC3339 时间"),
		"is_muted":        optBool("当前用户是否静音该会话"),
		"online":          optBool("成员当前是否在线；隐身成员对其他人恒为 false，机器人不计在线"),
		"can_speak":       optBool("成员当前是否允许在本会话发言；被禁言为 false"),
		"silenced_until":  optStr("禁言截止时间（RFC3339）；未禁言或永久禁言时省略"),
		"silenced_reason": optStr("禁言原因说明；未禁言或未填写时省略"),
		"description":     optStr("机器人成员的一句话简介；会话列表不返回"),
		"invited_by":      &openapi3.SchemaRef{Ref: "#/components/schemas/ChatUserDTO"},
	})
	registerSchema(t, "ChatBotCommand", openapi3.Schemas{
		"name":             reqStr("命令名称，不含开头的斜杠"),
		"aliases":          strArray("同样能用的其他写法，例如中文名"),
		"description":      optStr("作用"),
		"source":           optStr("提供它的插件名称，机器人自己的命令没有"),
		"admin":            optBool("只有网站管理员能用"),
		"requires_mention": optBool("要同时 @ 机器人才执行"),
	}, "name")
	registerSchema(t, "ChatBotCommandsDTO", openapi3.Schemas{
		"bot":      &openapi3.SchemaRef{Ref: "#/components/schemas/ChatUserDTO"},
		"commands": refArray("它在这个会话里接受的命令", "ChatBotCommand"),
	}, "bot", "commands")
	registerSchema(t, "ChatVideoQualityDTO", openapi3.Schemas{
		"quality": strEnum("哪一档清晰度，original 是原片", "original", "1080p", "720p", "480p"),
		"url":     optStr("这一档的地址；省略时发送者还没传完"),
		"size":    optInt64("文件字节数；还没传完时省略"),
	}, "quality")
	registerSchema(t, "ChatVideoQualityRequest", openapi3.Schemas{"media_id": reqStr("已上传的视频媒体 ID")}, "media_id")
	registerSchema(t, "ChatMediaDTO", openapi3.Schemas{
		"id":         reqStr("媒体 ID"),
		"url":        reqStr("读取地址；文件消息是需要登录的下载地址"),
		"thumbnail":  optStr("缩略图地址"),
		"mime_type":  reqStr("MIME 类型"),
		"size":       optInt64("字节数"),
		"width":      optInt("图片宽度"),
		"height":     optInt("图片高度"),
		"alt":        optStr("跨站媒体的替代文本"),
		"name":       optStr("文件名，仅文件消息返回"),
		"emoji_size": optStr("图片当表情显示时的尺寸，emoji 或 sticker"),
		"qualities":  refArray("视频能选的几档清晰度，从清楚到省流量，含 url 这一份；只有一档时省略", "ChatVideoQualityDTO"),
	})
	registerSchema(t, "ChatSharedTweetDTO", openapi3.Schemas{
		"external_tweet": optRef("当前 X 原文，撤回后仅返回来源占位", "ExternalTweetDTO"),
		"quoted_tweet":   optRef("一层本站引用", "QuotedTweetDTO"),
		"id":             reqStr("推文 ID"),
		"author":         &openapi3.SchemaRef{Ref: "#/components/schemas/ChatUserDTO"},
		"content":        optStr("推文正文；推文已删除时为空"),
		"images":         strArray("推文图片 URL 列表；推文已删除时为空"),
		"created_at":     optStr("推文创建时间；推文已删除时为空"),
		"is_deleted":     optBool("被分享的推文是否已被物理删除"),
	})
	registerSchema(t, "ChatMusicShareDTO", openapi3.Schemas{
		"track_id":    reqStr("音乐服务的歌曲 ID；发送时保存的快照"),
		"title":       reqStr("发送时的歌名"),
		"artists":     strArray("发送时的歌手名；无资料时为空数组"),
		"duration_ms": optInt64("歌曲时长（毫秒）"),
		"cover_url":   reqStr("公开专辑封面地址；无封面时为空串"),
	}, "track_id", "title", "artists", "duration_ms", "cover_url")
	registerSchema(t, "ChatMessageReferenceDTO", openapi3.Schemas{
		"id":          reqStr("被引用消息 ID"),
		"sender":      &openapi3.SchemaRef{Ref: "#/components/schemas/ChatUserDTO"},
		"type":        reqStr("被引用消息类型"),
		"content":     optStr("被引用文本预览"),
		"media":       &openapi3.SchemaRef{Ref: "#/components/schemas/ChatMediaDTO"},
		"is_deleted":  optBool("原消息是否已撤回或被管理员删除"),
		"is_recalled": optBool("原消息是否由发送者自己撤回"),
	})
	registerSchema(t, "ChatMessageDTO", openapi3.Schemas{
		"client_message_id": optStr("发送者可见的原始 Idempotency-Key，用于合并本地待发送消息"),
		"id":                reqStr("消息 ID"),
		"conversation_id":   reqStr("会话 ID"),
		"sender":            &openapi3.SchemaRef{Ref: "#/components/schemas/ChatUserDTO"},
		"bot_queued":        optBool("灵伴正在回答别的，答完就回这条"),
		"bot_reply":         &openapi3.SchemaRef{Ref: "#/components/schemas/ChatBotReplyDTO"},
		"type":              reqStr("text、image、video、voice、file、system、tweet_share 或 music_share"),
		"content":           optStr("文本内容；图片、视频、文件、推文分享、歌曲分享的可选配文；语音内容的文字"),
		"custom_emote":      &openapi3.SchemaRef{Ref: "#/components/schemas/CustomEmojiRefMap"},
		"media":             &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeArray}, Items: &openapi3.SchemaRef{Ref: "#/components/schemas/ChatMediaDTO"}}},
		"shared_tweet":      &openapi3.SchemaRef{Ref: "#/components/schemas/ChatSharedTweetDTO"},
		"music_share":       optRef("发送时保存的歌曲资料；读取历史不查询音乐服务", "ChatMusicShareDTO"),
		"poll":              optRef("投票；跨站房间的由持有站点计票", "ChatPollDTO"),
		"card":              optRef("外站机器人的权限申请或执行确认", "ChatFederationCard"),
		"reply_to":          &openapi3.SchemaRef{Ref: "#/components/schemas/ChatMessageReferenceDTO"},
		"forwarded_from":    &openapi3.SchemaRef{Ref: "#/components/schemas/ChatUserDTO"},
		"is_deleted":        optBool("是否已撤回或被管理员删除"),
		"is_recalled":       optBool("是否由发送者自己撤回"),
		"deleted_at":        optStr("删除时间"),
		"created_at":        reqStr("RFC3339 时间"),
	})
	registerSchema(t, "ChatConversationDTO", openapi3.Schemas{
		"id":                   reqStr("会话 ID"),
		"kind":                 strEnum("会话形态：私聊、私有房间、公开频道，或只有自己的收藏", "direct", "room", "channel", "saved"),
		"title":                reqStr("房间或频道名称；私聊为空"),
		"description":          optStr("频道简介；其它形态省略"),
		"archived_at":          optStr("频道归档时间；未归档省略"),
		"owner":                &openapi3.SchemaRef{Ref: "#/components/schemas/ChatUserDTO"},
		"only_admins_speak":    optBool("房间里只有房主、房管和灵伴能发言与点回应"),
		"slow_mode_seconds":    optInt("普通成员两次发言之间至少隔这么多秒，0 为不限"),
		"join_approval":        optBool("普通成员邀请的人要等房主或房管同意"),
		"removed":              &openapi3.SchemaRef{Ref: "#/components/schemas/ChatRemovedDTO"},
		"members":              &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeArray}, Items: &openapi3.SchemaRef{Ref: "#/components/schemas/ChatMemberDTO"}}},
		"active_replies":       refArray("灵伴还在写的回复，没有时省略", "ChatMessageDTO"),
		"last_message":         &openapi3.SchemaRef{Ref: "#/components/schemas/ChatMessageDTO"},
		"unread_count":         optInt64("当前用户未读数"),
		"is_pinned":            optBool("当前用户是否把会话置顶；置顶的排在列表前面"),
		"unread_mention_count": optInt64("当前用户未读消息中提及自己（含 @所有人）的条数"),
		"created_at":           reqStr("RFC3339 时间"),
		"updated_at":           reqStr("RFC3339 时间"),
	})
	registerSchema(t, "ChatEventDTO", openapi3.Schemas{
		"id":           reqStr("单调递增事件序号"),
		"type":         reqStr("事件类型"),
		"version":      optInt("事件契约版本"),
		"occurred_at":  reqStr("RFC3339 时间"),
		"data":         &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeObject}, AdditionalProperties: openapi3.AdditionalProperties{Has: openapi3.Ptr(true)}}},
		"custom_emote": &openapi3.SchemaRef{Ref: "#/components/schemas/CustomEmojiRefMap"},
	})
	registerSchema(t, "ChatCreateConversationRequest", openapi3.Schemas{
		"kind":            reqStr("direct、room 或 saved；saved 打开自己的收藏，没有时建立"),
		"title":           optStr("房间名称"),
		"participant_ids": strArray("其他参与者 ID"),
	}, "kind")
	registerSchema(t, "ChatRenameConversationRequest", openapi3.Schemas{
		"title": reqStr("新房间名称"),
	}, "title")
	registerSchema(t, "ChatSendMessageRequest", openapi3.Schemas{
		"type":            reqStr("text、image、video、voice、file、tweet_share 或 music_share"),
		"content":         optStr("文本消息内容或可选配文；type=voice 时是语音内容的文字，可以省略"),
		"media_ids":       strArray("图片、视频、语音或文件的媒体 ID，按输入流顺序；视频、语音和文件各只能带一个，语音上限 10 MB；文件须以 purpose=chat-file 上传，上限 50 MB"),
		"video_qualities": strArray("视频有哪几档清晰度，从清楚到省流量：第一档是 media_ids 里这份，其余随后补上；取值 original、1080p、720p、480p，不分档时省略"),
		"shared_tweet_id": optStr("分享的推文 ID"),
		"music_track_id":  optStr("type=music_share 时必填；服务端解析歌曲资料并保存快照，歌曲不存在或音乐服务未配置时返回 400，不保存消息"),
		"reply_to_id":     optStr("被引用消息 ID"),
	}, "type")
	registerSchema(t, "ChatForwardMessageRequest", openapi3.Schemas{
		"conversation_ids": strArray("目标会话 ID，1 至 20 个；有一个不能发言时整次拒绝"),
		"comment":          optStr("附带的一句话，单独成一条消息"),
		"with_source":      optBool("是否写明最初是谁说的"),
	}, "conversation_ids")
	registerSchema(t, "ChatCreatePollRequest", openapi3.Schemas{
		"question":     reqStr("问题，1 至 300 字"),
		"options":      strArray("选项，2 至 10 个，每个 1 至 100 字"),
		"multi_select": optBool("是否能选多个"),
	}, "question", "options")
	registerSchema(t, "ChatPollVoteRequest", openapi3.Schemas{"option_ids": strArray("选中的选项 ID；空数组收回自己的票，跨站房间不能收回")}, "option_ids")
	registerSchema(t, "ChatPinRequest", openapi3.Schemas{"pinned": optBool("是否置顶会话")}, "pinned")
	registerSchema(t, "ChatMessagePinDTO", openapi3.Schemas{
		"message":   &openapi3.SchemaRef{Ref: "#/components/schemas/ChatMessageDTO"},
		"pinned_by": &openapi3.SchemaRef{Ref: "#/components/schemas/ChatUserDTO"},
		"pinned_at": reqStr("RFC3339 时间"),
	}, "message", "pinned_at")
	registerSchema(t, "ChatPushSubscriptionRequest", openapi3.Schemas{
		"endpoint":     reqStr("浏览器 Push endpoint"),
		"keys":         &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeObject}, Properties: openapi3.Schemas{"p256dh": reqStr("浏览器公钥"), "auth": reqStr("浏览器认证密钥")}}},
		"show_preview": optBool("是否显示消息摘要"),
	}, "endpoint", "keys")
	registerSchema(t, "ChatBotSpeakingRequest", openapi3.Schemas{"allowed": optBool("是否允许该角色在本会话发言")})
	registerSchema(t, "ChatBotSpeakingResponse", openapi3.Schemas{"user_id": reqStr("机器人用户 ID"), "can_speak": optBool("更新后的发言权限")})
	registerSchema(t, "ChatMemberSilenceRequest", openapi3.Schemas{
		"silenced":         optBool("true 为禁言，false 为解除禁言"),
		"duration_seconds": optInt64("可选禁言时长（秒）；省略表示永久禁言，解除禁言时忽略"),
		"reason":           optStr("可选禁言原因（最多 200 字）"),
	})
	registerSchema(t, "ChatMemberRoleRequest", openapi3.Schemas{
		"role": strEnum("目标房间角色", "admin", "member"),
	}, "role")
	registerSchema(t, "ChatSettings", openapi3.Schemas{"hide_online": optBool("为 true 时对其他成员显示为离线")})
	registerSchema(t, "ChatSettingsRequest", openapi3.Schemas{"hide_online": optBool("是否对其他成员隐身；缺省表示不改")})
	registerSchema(t, "ChatMuteRequest", openapi3.Schemas{"muted": optBool("是否静音当前会话")})
	registerSchema(t, "ChatBotDecisionRequest", openapi3.Schemas{"decision": strEnum("once 这次同意，always 这次对话都同意，reject 不同意", "once", "always", "reject")}, "decision")
	registerSchema(t, "ChatPushUnsubscribeRequest", openapi3.Schemas{"endpoint": reqStr("浏览器 Push endpoint")}, "endpoint")
	registerSchema(t, "ChatMuteResponse", openapi3.Schemas{"conversation_id": reqStr("会话 ID"), "is_muted": optBool("静音状态")})
	registerSchema(t, "ChatReadRequest", openapi3.Schemas{"message_id": optStr("读到的最后一条消息 ID")})
	registerSchema(t, "ChatTypingRequest", openapi3.Schemas{"is_typing": optBool("true 表示开始/持续输入，false 表示显式停止")}, "is_typing")

	secure := securityCookie()
	get(t, "/chat/conversations", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "会话列表", Security: secure,
		Parameters: openapi3.Parameters{queryStrParam("cursor", "会话游标"), limitParam(50)},
		Responses:  responses(200, dataArrayResponse("ChatConversationDTO", "会话列表", 200, true)),
	})
	post(t, "/chat/conversations", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "创建会话", Security: secure,
		Parameters: openapi3.Parameters{csrfHeaderParam()}, RequestBody: jsonBody("ChatCreateConversationRequest", true, "会话参数"),
		Responses: responses(201, dataResponse("ChatConversationDTO", "会话详情", 201)),
	})
	get(t, "/chat/conversations/{conversationId}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "会话详情", Security: secure,
		Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID")}, Responses: responses(200, dataResponse("ChatConversationDTO", "会话详情", 200)),
	})
	patch(t, "/chat/conversations/{conversationId}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "修改房间名称", Security: secure,
		Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), csrfHeaderParam()}, RequestBody: jsonBody("ChatRenameConversationRequest", true, "仅使用 title"),
		Responses: responses(200, dataResponse("ChatConversationDTO", "会话详情", 200)),
	})
	get(t, "/chat/conversations/{conversationId}/messages", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "消息历史", Description: "带 q 或 kind 时在全部历史里找，不含已删除的和系统消息。", Security: secure,
		Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), queryStrParam("q", "正文、配文或文件名里要有的字，至多 100 字"), queryStrParam("kind", "只要这一类：media 图片和视频，file 文件和带链接的消息"), queryStrParam("cursor", "消息游标"), limitParam(50)}, Responses: responses(200, dataArrayResponse("ChatMessageDTO", "消息历史", 200, true)),
	})
	post(t, "/chat/conversations/{conversationId}/messages", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "发送消息", Security: secure,
		Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), csrfHeaderParam(), idempotencyHeaderParam()}, RequestBody: jsonBody("ChatSendMessageRequest", true, "消息参数"), Responses: responses(201, dataResponse("ChatMessageDTO", "已发送消息", 201)),
	})
	get(t, "/chat/events", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "聊天事件流", Description: "SSE 单用户事件流，支持 Last-Event-ID 断线补发。在线文本 message.updated 的 data 附带已保存的 content 与 edited_at；Bot 生成更新附带 content 与 bot_reply。补发事件仍只带 conversation_id 和 message_id，客户端应回查当前消息。", Security: secure,
		Responses: responses(200, &openapi3.ResponseRef{Value: &openapi3.Response{Description: strPtr("text/event-stream")}}),
	})
	get(t, "/chat/unread-count", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "聊天未读数", Security: secure, Responses: responses(200, dataResponse("ChatUnreadCount", "未读数", 200)),
	})
	registerSchema(t, "ChatUnreadCount", openapi3.Schemas{
		"unread_count":         optInt64("全部会话未读数"),
		"unread_mention_count": optInt64("全部会话未读提及数"),
	})
	get(t, "/chat/push/config", &openapi3.Operation{Tags: []string{"聊天通知"}, Summary: "Web Push 配置", Security: secure, Parameters: openapi3.Parameters{queryStrParam("endpoint_hash", "当前浏览器 endpoint 的 SHA-256 十六进制指纹；省略时 subscribed 为 false")}, Responses: responses(200, dataResponse("ChatPushConfig", "推送配置", 200))})
	registerSchema(t, "ChatPushConfig", openapi3.Schemas{"public_key": optStr("VAPID 公钥"), "enabled": optBool("是否启用"), "subscribed": optBool("当前用户在此浏览器是否已订阅聊天通知")})
	post(t, "/chat/push/subscription", &openapi3.Operation{Tags: []string{"聊天通知"}, Summary: "启用浏览器通知", Security: secure, Parameters: openapi3.Parameters{csrfHeaderParam()}, RequestBody: jsonBody("ChatPushSubscriptionRequest", true, "推送订阅"), Responses: responses(201, messageResponse("浏览器通知已启用"))})
	get(t, "/chat/users/{username}", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "按用户名查找用户", Security: secure, Parameters: openapi3.Parameters{pathStrParam("username", "用户名")}, Responses: responses(200, dataResponse("ChatUserDTO", "用户资料", 200))})
	get(t, "/chat/contacts", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "联系人列表", Security: secure,
		Parameters: openapi3.Parameters{queryStrParam("q", "用户名或展示名关键词"), queryStrParam("cursor", "联系人游标"), limitParam(50)},
		Responses:  responses(200, dataArrayResponse("ChatUserDTO", "联系人列表", 200, true)),
	})
	get(t, "/chat/conversations/{conversationId}/members", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "会话成员", Security: secure, Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID")}, Responses: responses(200, dataArrayResponse("ChatMemberDTO", "成员列表", 200, false))})
	get(t, "/chat/conversations/{conversationId}/commands", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "会话里可用的机器人命令", Description: "包括其他站点的机器人；没有命令或没有答复的机器人不返回。", Security: secure, Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID")}, Responses: responses(200, dataArrayResponse("ChatBotCommandsDTO", "每个机器人和它的命令", 200, false))})
	post(t, "/chat/conversations/{conversationId}/members", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "邀请成员", Security: secure, Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), csrfHeaderParam()}, RequestBody: jsonBody("ChatMemberRequest", true, "成员参数"), Responses: func() *openapi3.Responses {
		out := responses(201, messageResponse("成员已加入房间"))
		out.Set("202", messageResponse("普通成员邀请，等房主或房管同意"))
		return out
	}()})
	del(t, "/chat/conversations/{conversationId}/members/{userId}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "移出房间成员", Description: "房主能移出任何人，房管能移出普通成员和灵伴。被移出的人还能翻之前的消息，直到自己离开会话。", Security: secure,
		Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("userId", "成员用户 ID"), queryStrParam("clear_messages", "true 时一并删掉他在这里的全部消息，不能恢复"), queryStrParam("ban", "true 时以后不能再加入，只能用于本站的人"), csrfHeaderParam()},
		Responses:  responses(204, noContentResponse("成员已移出")),
	})
	patch(t, "/chat/conversations/{conversationId}/members/{userId}/speaking", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "设置角色发言权限", Description: "仅房主可调用，目标必须是机器人成员；被禁言的角色收不到本会话事件，也不能在其中发消息。", Security: secure,
		Parameters:  openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("userId", "机器人成员用户 ID"), csrfHeaderParam()},
		RequestBody: jsonBody("ChatBotSpeakingRequest", true, "发言权限"),
		Responses:   responses(200, dataResponse("ChatBotSpeakingResponse", "更新后的发言权限", 200)),
	})
	patch(t, "/chat/conversations/{conversationId}/members/{userId}/silence", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "禁言或解除禁言成员", Description: "房主、房间管理员（仅普通成员）或持有 chat:manage 权限的频道管理员可调用，支持限时/永久禁言与原因，并同步跨站持有房间。", Security: secure,
		Parameters:  openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("userId", "目标成员用户 ID"), csrfHeaderParam()},
		RequestBody: jsonBody("ChatMemberSilenceRequest", true, "禁言参数"),
		Responses:   responses(200, dataResponse("ChatMemberDTO", "更新后的成员状态", 200)),
	})
	patch(t, "/chat/conversations/{conversationId}/members/{userId}/role", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "设置房间成员角色", Description: "仅房主可调用，将非机器人成员设为房间管理员或降回普通成员，并同步跨站持有房间。", Security: secure,
		Parameters:  openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("userId", "目标成员用户 ID"), csrfHeaderParam()},
		RequestBody: jsonBody("ChatMemberRoleRequest", true, "目标角色"),
		Responses:   responses(200, dataResponse("ChatMemberDTO", "更新后的成员状态", 200)),
	})
	del(t, "/chat/conversations/{conversationId}/members/me", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "离开会话", Security: secure, Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), csrfHeaderParam()}, Responses: responses(204, noContentResponse("已离开会话"))})
	get(t, "/chat/settings", &openapi3.Operation{Tags: []string{"聊天通知"}, Summary: "读取聊天设置", Security: secure, Responses: responses(200, dataResponse("ChatSettings", "当前用户的聊天设置", 200))})
	patch(t, "/chat/settings", &openapi3.Operation{Tags: []string{"聊天通知"}, Summary: "更新聊天设置", Security: secure, Parameters: openapi3.Parameters{csrfHeaderParam()}, RequestBody: jsonBody("ChatSettingsRequest", true, "聊天设置"), Responses: responses(200, dataResponse("ChatSettings", "更新后的聊天设置", 200))})
	patch(t, "/chat/conversations/{conversationId}/mute", &openapi3.Operation{Tags: []string{"聊天通知"}, Summary: "静音会话", Security: secure, Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), csrfHeaderParam()}, RequestBody: jsonBody("ChatMuteRequest", true, "通知静音设置"), Responses: responses(200, dataResponse("ChatMuteResponse", "静音状态", 200))})
	post(t, "/chat/conversations/{conversationId}/read", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "标记会话已读", Security: secure, Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), csrfHeaderParam()}, RequestBody: jsonBody("ChatReadRequest", true, "阅读位置"), Responses: responses(200, dataResponse("ChatUnreadCount", "会话未读数", 200))})
	post(t, "/chat/conversations/{conversationId}/typing", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "上报输入状态", Description: "瞬态事件，不参与断线补发。", Security: secure, Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), csrfHeaderParam()}, RequestBody: jsonBody("ChatTypingRequest", true, "输入状态"), Responses: responses(204, noContentResponse("输入状态已上报"))})
	del(t, "/chat/conversations/{conversationId}/messages/{messageId}", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "撤回或删除消息", Description: "发送者可以撤回自己的；有 chat:manage 权限时可以删除任何人的。", Security: secure, Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("messageId", "消息 ID"), csrfHeaderParam()}, Responses: responses(204, noContentResponse("消息已删除"))})
	conversationParam := func() openapi3.Parameters {
		return openapi3.Parameters{pathStrParam("conversationId", "会话 ID")}
	}
	messageParams := func() openapi3.Parameters {
		return append(conversationParam(), pathStrParam("messageId", "消息 ID"), csrfHeaderParam())
	}
	post(t, "/chat/conversations/{conversationId}/messages/{messageId}/forward", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "转发消息", Description: "需要 Idempotency-Key（至多 80 字节）。返回新发出的消息，附带的话紧跟在各会话的转发后面。", Security: secure, Parameters: messageParams(), RequestBody: jsonBody("ChatForwardMessageRequest", true, "转发到哪里"), Responses: responses(201, dataArrayResponse("ChatMessageDTO", "新发出的消息", 201, false))})
	post(t, "/chat/conversations/{conversationId}/messages/{messageId}/collect", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "收藏消息", Description: "放进只有自己的收藏会话，第一次收藏时建立。", Security: secure, Parameters: messageParams(), Responses: responses(201, dataResponse("ChatMessageDTO", "收藏里的消息", 201))})
	post(t, "/chat/conversations/{conversationId}/messages/{messageId}/picks/{index}/collect", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "收下一样推荐", Description: "把名称、补充和网址作为一条消息放进自己的收藏，重复收下只留一条。", Security: secure, Parameters: append(messageParams(), pathStrParam("index", "第几样，从 0 开始")), Responses: responses(204, noContentResponse("已收下"))})
	post(t, "/chat/conversations/{conversationId}/messages/{messageId}/stop", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "让灵伴停下", Description: "叫它的人、房主、房管能停；频道需 chat:manage。已经写完时不报错。", Security: secure, Parameters: messageParams(), Responses: responses(204, noContentResponse("已停下"))})
	post(t, "/chat/conversations/{conversationId}/messages/{messageId}/answer-next", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "让灵伴先回这条", Description: "只有发这条消息的人可以，正在写的那条会停下。不再排队，或它正在回应别人时返回 409。", Security: secure, Parameters: messageParams(), Responses: responses(204, noContentResponse("已转达"))})
	post(t, "/chat/conversations/{conversationId}/messages/{messageId}/approvals/{approvalId}", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "决定灵伴等人同意的事", Description: "只有提出要求的人可以。已经有决定或过期时返回 409。", Security: secure, Parameters: append(messageParams(), pathStrParam("approvalId", "编号")), RequestBody: jsonBody("ChatBotDecisionRequest", true, "决定"), Responses: responses(204, noContentResponse("已转达"))})
	qualityParams := func() openapi3.Parameters {
		return append(messageParams(), pathStrParam("quality", "original、1080p、720p 或 480p"))
	}
	put(t, "/chat/conversations/{conversationId}/messages/{messageId}/videos/{quality}", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "补上视频的一档清晰度", Description: "只有发送者可以，档位须在发送时登记过。重复提交同一个文件不变，已有别的文件时返回 409。成员收到 message.updated。", Security: secure, Parameters: qualityParams(), RequestBody: jsonBody("ChatVideoQualityRequest", true, "传好的视频"), Responses: responses(204, noContentResponse("已补上"))})
	del(t, "/chat/conversations/{conversationId}/messages/{messageId}/videos/{quality}", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "放弃视频还没传的一档", Description: "只有发送者可以，已经传好的返回 409。", Security: secure, Parameters: qualityParams(), Responses: responses(204, noContentResponse("已放弃"))})
	post(t, "/chat/conversations/{conversationId}/polls", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "发起投票", Description: "房间和频道都能用，需要 Idempotency-Key。", Security: secure, Parameters: append(conversationParam(), csrfHeaderParam()), RequestBody: jsonBody("ChatCreatePollRequest", true, "问题与选项"), Responses: responses(201, dataResponse("ChatMessageDTO", "投票消息", 201))})
	put(t, "/chat/conversations/{conversationId}/messages/{messageId}/vote", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "投票", Description: "换掉之前的选择。", Security: secure, Parameters: messageParams(), RequestBody: jsonBody("ChatPollVoteRequest", true, "选中的选项"), Responses: responses(204, noContentResponse("已记下"))})
	post(t, "/chat/conversations/{conversationId}/messages/{messageId}/close-poll", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "结束投票", Description: "发起人、房主、房管能结束；频道需 chat:manage。", Security: secure, Parameters: messageParams(), Responses: responses(204, noContentResponse("已结束"))})
	get(t, "/chat/conversations/{conversationId}/pins", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "置顶消息", Description: "按消息时间正序。", Security: secure, Parameters: conversationParam(), Responses: responses(200, dataArrayResponse("ChatMessagePinDTO", "置顶消息", 200, false))})
	del(t, "/chat/conversations/{conversationId}/pins", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "取消全部置顶", Security: secure, Parameters: append(conversationParam(), csrfHeaderParam()), Responses: responses(204, noContentResponse("已取消"))})
	put(t, "/chat/conversations/{conversationId}/pins/{messageId}", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "置顶消息", Description: "私聊两个人都能，房间归房主和房管，频道需 chat:manage。至多 50 条。", Security: secure, Parameters: messageParams(), Responses: responses(204, noContentResponse("已置顶"))})
	del(t, "/chat/conversations/{conversationId}/pins/{messageId}", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "取消置顶", Security: secure, Parameters: messageParams(), Responses: responses(204, noContentResponse("已取消"))})
	patch(t, "/chat/conversations/{conversationId}/pin", &openapi3.Operation{Tags: []string{"聊天"}, Summary: "置顶会话", Description: "只影响自己的列表，至多 10 个。", Security: secure, Parameters: append(conversationParam(), csrfHeaderParam()), RequestBody: jsonBody("ChatPinRequest", true, "是否置顶"), Responses: responses(204, noContentResponse("已保存"))})
	del(t, "/chat/push/subscription", &openapi3.Operation{Tags: []string{"聊天通知"}, Summary: "关闭浏览器通知", Security: secure, Parameters: openapi3.Parameters{csrfHeaderParam()}, RequestBody: jsonBody("ChatPushUnsubscribeRequest", true, "推送订阅"), Responses: responses(204, noContentResponse("浏览器通知已关闭"))})

	// ---- 消息反应 / 已读回执 / 编辑 ----

	registerSchema(t, "ChatReactionRecentUser", openapi3.Schemas{
		"id":   reqStr("回应者用户 ID（UUID）"),
		"name": reqStr("展示名；未设置时回退用户名"),
	}, "id", "name")
	recentUsers := refArray("最近至多 3 位回应者，按回应时间倒序、同时间按反应 ID 倒序；无可展示用户时返回 []。沿用会话成员访问权限", "ChatReactionRecentUser")
	recentUsers.Value.MaxItems = new(uint64(3))

	registerSchema(t, "ChatMessageReactionDTO", openapi3.Schemas{
		"emoji_id":     optInt32("表情 ID"),
		"emoji_name":   reqStr("表情名称"),
		"emoji_url":    reqStr("表情静态图 URL"),
		"gif_url":      optStr("GIF 动图 URL（无动图时为空）"),
		"count":        optInt64("该表情的反应数量"),
		"self":         optBool("当前用户是否已添加该表情"),
		"recent_users": recentUsers,
	}, "recent_users")

	registerSchema(t, "ChatAddReactionRequest", openapi3.Schemas{
		"emoji_id": optInt32("表情 ID"),
	}, "emoji_id")

	registerSchema(t, "ChatMessageReaderDTO", openapi3.Schemas{
		"user_id":      reqStr("读者用户 ID"),
		"username":     reqStr("用户名"),
		"display_name": reqStr("展示名"),
		"avatar_url":   reqStr("头像 URL"),
		"read_at":      reqStr("读到该消息的时间（RFC3339）"),
	})

	registerSchema(t, "ChatReadPositionDTO", openapi3.Schemas{
		"user":            &openapi3.SchemaRef{Ref: "#/components/schemas/ChatUserDTO"},
		"last_message_id": optStr("最后读到的消息 ID；从未读过时不返回"),
		"last_message_at": optStr("最后读到的消息的创建时间（RFC3339）"),
		"read_at":         optStr("最近一次标记阅读的时间（RFC3339）"),
	}, "user")

	registerSchema(t, "ChatEditMessageRequest", openapi3.Schemas{
		"content":   optStr("新正文"),
		"media_ids": strArray("新附件媒体 ID 列表（全量替换）"),
	})

	get(t, "/chat/conversations/{conversationId}/messages/{messageId}/reactions", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "消息反应列表", Security: secure,
		Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("messageId", "消息 ID")},
		Responses:  responses(200, dataArrayResponse("ChatMessageReactionDTO", "按表情聚合的反应列表", 200, false)),
	})
	post(t, "/chat/conversations/{conversationId}/messages/{messageId}/reactions", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "添加消息反应", Security: secure,
		Parameters:  openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("messageId", "消息 ID"), csrfHeaderParam()},
		RequestBody: jsonBody("ChatAddReactionRequest", true, "表情 ID"),
		Responses:   responses(200, messageResponse("反应已添加")),
	})
	del(t, "/chat/conversations/{conversationId}/messages/{messageId}/reactions/{emojiId}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "移除消息反应", Security: secure,
		Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("messageId", "消息 ID"), pathIntParam("emojiId", "表情 ID"), csrfHeaderParam()},
		Responses:  responses(200, messageResponse("反应已移除")),
	})
	get(t, "/chat/conversations/{conversationId}/messages/{messageId}/readers", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "消息已读回执", Security: secure,
		Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("messageId", "消息 ID")},
		Responses:  responses(200, dataArrayResponse("ChatMessageReaderDTO", "读过该消息的成员列表", 200, false)),
	})
	get(t, "/chat/conversations/{conversationId}/read-positions", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "成员阅读位置", Description: "列出会话全部有效成员读到的位置，仅成员可见。消息创建时间早于 last_message_at，或两者相同且消息 ID 不大于 last_message_id，即为已读。", Security: secure,
		Parameters: openapi3.Parameters{pathStrParam("conversationId", "会话 ID")},
		Responses:  responses(200, dataArrayResponse("ChatReadPositionDTO", "成员阅读位置", 200, false)),
	})
	patch(t, "/chat/conversations/{conversationId}/messages/{messageId}", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "编辑已发消息", Description: "仅作者本人可编辑。", Security: secure,
		Parameters:  openapi3.Parameters{pathStrParam("conversationId", "会话 ID"), pathStrParam("messageId", "消息 ID"), csrfHeaderParam()},
		RequestBody: jsonBody("ChatEditMessageRequest", true, "新消息内容"),
		Responses:   responses(200, dataResponse("ChatMessageDTO", "编辑后的消息", 200)),
	})

	// ---- 聊天联邦 ----

	registerSchema(t, "ChatFederationPollOption", openapi3.Schemas{
		"id": reqStr("选项 ID"), "text": reqStr("选项文字"),
	}, "id", "text")
	registerSchema(t, "ChatFederationPollTally", openapi3.Schemas{
		"option_id": reqStr("选项 ID"), "votes": optInt64("票数"),
	}, "option_id", "votes")
	registerSchema(t, "ChatPollDTO", openapi3.Schemas{
		"question": reqStr("投票问题"), "options": refArray("投票选项", "ChatFederationPollOption"),
		"multi_select": optBool("允许多选"), "tally": refArray("持有站点的计票结果", "ChatFederationPollTally"),
		"total_voters": optInt64("参与人数"), "closed": optBool("投票已结束"), "ready": optBool("投票已由持有站点确认"),
		"closes_at": optStr("计划截止时间"), "ended_at": optStr("实际截止时间"),
		"mine": strArray("当前用户选中的选项 ID；跨站房间省略"),
		"voters": &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeObject}, Description: "各选项最近投票的至多 3 个人，键为选项 ID；跨站房间省略",
			AdditionalProperties: openapi3.AdditionalProperties{Schema: refArray("投票的人", "ChatUserDTO")}}},
	}, "question", "options", "multi_select", "total_voters", "closed", "ready")
	registerSchema(t, "ChatFederationCardPerson", openapi3.Schemas{
		"name": reqStr("显示名"), "avatar": optStr("头像地址"),
	}, "name")
	registerSchema(t, "ChatFederationCard", openapi3.Schemas{
		"content":  &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeObject}, Description: "Kizuna 适配接口的 CardState，交给 @violetjs/kizuna 显示"}},
		"bot":      reqStr("机器人的联邦地址"),
		"fallback": optStr("浏览器不认识这张卡片时显示的文字"),
		"people": &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeObject}, Description: "卡片里提到的人，键为联邦地址",
			AdditionalProperties: openapi3.AdditionalProperties{Schema: &openapi3.SchemaRef{Ref: "#/components/schemas/ChatFederationCardPerson"}}}},
	}, "content", "bot", "people")
	registerChatFederationPaths(t)

	// ---- 账号级聊天外观 ----

	registerSchema(t, "ChatAppearanceSelection", openapi3.Schemas{
		"avatar_frame_id": reqStr("头像框 ID;空串表示不使用,只接受素材目录中的值"),
		"avatar_charm_id": reqStr("头像挂件 ID;空串表示不使用,只接受素材目录中的值"),
		"bubble_theme_id": reqStr("气泡主题 ID;空串表示不使用,只接受素材目录中的值"),
		"badge_ids":       strArray("佩戴的徽章 ID,按展示顺序;只含已授予项,至多 3 枚"),
	}, "avatar_frame_id", "avatar_charm_id", "bubble_theme_id", "badge_ids")
	registerSchema(t, "ChatAppearanceState", openapi3.Schemas{
		"avatar_frame_id": reqStr("头像框 ID;空串表示不使用"),
		"avatar_charm_id": reqStr("头像挂件 ID;空串表示不使用"),
		"bubble_theme_id": reqStr("气泡主题 ID;空串表示不使用"),
		"badge_ids":       strArray("佩戴的徽章 ID,按展示顺序;至多 3 枚"),
		"revision":        optInt64("乐观锁版本;零表示尚未保存过外观"),
	}, "avatar_frame_id", "avatar_charm_id", "bubble_theme_id", "badge_ids", "revision")
	registerSchema(t, "ChatBadgeGrantDTO", openapi3.Schemas{
		"badge_id":   reqStr("徽章目录 ID"),
		"awarded_at": reqStr("授予时间(RFC3339)"),
		"awarded_by": optStr("授予操作者用户 ID;为空表示系统授予"),
	})

	get(t, "/chat/appearance", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "读取我的聊天外观", Security: secure,
		Responses: responses(200, dataResponse("ChatAppearanceState", "当前外观", 200)),
	})
	put(t, "/chat/appearance", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "保存我的聊天外观", Description: "全量替换;携带最近读取的 revision 做乐观并发,冲突时返回 409。", Security: secure,
		Parameters: openapi3.Parameters{csrfHeaderParam()}, RequestBody: jsonBody("ChatAppearanceState", true, "外观选择与版本"),
		Responses: responses(200, dataResponse("ChatAppearanceState", "保存后的外观", 200)),
	})
	get(t, "/chat/appearances", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "批量查询公开外观", Description: "需登录;只返回公开装饰,不含他人 revision。", Security: secure,
		Parameters: openapi3.Parameters{queryStrParam("user_ids", "逗号分隔的用户 ID,最多 50 个")},
		Responses: responses(200, &openapi3.ResponseRef{Value: &openapi3.Response{
			Description: strPtr("按用户 ID 索引的公开外观"),
			Content: openapi3.Content{
				"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
					Type: &openapi3.Types{openapi3.TypeObject},
					Properties: openapi3.Schemas{
						"data": {Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeObject}, AdditionalProperties: openapi3.AdditionalProperties{Schema: &openapi3.SchemaRef{Ref: "#/components/schemas/ChatAppearanceSelection"}}}},
						"meta": {Ref: "#/components/schemas/" + compMeta},
					},
				}}},
			},
		}}),
	})
	get(t, "/chat/badges", &openapi3.Operation{
		Tags: []string{"聊天"}, Summary: "我的徽章持有记录", Security: secure,
		Responses: responses(200, dataArrayResponse("ChatBadgeGrantDTO", "持有记录,按授予时间升序", 200, false)),
	})
}

func idempotencyHeaderParam() *openapi3.ParameterRef {
	return &openapi3.ParameterRef{Value: &openapi3.Parameter{Name: "Idempotency-Key", In: openapi3.ParameterInHeader, Required: true, Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeString}}}}}
}
