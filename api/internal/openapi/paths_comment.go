package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerCommentPaths 注册评论与评论反应接口。
func registerCommentPaths(t *openapi3.T) {
	// ---- schema ----
	// Picture：评论附图
	registerSchema(t, "CommentPicture", openapi3.Schemas{
		"url":    reqStr("图片 URL"),
		"width":  optInt("宽度"),
		"height": optInt("高度"),
		"size":   optInt64("字节数"),
	})

	// CommentAnchor：批注锚点五元组。新锚点按当前已发布正文验收；存量锚点读取不重新校验。
	registerSchema(t, "CommentAnchor", openapi3.Schemas{
		"block_id":        reqStr("块标识：规范块文本 trim 后 SHA-256 前 8 位 hex"),
		"start_offset":    optInt("规范块内 UTF-16 起始偏移（含）"),
		"end_offset":      optInt("规范块内 UTF-16 结束偏移（不含）"),
		"selected_text":   reqStr("所选原文；整段批注覆盖整个块"),
		"block_text_hash": reqStr("创建时规范块文本 trim 后 SHA-256 前 8 位 hex"),
	}, "block_id", "start_offset", "end_offset", "selected_text", "block_text_hash")

	// CommentDTO：前台评论读模型
	registerSchema(t, "CommentDTO", openapi3.Schemas{
		"id":             reqStr("评论 ID（UUID）"),
		"post_id":        reqStr("文章 ID（UUID）"),
		"parent_id":      optStr("实际被回复评论 ID（UUID，顶级评论省略）"),
		"thread_root_id": optStr("所属顶层线程 ID（UUID，仅回复携带；与实际回复目标分开）"),
		"reply_to_name":  optStr("实际被回复评论的作者昵称；仅目标对当前访问者可见时返回"),
		"depth":          optInt("嵌套深度（顶级为 0）"),
		"author_name":    reqStr("评论者昵称"),
		"avatar_url":     optStr("评论者头像 URL"),
		"body":           reqStr("评论内容"),
		"anchor":         optRef("批注锚点；自由评论无此字段，存量锚点保留原值", "CommentAnchor"),
		"pictures":       refArray("附图列表", "CommentPicture"),
		"is_author":      optBool("是否文章作者本人"),
		"is_ai":          optBool("是否 MCP/AI agent 发表（专用头像与 AI 徽章）"),
		"status":         strEnum("状态", "pending", "approved", "spam", "deleted"),
		"created_at":     optStr("创建时间（RFC3339）"),
	})

	// AdminCommentDTO：后台评论读模型（CommentDTO 全部字段 + 文章标题/slug）
	registerSchema(t, "AdminCommentDTO", openapi3.Schemas{
		"id":             reqStr("评论 ID（UUID）"),
		"post_id":        reqStr("文章 ID（UUID）"),
		"parent_id":      optStr("实际被回复评论 ID（UUID，顶级评论省略）"),
		"thread_root_id": optStr("所属顶层线程 ID（UUID，仅回复携带）"),
		"reply_to_name":  optStr("实际被回复评论的作者昵称"),
		"depth":          optInt("嵌套深度（顶级为 0）"),
		"author_name":    reqStr("评论者昵称"),
		"avatar_url":     optStr("评论者头像 URL"),
		"body":           reqStr("评论内容"),
		"pictures":       refArray("附图列表", "CommentPicture"),
		"is_author":      optBool("是否文章作者本人"),
		"is_ai":          optBool("是否 MCP/AI agent 发表（专用头像与 AI 徽章）"),
		"status":         strEnum("状态", "pending", "approved", "spam", "deleted"),
		"created_at":     optStr("创建时间（RFC3339）"),
		"post_title":     optStr("所属文章标题"),
		"post_slug":      optStr("所属文章 slug"),
	})

	// CreateCommentRequest
	registerSchema(t, "CreateCommentRequest", openapi3.Schemas{
		"body":         reqStr("评论内容"),
		"parent_id":    optStr("父评论 ID（UUID，顶级评论不传）；无自身锚点的回复继承父锚点，不重新验收"),
		"author_name":  reqStr("匿名评论者昵称；登录时忽略"),
		"author_email": reqStr("匿名评论者邮箱；登录时忽略"),
		"author_url":   optStr("评论者网站"),
		"avatar_url":   optStr("评论者头像 URL"),
		"anchor":       optRef("新批注锚点；需要登录，仅可指向已发布文章中唯一的非空 p/h1–h6/li/blockquote 文本块（可含行内代码、链接与公式）。不支持表格、图片块、图注、块公式、图块、代码/可运行块、嵌入卡及折叠摘要；details 正文段落可用", "CommentAnchor"),
	}, "body")

	// BatchUpdateCommentStatusRequest
	registerSchema(t, "BatchUpdateCommentStatusRequest", openapi3.Schemas{
		"ids":    strArray("评论 ID 列表（1-100 条）"),
		"status": strEnum("目标状态", "pending", "approved", "spam", "deleted"),
	}, "ids", "status")

	registerSchema(t, "CommentReactionRecentUser", openapi3.Schemas{
		"id":   reqStr("回应者用户 ID（UUID）"),
		"name": reqStr("展示名；未设置时回退用户名"),
	}, "id", "name")
	recentUsers := refArray("最近至多 3 位登录回应者，按回应时间倒序、同时间按反应 ID 倒序。访客同样可读；匿名反应计入 count 但不列名，无可展示用户时返回 []", "CommentReactionRecentUser")
	recentUsers.Value.MaxItems = new(uint64(3))

	// AggregatedReaction：聚合后的评论反应
	registerSchema(t, "AggregatedReaction", openapi3.Schemas{
		"emoji_id":     optInt32("表情 ID"),
		"emoji_name":   reqStr("表情名称"),
		"emoji_url":    reqStr("表情图片 URL"),
		"gif_url":      optStr("表情动图 URL"),
		"count":        optInt64("反应总数"),
		"self":         optBool("当前登录用户是否已反应"),
		"recent_users": recentUsers,
	}, "emoji_id", "emoji_name", "emoji_url", "count", "recent_users")

	// AddReactionRequest
	registerSchema(t, "AddReactionRequest", openapi3.Schemas{
		"emoji_id": optInt32("表情 ID"),
	}, "emoji_id")

	// BatchReactionsRequest / BatchResult
	registerSchema(t, "BatchReactionsRequest", openapi3.Schemas{
		"comment_ids": strArray("评论 ID 列表"),
	}, "comment_ids")

	registerSchema(t, "CommentReactionBatchResult", openapi3.Schemas{
		"comment_id": reqStr("评论 ID（UUID）"),
		"reactions":  refArray("该评论的聚合反应列表", "AggregatedReaction"),
	})

	// 匿名评论验证码请求
	registerSchema(t, "CommentCodeRequest", openapi3.Schemas{
		"email": reqStr("接收验证码的邮箱"),
	}, "email")

	// ============ 前台评论 ============

	get(t, "/posts/{postId}/comments", &openapi3.Operation{
		Tags:        []string{"评论"},
		Summary:     "文章评论列表",
		Description: "匿名返回 []；登录可见 approved 与自己的 pending。自由顶层列表（type=free&top_level=true）支持 sort=latest|hot，默认 latest；hot 按总回应记录数降序，同数按 created_at DESC、id DESC。批注、混合层级及回复保持原有顺序。",
		Parameters: openapi3.Parameters{
			pathStrParam("postId", "文章 ID（UUID）"),
			pageParam(), limitParam(100), commentSortParam(),
		},
		Responses: responses(
			200, dataArrayResponse("CommentDTO", "可见评论（approved 与本人 pending）", 200, true),
			400, errorResponse("sort 必须为 latest 或 hot"),
		),
	})

	post(t, "/posts/{postId}/comments", &openapi3.Operation{
		Tags:        []string{"评论"},
		Summary:     "提交评论",
		Description: "提交评论（默认 pending，待审核）。新锚点按文章当前正文与受支持文本块校验；存量锚点读取与无自身锚点的回复不再验证。受评论限流保护。",
		Parameters: openapi3.Parameters{
			pathStrParam("postId", "文章 ID（UUID）"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("CreateCommentRequest", true, "评论内容"),
		Responses: responses(
			201, dataResponse("CommentDTO", "新建评论（pending 状态）", 201),
			400, errorResponse("请求参数错误或锚点不匹配正文/节点不可批注"),
			401, errorResponse("匿名用户不能提交批注"),
			404, errorResponse("批注文章不存在、未发布或已删除"),
			500, errorResponse("文章正文暂时不可读取"),
		),
	})
	post(t, "/posts/{postId}/comments/code", &openapi3.Operation{
		Tags:        []string{"评论"},
		Summary:     "发送匿名评论验证码",
		Description: "匿名评论第一步：向邮箱发送验证码。独立限流。",
		Parameters: openapi3.Parameters{
			pathStrParam("postId", "文章 ID（UUID）"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("CommentCodeRequest", true, "邮箱"),
		Responses: responses(
			200, messageResponse("验证码已发送"),
			429, errorResponse("发送过于频繁"),
		),
	})

	get(t, "/comments/{commentId}/replies", &openapi3.Operation{
		Tags:        []string{"评论"},
		Summary:     "顶层评论的回复列表",
		Description: "扁平回复（offset 分页）。sort=asc|desc，默认 asc（最早在前）。",
		Parameters: append(
			openapi3.Parameters{pathStrParam("commentId", "顶层评论 ID（UUID）"), queryStrParam("sort", "排序方向（asc|desc，默认 asc）")},
			pageParam(), limitParam(100),
		),
		Responses: responses(
			200, dataArrayResponse("CommentDTO", "回复列表", 200, true),
		),
	})

	get(t, "/comments/latest", &openapi3.Operation{
		Tags:        []string{"评论"},
		Summary:     "全站最新已审核评论",
		Description: "公开橱窗（首页「尺素」区块）：approved 自由评论的顶层记录，按创建时间倒序，含文章标题/slug。limit 默认 3，上限 10。",
		Parameters:  openapi3.Parameters{limitParam(10)},
		Responses: responses(
			200, dataArrayResponse("AdminCommentDTO", "最新评论列表", 200, false),
		),
	})

	// ============ 评论反应 ============

	get(t, "/comments/{comment_id}/reactions", &openapi3.Operation{
		Tags:       []string{"评论反应"},
		Summary:    "获取评论反应",
		Parameters: openapi3.Parameters{pathStrParam("comment_id", "评论 ID（UUID）")},
		Responses: responses(
			200, dataArrayResponse("AggregatedReaction", "评论反应聚合列表", 200, false),
		),
	})

	post(t, "/comments/{comment_id}/reactions", &openapi3.Operation{
		Tags:        []string{"评论反应"},
		Summary:     "添加反应",
		Description: "对评论添加表情反应。受评论限流保护（公开，匿名可调）。",
		Parameters: openapi3.Parameters{
			pathStrParam("comment_id", "评论 ID（UUID）"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("AddReactionRequest", true, "表情 ID"),
		Responses: responses(
			200, messageResponse("反应已添加"),
		),
	})

	// DELETE /comments/{comment_id}/reactions/{emoji_id}（登录，非管理员）
	del(t, "/comments/{comment_id}/reactions/{emoji_id}", &openapi3.Operation{
		Tags:        []string{"评论反应"},
		Summary:     "删除反应",
		Description: "删除自己添加的反应（需登录，防匿名删除他人反应）。",
		Security:    securityCookie(),
		Parameters: openapi3.Parameters{
			pathStrParam("comment_id", "评论 ID（UUID）"),
			pathIntParam("emoji_id", "表情 ID"),
			csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("反应已移除"),
			401, errorResponse("未登录"),
		),
	})

	post(t, "/comments/reactions/batch", &openapi3.Operation{
		Tags:        []string{"评论反应"},
		Summary:     "批量获取评论反应",
		Description: "按评论 ID 批量查询反应（语义为查询，用 POST 因 body 含数组）。",
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("BatchReactionsRequest", true, "评论 ID 列表"),
		Responses: responses(
			200, dataArrayResponse("CommentReactionBatchResult", "各评论的反应汇总", 200, false),
		),
	})

	// ============ 后台评论审核（管理员）============

	patch(t, "/comments/{id}/approve", &openapi3.Operation{
		Tags:        []string{"评论管理"},
		Summary:     "审核通过",
		Description: "将评论标记为 approved。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathStrParam("id", "评论 ID（UUID）"), csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("评论已审核通过"),
			404, errorResponse("评论不存在"),
		),
	})

	patch(t, "/comments/{id}/spam", &openapi3.Operation{
		Tags:        []string{"评论管理"},
		Summary:     "标记垃圾",
		Description: "将评论标记为 spam。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathStrParam("id", "评论 ID（UUID）"), csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("评论已标记为垃圾"),
			404, errorResponse("评论不存在"),
		),
	})

	del(t, "/comments/{id}", &openapi3.Operation{
		Tags:        []string{"评论管理"},
		Summary:     "删除评论",
		Description: "删除评论。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathStrParam("id", "评论 ID（UUID）"), csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("评论已删除"),
			404, errorResponse("评论不存在"),
		),
	})

	// ============ 后台评论管理（/admin/comments）============

	get(t, "/admin/comments/pending", &openapi3.Operation{
		Tags:        []string{"评论管理"},
		Summary:     "待审核评论列表",
		Description: "获取 pending 状态评论（返回基础 CommentDTO）。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pageParam(), limitParam(100)},
		Responses: responses(
			200, dataArrayResponse("CommentDTO", "待审核评论列表", 200, true),
		),
	})

	get(t, "/admin/comments/pending/count", &openapi3.Operation{
		Tags:        []string{"评论管理"},
		Summary:     "待审核评论数量",
		Description: "返回待审核评论数量。需管理员权限。",
		Security:    securityAdmin(),
		Responses: responses(
			200, &openapi3.ResponseRef{Value: &openapi3.Response{
				Description: strPtr("待审核评论数量"),
				Content: openapi3.Content{
					"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
						Type: &openapi3.Types{openapi3.TypeObject},
						Properties: openapi3.Schemas{
							"data": {Value: &openapi3.Schema{
								Type:       &openapi3.Types{openapi3.TypeObject},
								Properties: openapi3.Schemas{"count": optInt64("待审核数量")},
							}},
							"meta": {Ref: "#/components/schemas/" + compMeta},
						},
					}}},
				},
			}},
		),
	})

	get(t, "/admin/comments/counts", &openapi3.Operation{
		Tags:        []string{"评论管理"},
		Summary:     "评论状态分布计数",
		Description: "按审核状态聚合返回评论数量，支持按 type（all/free/annotation）过滤。需 comment:view 权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			&openapi3.ParameterRef{Value: &openapi3.Parameter{
				Name: "type", In: openapi3.ParameterInQuery,
				Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
					Type: &openapi3.Types{openapi3.TypeString},
					Enum: []any{"all", "free", "annotation"},
				}},
				Description: "按评论类型过滤（全部/自由评论/批注）",
			}},
		},
		Responses: responses(
			200, &openapi3.ResponseRef{Value: &openapi3.Response{
				Description: strPtr("各审核状态评论数量"),
				Content: openapi3.Content{
					"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
						Type: &openapi3.Types{openapi3.TypeObject},
						Properties: openapi3.Schemas{
							"data": {Value: &openapi3.Schema{
								Type: &openapi3.Types{openapi3.TypeObject},
								Properties: openapi3.Schemas{
									"all":      optInt64("全部评论数"),
									"pending":  optInt64("待审评论数"),
									"approved": optInt64("已通过评论数"),
									"spam":     optInt64("垃圾评论数"),
									"deleted":  optInt64("已删除评论数"),
								},
							}},
							"meta": {Ref: "#/components/schemas/" + compMeta},
						},
					}}},
				},
			}},
		),
	})

	get(t, "/admin/comments", &openapi3.Operation{
		Tags:        []string{"评论管理"},
		Summary:     "所有评论列表",
		Description: "管理员查看所有评论，可按 status 过滤（返回 AdminCommentDTO）。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pageParam(), limitParam(100),
			&openapi3.ParameterRef{Value: &openapi3.Parameter{
				Name: "status", In: openapi3.ParameterInQuery,
				Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
					Type: &openapi3.Types{openapi3.TypeString},
					Enum: []any{"pending", "approved", "spam", "deleted"},
				}},
				Description: "按状态过滤",
			}},
		},
		Responses: responses(
			200, dataArrayResponse("AdminCommentDTO", "评论列表（含文章标题）", 200, true),
		),
	})

	get(t, "/admin/comments/{id}", &openapi3.Operation{
		Tags:        []string{"评论管理"},
		Summary:     "评论详情",
		Description: "获取评论详情（AdminCommentDTO）。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "评论 ID（UUID）")},
		Responses: responses(
			200, dataResponse("AdminCommentDTO", "评论详情", 200),
			404, errorResponse("评论不存在"),
		),
	})

	patch(t, "/admin/comments/batch-status", &openapi3.Operation{
		Tags:        []string{"评论管理"},
		Summary:     "批量更新评论状态",
		Description: "批量修改评论状态。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("BatchUpdateCommentStatusRequest", true, "评论 ID 列表与目标状态"),
		Responses: responses(
			200, &openapi3.ResponseRef{Value: &openapi3.Response{
				Description: strPtr("批量更新结果"),
				Content: openapi3.Content{
					"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
						Type: &openapi3.Types{openapi3.TypeObject},
						Properties: openapi3.Schemas{
							"data": {Value: &openapi3.Schema{
								Type:       &openapi3.Types{openapi3.TypeObject},
								Properties: openapi3.Schemas{"affected": optInt64("受影响数量")},
							}},
							"meta": {Ref: "#/components/schemas/" + compMeta},
						},
					}}},
				},
			}},
		),
	})

	post(t, "/admin/comments/{id}/reply", &openapi3.Operation{
		Tags:        []string{"评论管理"},
		Summary:     "管理员回复评论",
		Description: "以当前登录审核员身份发表直接通过的回复，可选同步审核通过父评论。需 comment:approve 权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "被回复评论 ID（UUID）"), csrfHeaderParam()},
		RequestBody: &openapi3.RequestBodyRef{Value: &openapi3.RequestBody{
			Required:    true,
			Description: "回复正文与是否同步通过父评论",
			Content: openapi3.Content{
				"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
					Type:     &openapi3.Types{openapi3.TypeObject},
					Required: []string{"body"},
					Properties: openapi3.Schemas{
						"body":           reqStr("回复正文"),
						"approve_parent": optBool("是否同步审核通过父评论"),
					},
				}}},
			},
		}},
		Responses: responses(
			201, &openapi3.ResponseRef{Value: &openapi3.Response{
				Description: strPtr("管理员回复创建成功"),
				Content: openapi3.Content{
					"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
						Type: &openapi3.Types{openapi3.TypeObject},
						Properties: openapi3.Schemas{
							"data": {Value: &openapi3.Schema{
								Type: &openapi3.Types{openapi3.TypeObject},
								Properties: openapi3.Schemas{
									"reply":           {Ref: "#/components/schemas/CommentDTO"},
									"parent_approved": optBool("本次是否同步将父评论置为 approved"),
								},
							}},
							"meta": {Ref: "#/components/schemas/" + compMeta},
						},
					}}},
				},
			}},
			400, errorResponse("参数校验失败或评论已删除"),
			404, errorResponse("评论不存在"),
		),
	})

	post(t, "/admin/comments/{id}/blacklist", &openapi3.Operation{
		Tags:        []string{"评论管理"},
		Summary:     "一键拉黑评论作者",
		Description: "将评论作者的 IP Hash、邮箱或邮箱域名加入内容风控黑名单。需 moderation:manage 权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "评论 ID（UUID）"), csrfHeaderParam()},
		RequestBody: &openapi3.RequestBodyRef{Value: &openapi3.RequestBody{
			Required:    true,
			Description: "拉黑维度与原因",
			Content: openapi3.Content{
				"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
					Type:     &openapi3.Types{openapi3.TypeObject},
					Required: []string{"kind"},
					Properties: openapi3.Schemas{
						"kind":   strEnum("拉黑维度", "ip_hash", "email", "email_domain"),
						"reason": optStr("原因说明"),
					},
				}}},
			},
		}},
		Responses: responses(
			201, messageResponse("已加入内容风控黑名单"),
			400, errorResponse("缺少对应标识或参数无效"),
			404, errorResponse("评论不存在"),
		),
	})
}
