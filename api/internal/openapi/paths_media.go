package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerMediaPaths 注册媒体接口与分片上传接口。
func registerMediaPaths(t *openapi3.T) {
	// ---- schema ----
	registerSchema(t, "FileDTO", openapi3.Schemas{
		"id":                       reqStr("文件 ID（UUID）"),
		"owner_id":                 reqStr("所有者 ID（UUID）"),
		"purpose":                  optStr("用途"),
		"original_name":            optStr("原始文件名"),
		"url":                      reqStr("访问 URL"),
		"size":                     optInt64("字节数"),
		"mime_type":                optStr("MIME 类型"),
		"width":                    optInt("图片宽度"),
		"height":                   optInt("图片高度"),
		"thumbnail":                optStr("缩略图 URL"),
		"status":                   optStr("状态（ready/deleting/deleted 等）"),
		"ref_count":                optInt("权威引用计数快照"),
		"ref_verified_at":          optStr("最近一次全站引用核对确认时间（RFC3339）"),
		"last_dereferenced_at":     optStr("最后一次解除引用时间（RFC3339）"),
		"last_dereferenced_reason": optStr("最后一次解除引用原因"),
		"created_at":               optStr("创建时间（RFC3339）"),
	})

	// InitSessionResult：秒传命中时只填 instant/file_id/url；
	// 续传/新建时填 upload_id/chunk_size/total_chunks/uploaded_chunks
	registerSchema(t, "InitSessionResult", openapi3.Schemas{
		"instant":         optBool("是否秒传命中"),
		"file_id":         optStr("秒传命中时的文件 ID"),
		"url":             optStr("秒传命中时的访问 URL"),
		"upload_id":       optStr("上传会话 ID（续传/新建）"),
		"chunk_size":      optInt("分片大小"),
		"total_chunks":    optInt("总分片数"),
		"uploaded_chunks": intArray("已上传分片索引（断点续传）"),
	})

	registerSchema(t, "MergeResult", openapi3.Schemas{
		"file_id":   reqStr("文件 ID（UUID）"),
		"url":       reqStr("访问 URL"),
		"thumbnail": optStr("缩略图 URL"),
		"width":     optInt("宽度（仅图片）"),
		"height":    optInt("高度（仅图片）"),
	})

	registerSchema(t, "InitUploadSessionRequest", openapi3.Schemas{
		"fileName":       reqStr("文件名"),
		"fileSize":       optInt64("字节数，须大于0且不超过1GB"),
		"fileHash":       optStr("文件哈希（用于秒传/续传）"),
		"mimeType":       optStr("MIME 类型（缺省按扩展名推断）"),
		"chunkSize":      optInt("分片大小，≤0时默认5MiB，上限32MiB；续传以服务端原值为准"),
		"purpose":        optStr("用途（缺省 material）；聊天文件用 chat-file，上限 50 MB，只接受白名单内的类型，并按文件内容核对"),
		"clientUploadId": optStr("客户端预先生成的UUID；重试复用，可在初始化响应返回前取消"),
	}, "fileName", "fileSize")

	registerSchema(t, "CancelUploadResult", openapi3.Schemas{
		"completed": optBool("true表示正式文件先于取消提交，不能显示为已取消"),
		"file":      optRef("仅completed=true时返回，与已提交合并结果相同", "MergeResult"),
	}, "completed")
	registerSchema(t, "BatchDeleteMediaRequest", openapi3.Schemas{
		"ids": strArray("文件 ID 列表"),
	}, "ids")

	registerSchema(t, "EmojiUploadResult", openapi3.Schemas{
		"url":       reqStr("访问 URL"),
		"filename":  reqStr("文件名"),
		"size":      optInt64("字节数"),
		"mime_type": optStr("MIME 类型"),
	})

	// ============ 媒体 ============

	// GET /media/{id}（公开）
	get(t, "/media/{id}", &openapi3.Operation{
		Tags:       []string{"媒体"},
		Summary:    "媒体详情",
		Parameters: openapi3.Parameters{pathStrParam("id", "文件 ID（UUID）")},
		Responses: responses(
			200, dataResponse("FileDTO", "媒体详情", 200),
			404, errorResponse("文件不存在"),
		),
	})

	// GET /media（登录）
	get(t, "/media", &openapi3.Operation{
		Tags:        []string{"媒体"},
		Summary:     "媒体列表",
		Description: "获取当前用户的媒体文件列表。需登录。",
		Security:    securityCookie(),
		Parameters: openapi3.Parameters{
			queryStrParam("purpose", "按用途筛选"),
			queryStrParam("type", "按 MIME 大类筛选：image、video、audio、file"),
			queryStrParam("category", "按自定义分类筛选"),
			queryStrParam("keyword", "按原始文件名搜索"),
			pageParam(), limitParam(100),
		},
		Responses: responses(
			200, dataArrayResponse("FileDTO", "媒体列表", 200, true),
			401, errorResponse("未认证"),
		),
	})

	// DELETE /media/{id}（登录）
	del(t, "/media/{id}", &openapi3.Operation{
		Tags:        []string{"媒体"},
		Summary:     "删除媒体",
		Description: "删除媒体文件。需登录。",
		Security:    securityCookie(),
		Parameters: openapi3.Parameters{
			pathStrParam("id", "文件 ID（UUID）"), csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("文件已删除"),
			404, errorResponse("文件不存在"),
		),
	})

	// POST /media/batch-delete（登录）
	post(t, "/media/batch-delete", &openapi3.Operation{
		Tags:        []string{"媒体"},
		Summary:     "批量删除媒体",
		Description: "批量删除媒体文件。需登录。",
		Security:    securityCookie(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("BatchDeleteMediaRequest", true, "文件 ID 列表"),
		Responses: responses(
			200, &openapi3.ResponseRef{Value: &openapi3.Response{
				Description: strPtr("批量删除结果"),
				Content: openapi3.Content{
					"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
						Type: &openapi3.Types{openapi3.TypeObject},
						Properties: openapi3.Schemas{
							"data": {Value: &openapi3.Schema{
								Type:       &openapi3.Types{openapi3.TypeObject},
								Properties: openapi3.Schemas{"deleted": optInt("已删除数量")},
							}},
							"meta": {Ref: "#/components/schemas/" + compMeta},
						},
					}}},
				},
			}},
		),
	})

	// POST /uploads/thumbnail（登录，multipart）—— 为媒体上传缩略图
	post(t, "/uploads/thumbnail", &openapi3.Operation{
		Tags:        []string{"上传"},
		Summary:     "上传缩略图",
		Description: "为媒体文件上传缩略图（multipart/form-data，字段 file + fileId，≤10MB，仅图片）。需登录，受上传限流保护。",
		Security:    securityCookie(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: binaryBody("multipart/form-data", "缩略图文件（字段名 file）+ fileId（所属媒体 ID）"),
		Responses: responses(
			200, &openapi3.ResponseRef{Value: &openapi3.Response{
				Description: strPtr("缩略图 URL"),
				Content: openapi3.Content{
					"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
						Type: &openapi3.Types{openapi3.TypeObject},
						Properties: openapi3.Schemas{
							"data": {Value: &openapi3.Schema{
								Type:       &openapi3.Types{openapi3.TypeObject},
								Properties: openapi3.Schemas{"thumbnail": reqStr("缩略图 URL")},
							}},
							"meta": {Ref: "#/components/schemas/" + compMeta},
						},
					}}},
				},
			}},
			400, errorResponse("文件类型不允许"),
		),
	})

	// POST /uploads/replace（登录，multipart）—— 覆盖素材原图
	post(t, "/uploads/replace", &openapi3.Operation{
		Tags:        []string{"上传"},
		Summary:     "覆盖素材原图",
		Description: "用裁剪后的新文件覆盖调用者自己上传的素材记录（multipart/form-data，字段 file + fileId，≤10MB，仅图片，GIF 拒绝）。仅 owner 可覆盖，受上传限流保护。",
		Security:    securityCookie(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: binaryBody("multipart/form-data", "裁剪后新文件（字段名 file）+ fileId（目标素材 ID）"),
		Responses: responses(
			200, dataResponse("FileDTO", "更新后的素材记录", 200),
			400, errorResponse("文件类型不允许 / GIF 不支持覆盖"),
			403, errorResponse("无权操作他人文件"),
		),
	})

	// POST /uploads/emoji（登录，multipart）—— 上传表情图片（返回 URL，非创建 emoji 记录）
	post(t, "/uploads/emoji", &openapi3.Operation{
		Tags:        []string{"上传"},
		Summary:     "上传表情图片",
		Description: "上传表情图片（multipart/form-data，字段 file，≤10MB，扩展名白名单 jpg/jpeg/png/gif/webp/svg）。需登录，受上传限流保护。",
		Security:    securityCookie(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: binaryBody("multipart/form-data", "表情图片（字段名 file）"),
		Responses: responses(
			200, dataResponse("EmojiUploadResult", "上传结果", 200),
			400, errorResponse("文件类型不允许"),
		),
	})

	// GET /uploads/instant（登录）—— 秒传检查
	get(t, "/uploads/instant", &openapi3.Operation{
		Tags:        []string{"上传"},
		Summary:     "秒传检查",
		Description: "按文件哈希检查是否已存在（秒传）。需登录，受上传限流保护。",
		Security:    securityCookie(),
		Parameters: openapi3.Parameters{
			&openapi3.ParameterRef{Value: &openapi3.Parameter{
				Name: "hash", In: openapi3.ParameterInQuery, Required: true,
				Schema:      &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeString}}},
				Description: "文件哈希（必填）",
			}},
		},
		Responses: responses(
			200, &openapi3.ResponseRef{Value: &openapi3.Response{
				Description: strPtr("秒传检查结果"),
				Content: openapi3.Content{
					"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
						Type: &openapi3.Types{openapi3.TypeObject},
						Properties: openapi3.Schemas{
							"data": {Value: &openapi3.Schema{
								Type: &openapi3.Types{openapi3.TypeObject},
								Properties: openapi3.Schemas{
									"file":   {Ref: "#/components/schemas/FileDTO", Value: &openapi3.Schema{Description: "命中的文件（存在时）"}},
									"exists": optBool("是否已存在"),
								},
							}},
							"meta": {Ref: "#/components/schemas/" + compMeta},
						},
					}}},
				},
			}},
			400, errorResponse("缺少 hash"),
		),
	})

	// ============ 分片上传（登录 + 上传限流）============

	post(t, "/uploads", &openapi3.Operation{
		Tags:        []string{"上传"},
		Summary:     "初始化上传会话",
		Description: "初始化上传会话（秒传/续传/新建）。重试复用clientUploadId；已取消ID不能复活。需登录，受上传写额度保护。",
		Security:    securityCookie(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("InitUploadSessionRequest", true, "上传会话初始化参数"),
		Responses: responses(
			200, dataResponse("InitSessionResult", "上传会话信息（秒传命中或新建/续传）", 200),
			400, errorResponse("文件名/大小不合法"),
			409, errorResponse("上传已取消、正在合并或稳定ID用于其他文件"),
		),
	})

	put(t, "/uploads/{uploadId}/chunks/{index}", &openapi3.Operation{
		Tags:        []string{"上传"},
		Summary:     "上传单个分片",
		Description: "上传单个分片（原始二进制 body，≤32MB）。需登录，受上传限流保护。",
		Security:    securityCookie(),
		Parameters: openapi3.Parameters{
			pathStrParam("uploadId", "上传会话 ID"),
			pathIntParam("index", "分片序号"),
			csrfHeaderParam(),
		},
		RequestBody: binaryBody("application/octet-stream", "分片二进制数据"),
		Responses: responses(
			200, messageResponse("分片已保存"),
			400, errorResponse("分片超限或序号非法"),
		),
	})

	post(t, "/uploads/{uploadId}/complete", &openapi3.Operation{
		Tags:        []string{"上传"},
		Summary:     "合并所有分片",
		Description: "合并所有分片完成上传。需登录，受上传限流保护。",
		Security:    securityCookie(),
		Parameters: openapi3.Parameters{
			pathStrParam("uploadId", "上传会话 ID"), csrfHeaderParam(),
		},
		Responses: responses(
			200, dataResponse("MergeResult", "合并结果", 200),
			400, errorResponse("分片不完整"),
			409, errorResponse("取消先于完成提交，未创建正式文件"),
		),
	})

	del(t, "/uploads/{uploadId}", &openapi3.Operation{
		Tags:        []string{"上传"},
		Summary:     "取消上传",
		Description: "取消会话并清理分片，不消耗上传写额度。稳定ID尚未初始化时也记录取消；完成先提交时返回completed=true及原文件，不能撤销已完成文件。需登录及CSRF。",
		Security:    securityCookie(),
		Parameters: openapi3.Parameters{
			pathStrParam("uploadId", "上传会话 ID"), csrfHeaderParam(),
		},
		Responses: responses(
			200, dataResponse("CancelUploadResult", "实际取消或已完成结果", 200),
			403, errorResponse("无权操作他人上传会话或CSRF无效"),
		),
	})

	get(t, "/uploads/{uploadId}", &openapi3.Operation{
		Tags:        []string{"上传"},
		Summary:     "查询上传状态",
		Description: "查询上传会话状态，不消耗上传写额度。需登录；取消后的会话返回409，完成后返回原文件结果。",
		Security:    securityCookie(),
		Parameters:  openapi3.Parameters{pathStrParam("uploadId", "上传会话 ID")},
		Responses: responses(
			200, dataResponse("InitSessionResult", "上传状态（含已上传分片）", 200),
			404, errorResponse("上传会话不存在"),
			409, errorResponse("会话已取消或正在合并"),
		),
	})

	// ============ admin 媒体管理 ============

	registerSchema(t, "AdminMediaQuery", openapi3.Schemas{})
	registerSchema(t, "AdminUpdateMediaRequest", openapi3.Schemas{
		"alt_text":      optStr("替代文本（缺省=不改）"),
		"category":      optStr("分类（缺省=不改）"),
		"original_name": optStr("原始文件名（缺省=不改）"),
	})

	registerSchema(t, "MediaReferenceDTO", openapi3.Schemas{
		"id":           reqStr("引用记录 ID"),
		"owner_type":   reqStr("持有者模块类型"),
		"owner_id":     reqStr("持有者实体 ID"),
		"field":        reqStr("持有字段"),
		"kind_label":   reqStr("中文来源类型标签"),
		"protection":   reqStr("保护级别：active/draft/published/history"),
		"is_protected": optBool("是否为工作稿/公开版本/可恢复历史受保护引用"),
		"owner_title":  optStr("持有者展示标题"),
		"owner_href":   optStr("后台直达路径"),
		"created_at":   optStr("创建时间"),
		"updated_at":   optStr("更新时间"),
	})

	registerSchema(t, "UnresolvedReferenceDTO", openapi3.Schemas{
		"id":                reqStr("记录 ID"),
		"owner_type":        reqStr("来源模块类型"),
		"owner_id":          reqStr("来源实体 ID"),
		"field":             reqStr("来源字段"),
		"kind_label":        reqStr("中文来源标签"),
		"owner_title":       optStr("来源标题"),
		"owner_href":        optStr("后台直达路径"),
		"raw_url":           reqStr("未归一的原始 URL"),
		"candidate_file_id": optStr("疑似匹配的素材 ID"),
		"reason":            reqStr("无法判定原因"),
		"created_at":        optStr("发现时间"),
	})

	registerSchema(t, "FileReferencesDTO", openapi3.Schemas{
		"file":                optRef("素材详情", "FileDTO"),
		"references":          refArray("持有来源列表", "MediaReferenceDTO"),
		"unresolved":          refArray("未归一疑似引用列表", "UnresolvedReferenceDTO"),
		"can_delete":          optBool("当前是否允许软删除"),
		"delete_block_reason": optStr("不可删除原因"),
	})

	registerSchema(t, "ReferenceAuditDTO", openapi3.Schemas{
		"id":               reqStr("核对批次 ID"),
		"status":           reqStr("状态：running/completed/partial/failed"),
		"started_at":       reqStr("开始时间"),
		"completed_at":     optStr("完成时间"),
		"checked_sources":  strArray("已完成核对的来源列表"),
		"scanned_files":    optInt("扫描素材总数"),
		"total_references": optInt("有效引用总数"),
		"unresolved_count": optInt("未归一路径数量"),
		"error_message":    optStr("异常信息"),
	})

	registerSchema(t, "OrphanPreviewDTO", openapi3.Schemas{
		"audit":           optRef("最近一次全站核对记录", "ReferenceAuditDTO"),
		"protection_days": optInt("当前保护期天数"),
		"page":            optInt("页码"),
		"limit":           optInt("每页条数"),
		"total":           optInt64("总候选数"),
		"unresolved":      refArray("未归一路径明细", "UnresolvedReferenceDTO"),
	})

	registerSchema(t, "DeleteBlockedItemDTO", openapi3.Schemas{
		"file_id":       reqStr("被拦截素材 ID"),
		"original_name": optStr("文件名"),
		"ref_count":     optInt("引用数"),
		"reason":        reqStr("拦截原因"),
		"references":    refArray("持有来源摘要", "MediaReferenceDTO"),
	})

	registerSchema(t, "BatchDeleteResponse", openapi3.Schemas{
		"deleted": optInt("已删除数量"),
		"skipped": optInt("跳过数量"),
		"blocked": refArray("被引用拦截的素材明细", "DeleteBlockedItemDTO"),
	})

	get(t, "/admin/media", &openapi3.Operation{
		Tags:        []string{"媒体管理"},
		Summary:     "全站媒体列表",
		Description: "需 media:view 权限。不限 owner，可按 purpose/type/category/keyword 过滤（offset 分页）。",
		Security:    securityAdmin(),
		Parameters: append(
			openapi3.Parameters{
				queryStrParam("purpose", "用途过滤"),
				queryStrParam("type", "MIME 大类过滤"),
				queryStrParam("category", "分类过滤"),
				queryStrParam("keyword", "关键词过滤"),
				{Value: openapi3.NewQueryParameter("unreferenced").WithDescription("true 时只列确认未引用的素材：可用、引用登记为零、已核对，且不是最近一次完整核对里未归一引用的候选。没有完整完成的核对时返回 409，引用不明不算零").WithSchema(openapi3.NewBoolSchema())},
			},
			pageParam(), limitParam(100),
		),
		Responses: responses(
			200, dataArrayResponse("FileDTO", "全站媒体列表", 200, true),
			409, errorResponse("还没有完整的引用核对"),
		),
	})

	get(t, "/admin/media/orphans/preview", &openapi3.Operation{
		Tags:        []string{"媒体管理"},
		Summary:     "只读孤儿素材候选预览",
		Description: "需 media:view 权限。按全站核对结果与保护期分类展示可清理/保护期内/无法判定候选及预计释放空间；预览不会修改任何内容或删除文件。",
		Security:    securityAdmin(),
		Parameters: append(
			openapi3.Parameters{
				queryStrParam("state", "候选状态筛选：all/eligible/protected/undetermined"),
				queryStrParam("protection_days", "覆盖预览保护期天数（默认 30）"),
			},
			pageParam(), limitParam(100),
		),
		Responses: responses(
			200, dataResponse("OrphanPreviewDTO", "孤儿候选预览", 200),
		),
	})

	get(t, "/admin/media/{id}/references", &openapi3.Operation{
		Tags:        []string{"媒体管理"},
		Summary:     "查询单素材持有来源",
		Description: "需 media:view 权限。列出该素材的全部权威持有来源（区分工作稿、公开版本、可恢复历史等保护态）及删除拦截状态。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "文件 ID")},
		Responses: responses(
			200, dataResponse("FileReferencesDTO", "素材持有来源详情", 200),
			404, errorResponse("文件不存在"),
		),
	})

	post(t, "/admin/media/references/reconcile", &openapi3.Operation{
		Tags:        []string{"媒体管理"},
		Summary:     "触发全站素材引用核对与存量回填",
		Description: "需 media:delete 权限。幂等扫描全站已登记来源表回填权威引用并更新核对状态，不删除任何文件。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		Responses: responses(
			200, dataResponse("ReferenceAuditDTO", "核对结果", 200),
			409, errorResponse("已有核对任务正在执行"),
		),
	})

	patch(t, "/admin/media/{id}", &openapi3.Operation{
		Tags:        []string{"媒体管理"},
		Summary:     "更新媒体元信息",
		Description: "需 media:upload 权限。PATCH 语义：缺省字段不改。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "文件 ID"), csrfHeaderParam()},
		RequestBody: jsonBody("AdminUpdateMediaRequest", true, "可更新字段"),
		Responses: responses(
			200, dataResponse("FileDTO", "更新后的媒体", 200),
			404, errorResponse("文件不存在"),
		),
	})

	del(t, "/admin/media/{id}", &openapi3.Operation{
		Tags:        []string{"媒体管理"},
		Summary:     "软删除无引用媒体",
		Description: "需 media:delete 权限。事务内行锁复核权威引用，在用时返回 409 并指出持有来源，无引用时软删除为 deleted 延迟清理态。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "文件 ID"), csrfHeaderParam()},
		Responses: responses(
			200, messageResponse("文件已删除"),
			404, errorResponse("文件不存在"),
			409, errorResponse("素材正在被引用或占用"),
		),
	})

	post(t, "/admin/media/batch-delete", &openapi3.Operation{
		Tags:        []string{"媒体管理"},
		Summary:     "批量软删除媒体",
		Description: "需 media:delete 权限。返回实际删除数、跳过数及被引用拦截明细。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("BatchDeleteMediaRequest", true, "文件 ID 列表"),
		Responses: responses(
			200, dataResponse("BatchDeleteResponse", "批量删除结果", 200),
			400, errorResponse("ids 为空"),
		),
	})
}
