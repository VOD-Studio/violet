package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerPostPaths 注册文章接口：前台公开（列表/详情/浏览）+ 后台管理 CRUD。
//
// 注意：同一 path 的多方法（如 /admin/posts/{id} 的 GET/PUT/DELETE）用
// get/put/del helper 注册，会合并到同一 PathItem，避免 Paths.Set 覆盖。
func registerPostPaths(t *openapi3.T) {
	// ---- schema ----
	registerSchema(t, "PostViewDTO", openapi3.Schemas{
		"id":         reqStr("浏览事件序号（十进制字符串）"),
		"ip_address": reqStr("请求 IP，未记录时为空"),
		"user_agent": reqStr("请求 User-Agent，未记录时为空"),
		"created_at": reqStr("访问时间（RFC3339）"),
	})
	registerSchema(t, "PostSeriesDTO", openapi3.Schemas{
		"id":         reqStr("系列 ID（UUID）"),
		"slug":       reqStr("系列 URL slug"),
		"title":      reqStr("系列标题"),
		"chapter_no": optInt("在系列管理视角下的连续章序（1 起）"),
	}, "id", "slug", "title")
	registerSchema(t, "PostStatusCountsDTO", openapi3.Schemas{
		"all":       optInt64("未软删除的文章总数"),
		"published": optInt64("已发布文章数"),
		"draft":     optInt64("草稿数"),
		"scheduled": optInt64("定时发布文章数"),
		"archived":  optInt64("已归档文章数"),
		"trashed":   optInt64("回收站文章数"),
	})
	registerSchema(t, "PostDTO", openapi3.Schemas{
		"id":                   reqStr("文章 ID（UUID）"),
		"title":                reqStr("标题"),
		"slug":                 reqStr("URL slug"),
		"content_md":           optStr("Markdown 原文"),
		"content_html":         optStr("渲染后 HTML"),
		"excerpt":              optStr("摘要"),
		"cover_image":          optStr("封面图 URL"),
		"canonical_url":        optStr("转载来源 http(s) URL，原创文章不返回"),
		"status":               strEnum("状态", "draft", "scheduled", "published", "archived"),
		"author_id":            reqStr("作者 ID（UUID）"),
		"view_count":           optInt("浏览数"),
		"is_featured":          optBool("是否精选"),
		"show_signature":       optBool("是否展示作者签名"),
		"allow_comments":       optBool("是否允许自由评论"),
		"allow_annotations":    optBool("是否允许划线批注"),
		"seo_title":            optStr("SEO 标题"),
		"seo_description":      optStr("SEO 描述"),
		"published_at":         optStr("发布时间（RFC3339，可空）"),
		"scheduled_at":         optStr("计划发布时间（RFC3339），仅定时文章返回"),
		"series":               &openapi3.SchemaRef{Ref: "#/components/schemas/PostSeriesDTO"},
		"edited_at":            optStr("发布后最近一次版本快照时间（RFC3339，可空）；缺省=发布后未编辑过"),
		"edited_version_count": optInt("发布后版本快照数；缺省=发布后未编辑过"),
		"reading_minutes":      optInt("按正文字数估算的阅读分钟数，至少为 1"),
		"tags":                 strArray("标签名称列表"),
		"created_at":           optStr("创建时间（RFC3339）"),
		"updated_at":           optStr("更新时间（RFC3339）"),
	})

	// 文章列表项（不含正文，避免响应过大）。ListPublished 与 ListAll 共用。
	registerSchema(t, "PostListItemDTO", openapi3.Schemas{
		"id":              reqStr("文章 ID（UUID）"),
		"slug":            reqStr("URL slug"),
		"title":           reqStr("标题"),
		"excerpt":         optStr("摘要"),
		"cover_image":     optStr("封面图 URL"),
		"status":          strEnum("状态", "draft", "scheduled", "published", "archived"),
		"is_featured":     optBool("是否精选"),
		"view_count":      optInt("浏览数"),
		"comment_count":   optInt64("已通过评论数"),
		"reading_minutes": optInt("按正文字数估算的阅读分钟数，至少为 1"),
		"published_at":    optStr("发布时间（RFC3339，可空）"),
		"scheduled_at":    optStr("计划发布时间（RFC3339），仅定时文章返回"),
		"updated_at":      optStr("最后更新时间（RFC3339）"),
		"canonical_url":   optStr("转载源 URL；缺省或空串为原创，非空为转载"),
		"series":          &openapi3.SchemaRef{Ref: "#/components/schemas/PostSeriesDTO"},
		"tags":            strArray("标签名列表"),
	}, "id", "slug", "title")

	registerSchema(t, "PublishedTagDTO", openapi3.Schemas{
		"slug":  reqStr("标签 slug"),
		"name":  reqStr("标签名称"),
		"count": optInt64("该来源下已发布且未软删除的去重文章数"),
	}, "slug", "name", "count")

	registerSchema(t, "CreatePostRequest", openapi3.Schemas{
		"title":             reqStr("标题"),
		"slug":              reqStr("URL slug"),
		"content_md":        optStr("Markdown 原文"),
		"content_html":      optStr("渲染后 HTML"),
		"excerpt":           optStr("摘要"),
		"cover_image":       optStr("封面图 URL"),
		"seo_title":         optStr("SEO 标题"),
		"seo_description":   optStr("SEO 描述"),
		"canonical_url":     optStr("转载来源 http(s) URL；传空串或 null 切回原创"),
		"tags":              strArray("标签名称列表"),
		"is_featured":       optBool("是否精选"),
		"show_signature":    optBool("是否展示作者签名"),
		"allow_comments":    optBool("是否允许自由评论（默认 true）"),
		"allow_annotations": optBool("是否允许划线批注（默认 true）"),
	}, "title", "slug")

	registerSchema(t, "ImportMarkdownRequest", openapi3.Schemas{
		"title":         reqStr("草稿标题，最多 255 个字符"),
		"slug":          optStr("精确文章 slug，须是以单连字符分隔的小写字母数字词段；省略时从标题生成并自动避重"),
		"tags":          strArray("已有标签的名称，须全部存在且不重复"),
		"series":        optStr("当前用户所有的系列 slug，追加为未分卷章节；需要 series:update 权限"),
		"cover_image":   optStr("封面 http(s) URL 或站内上传图片路径"),
		"canonical_url": optStr("转载来源 http(s) URL"),
		"content_md":    reqStr("Markdown 源码，可为空字符串；由服务端生成可编辑的 HTML"),
	}, "title", "content_md")
	t.Components.Schemas["ImportMarkdownRequest"].Value.AdditionalProperties.Has = new(false)

	registerSchema(t, "MarkdownMetadataFile", openapi3.Schemas{
		"filename":     reqStr("本地文件名，供缺少标题时使用"),
		"front_matter": reqStr("从文件提取的 YAML 元数据文本，无元数据时传空字符串"),
	}, "filename", "front_matter")
	registerSchema(t, "PrepareMarkdownImportRequest", openapi3.Schemas{
		"files": refArray("按选择顺序排列的文件元数据，不含正文或图片", "MarkdownMetadataFile"),
	}, "files")
	registerSchema(t, "PreparedMarkdownMetadata", openapi3.Schemas{
		"title":         reqStr("标题"),
		"slug":          optStr("精确文章 slug"),
		"tags":          strArray("标签名称"),
		"series":        optStr("系列 slug"),
		"cover":         optStr("封面引用，本地引用由客户端与选择的图片匹配"),
		"canonical_url": optStr("转载来源 URL"),
		"ignored":       strArray("忽略的元数据字段名"),
		"error":         optStr("此文件的元数据错误，不影响其他文件"),
	}, "title")

	registerSchema(t, "UpdatePostStatusRequest", openapi3.Schemas{
		"status":       strEnum("目标状态", "draft", "scheduled", "published", "archived"),
		"scheduled_at": optStr("目标为 scheduled 时必填，须为未来的 RFC3339 时间；其他状态不传"),
	}, "status")

	registerSchema(t, "SetFeaturedRequest", openapi3.Schemas{
		"is_featured": optBool("是否精选"),
	}, "is_featured")

	registerSchema(t, "ReorderPostsRequest", openapi3.Schemas{
		"expected_ids": strArray("当前相对顺序，2–100 个唯一文章 UUID"),
		"ids":          strArray("同一集合的新顺序；仅交换这些文章占用的位置"),
	}, "expected_ids", "ids")

	registerSchema(t, "ImportURLRequest", openapi3.Schemas{
		"url":                reqStr("远程网页 URL，仅限 http/https"),
		"ai_restore_formula": optBool("是否用 LLM 反推无源码公式的 LaTeX（需管理员配置 llm_*）"),
	}, "url", "ai_restore_formula")

	registerSchema(t, "ImportResultDTO", openapi3.Schemas{
		"title":           optStr("文章正文标题（og:title → JSON-LD → 首个 H1 → <title> 兜底）"),
		"html":            optStr("提取出的正文 HTML"),
		"excerpt":         optStr("摘要（SEO description → readability 自动提取的正文首段）"),
		"seo_title":       optStr("SEO 标题，社交分享用（twitter:title → og:title）"),
		"seo_description": optStr("SEO 描述（meta description → og:description → twitter:description）"),
	})
	// warnings 字段单独注册（字符串数组）
	t.Components.Schemas["ImportResultDTO"].Value.Properties["warnings"] = &openapi3.SchemaRef{
		Value: &openapi3.Schema{
			Type:        &openapi3.Types{openapi3.TypeArray},
			Items:       &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeString}}},
			Description: "非致命提示（如 AI 还原失败的公式数）",
		},
	}

	registerSchema(t, "SlugifyPostRequest", openapi3.Schemas{
		"title": reqStr("文章标题（中文走无声调全拼转 ASCII）"),
	}, "title")

	registerSchema(t, "SlugResultDTO", openapi3.Schemas{
		"slug": reqStr("生成的 URL slug（[a-z0-9-]，冲突时 Create/Update 再追加序号）"),
	})

	// 归档文章项（精简字段，不含正文）
	registerSchema(t, "ArchiveItemDTO", openapi3.Schemas{
		"id":           reqStr("文章 ID（UUID）"),
		"slug":         reqStr("URL slug"),
		"title":        reqStr("标题"),
		"excerpt":      optStr("摘要"),
		"cover_image":  optStr("封面图 URL"),
		"tags":         strArray("标签名列表"),
		"published_at": reqStr("发布时间（RFC3339）"),
	}, "id", "slug", "title", "published_at")

	// 某年的归档数据
	registerSchema(t, "ArchiveYearDTO", openapi3.Schemas{
		"year":  optInt("年份"),
		"count": optInt("该年文章数"),
		"items": refArray("该年全部文章（倒序）", "ArchiveItemDTO"),
	})

	registerSchema(t, "ArchiveMonthDTO", openapi3.Schemas{
		"year":  optInt("年份"),
		"month": optInt("月份（1–12）"),
		"count": optInt("该月文章数"),
	})

	// 归档索引
	registerSchema(t, "ArchiveIndexDTO", openapi3.Schemas{
		"years":  intArray("含已发布文章的年份列表（倒序）"),
		"months": refArray("含已发布文章的月份与篇数（倒序）", "ArchiveMonthDTO"),
	})

	// 文章版本快照
	registerSchema(t, "PostVersionDTO", openapi3.Schemas{
		"id":         reqStr("版本 ID（UUID）"),
		"post_id":    reqStr("文章 ID（UUID）"),
		"title":      reqStr("标题"),
		"content_md": optStr("Markdown 原文（列表接口可能不返回）"),
		"tags":       strArray("标签列表"),
		"author_id":  reqStr("操作者 ID（UUID）"),
		"summary":    reqStr("快照备注/摘要"),
		"created_at": reqStr("生成时间（RFC3339）"),
	})

	// 搜索结果项
	registerSchema(t, "SearchPostItemDTO", openapi3.Schemas{
		"id":           reqStr("文章 ID（UUID）"),
		"slug":         reqStr("URL slug"),
		"title":        reqStr("标题"),
		"status":       strEnum("文章状态", "draft", "scheduled", "published", "archived"),
		"tags":         strArray("标签列表"),
		"snippet":      optStr("命中片段摘要"),
		"updated_at":   reqStr("更新时间（RFC3339）"),
		"cover_image":  optStr("封面图 URL；没有封面时缺省"),
		"published_at": optStr("发布时间（RFC3339）"),
	})

	// 批注块计数（/posts/{postId}/annotations/summary）
	registerSchema(t, "AnnotationBlockAuthorDTO", openapi3.Schemas{
		"name":       reqStr("评论者展示名"),
		"avatar_url": reqStr("头像地址；空串表示未设置"),
		"is_ai":      optBool("是否 MCP/AI agent；与同名真人区分，前端角标/气泡筛选键"),
	})
	registerSchema(t, "AnnotationBlockRangeDTO", openapi3.Schemas{
		"start":       optInt("起始偏移（块内字符位，0-based）"),
		"end":         optInt("结束偏移（块内字符位，exclusive）"),
		"is_ai":       optBool("是否为 AI 自署名批注"),
		"is_author":   optBool("该划线是否由文章 Owner 本人发出；匿名批注恒为 false"),
		"author_name": reqStr("发表时的原始署名；AI 用于对应模型展示颜色，不代表身份已验证"),
	})
	registerSchema(t, "AnnotationBlockCountDTO", openapi3.Schemas{
		"block_id": reqStr("块 ID（对应正文的锚点块）"),
		"count":    optInt64("该块批注数"),
		"authors":  refArray("该块批注评论者（按首次批注先后去重，至多 5 位）", "AnnotationBlockAuthorDTO"),
		"ranges":   refArray("该块各条批注划线的块内字符区间（至多 20 条）", "AnnotationBlockRangeDTO"),
	})

	// 批量操作请求
	registerSchema(t, "PostBatchRequest", openapi3.Schemas{
		"ids": strArray("文章 ID 列表（至少 1 篇）"),
		"action": strEnum("批量动作",
			"delete", "hard_delete", "publish", "archive", "restore", "feature", "unfeature"),
	}, "ids", "action")

	registerSchema(t, "PostBatchResponse", openapi3.Schemas{
		"affected": optInt("受影响文章数"),
	})

	// ============ 前台公开 ============

	get(t, "/posts", &openapi3.Operation{
		Tags:    []string{"文章"},
		Summary: "已发布文章列表",
		Description: "获取已发布文章列表（offset 分页）。前台 limit 上限为 50。" +
			"可按 tag slug 与 source 联合过滤，仅返回未软删除文章。默认精选（置顶）优先，再按 sort_order ASC,published_at DESC,id DESC 排序；sort=latest 只按 published_at DESC,id DESC。公开文章不含后台系列归属。",
		Parameters: openapi3.Parameters{
			pageParam(), limitParam(50), queryStrParam("tag", "按标签 slug 过滤"), postSourceParam(),
			queryStrParam("sort", "latest 按发布时间倒序；省略时按置顶和手动顺序"),
		},
		Responses: responses(
			200, dataArrayResponse("PostListItemDTO", "已发布文章列表", 200, true),
			400, errorResponse("无效的文章来源或排序"),
		),
	})

	get(t, "/posts/filters/tags", &openapi3.Operation{
		Tags:        []string{"文章"},
		Summary:     "公开文章标签筛选项",
		Description: "统计指定来源下已发布且未软删除的文章，不受 tag 参数影响；每篇文章对同一标签只计一次，零计数不返回，按 count DESC,slug ASC 排序。",
		Parameters:  openapi3.Parameters{postSourceParam()},
		Responses: responses(
			200, dataArrayResponse("PublishedTagDTO", "公开标签计数", 200, false),
			400, errorResponse("无效的文章来源"),
		),
	})

	get(t, "/posts/archive", &openapi3.Operation{
		Tags:    []string{"文章"},
		Summary: "归档索引",
		Description: "返回含匹配 tag/source 的已发布且未软删除文章的年份与各月篇数（倒序）。" +
			"同样的筛选条件应传给 /posts/archive/{year}。",
		Parameters: openapi3.Parameters{queryStrParam("tag", "按标签 slug 过滤"), postSourceParam()},
		Responses: responses(
			200, dataResponse("ArchiveIndexDTO", "归档索引", 200),
			400, errorResponse("无效的文章来源"),
		),
	})

	get(t, "/posts/archive/{year}", &openapi3.Operation{
		Tags:    []string{"文章"},
		Summary: "指定年份归档",
		Description: "返回指定年份匹配 tag/source 的已发布且未软删除文章精简项，按 published_at DESC,id DESC 排序。" +
			"count 为筛选后的文章数，前端按月分组展示。",
		Parameters: openapi3.Parameters{pathStrParam("year", "年份（如 2026）"), queryStrParam("tag", "按标签 slug 过滤"), postSourceParam()},
		Responses: responses(
			200, dataResponse("ArchiveYearDTO", "该年归档数据", 200),
			400, errorResponse("无效的年份或文章来源"),
		),
	})

	get(t, "/posts/{slug}", &openapi3.Operation{
		Tags:        []string{"文章"},
		Summary:     "按 slug 获取已发布文章",
		Description: "不含后台系列归属；公开系列与可见章序由 GET /series/context/{postSlug} 返回。",
		Parameters:  openapi3.Parameters{pathStrParam("slug", "文章 slug")},
		Responses: responses(
			200, dataResponse("PostDTO", "文章详情", 200),
			404, errorResponse("文章不存在或未公开"),
		),
	})

	post(t, "/posts/{id}/view", &openapi3.Operation{
		Tags:        []string{"文章"},
		Summary:     "增加浏览次数",
		Description: "记录一次文章浏览（IP 取自 X-Real-IP / X-Forwarded-For / RemoteAddr）。返回 204 无响应体。",
		Parameters: openapi3.Parameters{
			pathStrParam("id", "文章 ID（UUID）"), csrfHeaderParam(),
		},
		Responses: responses(
			204, noContentResponse("浏览次数已记录"),
		),
	})

	get(t, "/posts/search", &openapi3.Operation{
		Tags:        []string{"文章"},
		Summary:     "搜索已发布文章",
		Description: "按关键词检索标题与正文（offset 分页，limit 上限 50）。q 为空时返回空列表。",
		Parameters: append(
			openapi3.Parameters{queryStrParam("q", "搜索关键词")},
			pageParam(), limitParam(50),
		),
		Responses: responses(
			200, dataArrayResponse("SearchPostItemDTO", "搜索结果（含片段摘要）", 200, true),
		),
	})

	get(t, "/posts/{postId}/annotations/summary", &openapi3.Operation{
		Tags:    []string{"评论"},
		Summary: "批注块计数",
		Description: "按块聚合的锚点批注计数（OptionalAuth：匿名返回空列表，" +
			"登录返回带 viewer 视角的数据）。",
		Parameters: openapi3.Parameters{pathStrParam("postId", "文章 ID（UUID）")},
		Responses: responses(
			200, dataArrayResponse("AnnotationBlockCountDTO", "各块批注数", 200, false),
		),
	})

	// ============ 后台管理（管理员）============

	get(t, "/admin/posts", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "所有文章列表",
		Description: "需 post:view。支持状态、关键词、多标签、系列、来源筛选及排序。pagination.total 是当前筛选条件命中的总篇数。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pageParam(), limitParam(100),
			&openapi3.ParameterRef{Value: &openapi3.Parameter{
				Name: "status", In: openapi3.ParameterInQuery,
				Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
					Type: &openapi3.Types{openapi3.TypeString}, Enum: []any{"draft", "scheduled", "published", "archived", "trashed"},
				}},
				Description: "按状态过滤",
			}},
			queryStrParam("keyword", "按标题、slug、摘要或正文搜索；空格分词取交集"),
			queryStrParam("tags", "按标签 slug 逗号分隔取交集"),
			postSourceParam(),
			queryStrParam("series_id", "按所属系列 UUID 过滤；传 none 仅看未归属系列的文章"),
			queryStrParam("sort", "排序字段：manual（默认）/ updated_at / view_count / comment_count"),
			queryStrParam("order", "排序方向：desc（默认）/ asc"),
			queryStrParam("scheduled_from", "计划时间下限（含，RFC3339），仅在 status=scheduled 时与 scheduled_before 成对使用"),
			queryStrParam("scheduled_before", "计划时间上限（不含，RFC3339），须晚于 scheduled_from"),
		},
		Responses: responses(
			200, dataArrayResponse("PostListItemDTO", "文章列表", 200, true),
			400, errorResponse("筛选或排序参数无效"),
		),
	})

	get(t, "/admin/posts/counts", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "文章状态计数",
		Description: "需 post:view。汇总全部未删除文章及各状态、回收站的数量。",
		Security:    securityAdmin(),
		Responses: responses(
			200, dataResponse("PostStatusCountsDTO", "各状态数量", 200),
		),
	})

	get(t, "/admin/posts/{id}/views", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "文章浏览记录",
		Description: "需 post:view 权限。仅返回该文章实际持久化的浏览事件（含回收站文章），按 created_at DESC,id ASC 稳定分页。pagination.total 为记录总量，可能与文章累计 view_count 不同；不补造历史事件。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "文章 ID（UUID）"), pageParam(), limitParam(100)},
		Responses: responses(
			200, dataArrayResponse("PostViewDTO", "浏览记录", 200, true),
			400, errorResponse("文章 ID 无效"),
			401, errorResponse("未登录"),
			403, errorResponse("无权查看浏览记录"),
			404, errorResponse("文章不存在或已彻底删除"),
		),
	})

	get(t, "/admin/posts/{id}", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "文章详情",
		Description: "按 ID 获取文章（后台）。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "文章 ID（UUID）")},
		Responses: responses(
			200, dataResponse("PostDTO", "文章详情", 200),
			404, errorResponse("文章不存在"),
		),
	})

	post(t, "/admin/posts", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "创建文章",
		Description: "创建文章，作者为当前登录用户。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("CreatePostRequest", true, "文章内容"),
		Responses: responses(
			201, dataResponse("PostDTO", "新建文章", 201),
			400, errorResponse("请求参数错误"),
		),
	})

	post(t, "/admin/posts/import-markdown/prepare", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "批量解析本地 Markdown 文件的元数据",
		Description: "需要 post:create。只解析文件名和 YAML，不抓取资源、不写入数据库；逐文件返回结果。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("PrepareMarkdownImportRequest", true, "待解析的文件元数据"),
		Responses: responses(
			200, dataArrayResponse("PreparedMarkdownMetadata", "按输入顺序返回每个文件的元数据或错误", 200, false),
			400, errorResponse("请求参数错误"),
			403, errorResponse("缺少 post:create 权限"),
		),
	})

	post(t, "/admin/posts/import-markdown", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "导入单篇 Markdown 为草稿",
		Description: "需要 post:create。仅接收已经解析的本地文件，不抓取 URL，不接受状态字段。文章、标签与可选系列章节一并提交，如有字段错误不创建草稿。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("ImportMarkdownRequest", true, "一个文件的正文与元数据"),
		Responses: responses(
			201, dataResponse("PostDTO", "已创建草稿", 201),
			400, errorResponse("字段格式无效、使用保留 slug、标签名或系列 slug 不存在"),
			403, errorResponse("缺少所需权限，或试图向他人的系列挂章"),
			409, errorResponse("slug 已被占用"),
		),
	})

	put(t, "/admin/posts/{id}", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "更新文章",
		Description: "更新文章内容。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathStrParam("id", "文章 ID（UUID）"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("CreatePostRequest", true, "文章内容"),
		Responses: responses(
			200, messageResponse("文章已更新"),
			404, errorResponse("文章不存在"),
		),
	})

	patch(t, "/admin/posts/{id}/status", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "更新文章状态",
		Description: "作者或有 post:publish 权限的管理员可操作。草稿设为 scheduled 后到点自动发布；定时文章可改期、转 draft 取消计划或转 published 立即发布。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathStrParam("id", "文章 ID（UUID）"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("UpdatePostStatusRequest", true, "目标状态"),
		Responses: responses(
			200, dataResponse("PostDTO", "更新后的文章", 200),
			400, errorResponse("目标状态或计划时间无效"),
			403, errorResponse("无权修改文章状态"),
			404, errorResponse("文章不存在"),
		),
	})

	patch(t, "/admin/posts/{id}/featured", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "切换文章置顶",
		Description: "复用精选标记 is_featured 设置或取消置顶，不改变普通层排序位置。需 post:publish 权限，不凭所有权放行。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathStrParam("id", "文章 ID（UUID）"), csrfHeaderParam(),
		},
		RequestBody: jsonBody("SetFeaturedRequest", true, "精选标记"),
		Responses: responses(
			200, dataResponse("PostDTO", "更新后的文章", 200),
			404, errorResponse("文章不存在"),
		),
	})

	post(t, "/admin/posts/reorder", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "保存文章分组顺序",
		Description: "需 post:publish 权限。原子交换同一置顶层中 2–100 篇未删除文章的位置，保全页外/筛选外文章；原顺序或分组变化时返回 409。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("ReorderPostsRequest", true, "原顺序与新顺序"),
		Responses: responses(
			200, messageResponse("文章顺序已保存"),
			400, errorResponse("ID 集合非法"),
			403, errorResponse("无权调整文章顺序"),
			409, errorResponse("文章已删除、顺序或置顶层已变化"),
		),
	})

	del(t, "/admin/posts/{id}", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "软删除文章",
		Description: "将文章移至回收站。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathStrParam("id", "文章 ID（UUID）"), csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("文章已移至回收站"),
			404, errorResponse("文章不存在"),
		),
	})

	post(t, "/admin/posts/{id}/restore", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "恢复文章",
		Description: "从回收站恢复文章。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathStrParam("id", "文章 ID（UUID）"), csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("文章已恢复"),
			404, errorResponse("文章不存在"),
		),
	})

	del(t, "/admin/posts/{id}/hard", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "彻底删除文章",
		Description: "物理删除文章及其关联数据。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathStrParam("id", "文章 ID（UUID）"), csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("文章已彻底删除"),
			404, errorResponse("文章不存在"),
		),
	})

	post(t, "/admin/posts/import-url", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "导入远程链接文档",
		Description: "解析远程网页正文为 HTML 返回，供编辑器「导入链接」插入。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("ImportURLRequest", true, "待解析的 URL"),
		Responses: responses(
			200, dataResponse("ImportResultDTO", "解析结果", 200),
			400, errorResponse("URL 无效或解析失败"),
		),
	})

	post(t, "/admin/posts/slugify", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "根据标题生成 URL slug",
		Description: "把标题转成 ASCII slug（中文走无声调全拼）。供前端标题输入后预填 slug 输入框。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("SlugifyPostRequest", true, "文章标题"),
		Responses: responses(
			200, dataResponse("SlugResultDTO", "生成的 slug", 200),
			400, errorResponse("标题为空或无效"),
		),
	})

	get(t, "/admin/posts/{id}/versions", &openapi3.Operation{
		Tags:        []string{"文章版本管理"},
		Summary:     "获取文章历史版本列表",
		Description: "列出指定文章的所有历史快照，倒序排列。不包含正文以减少开销。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "文章 ID（UUID）")},
		Responses: responses(
			200, dataArrayResponse("PostVersionDTO", "文章历史版本列表", 200, false),
		),
	})

	get(t, "/admin/posts/versions/{versionId}", &openapi3.Operation{
		Tags:        []string{"文章版本管理"},
		Summary:     "获取指定历史版本详情",
		Description: "获取指定历史版本快照详情（包含完整正文内容）。需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("versionId", "版本 ID（UUID）")},
		Responses: responses(
			200, dataResponse("PostVersionDTO", "历史版本详情", 200),
			404, errorResponse("版本不存在"),
		),
	})

	post(t, "/admin/posts/{id}/versions/{versionId}/restore", &openapi3.Operation{
		Tags:        []string{"文章版本管理"},
		Summary:     "回滚文章至指定版本",
		Description: "将当前文章内容替换为指定历史版本的内容，并在此基础上生成一条“回滚”快照。需管理员权限。",
		Security:    securityAdmin(),
		Parameters: openapi3.Parameters{
			pathStrParam("id", "文章 ID（UUID）"),
			pathStrParam("versionId", "版本 ID（UUID）"),
			csrfHeaderParam(),
		},
		Responses: responses(
			200, messageResponse("已回滚到指定版本"),
			404, errorResponse("文章或版本不存在"),
			400, errorResponse("请求参数错误或历史版本不属于该文章"),
		),
	})

	post(t, "/admin/posts/batch", &openapi3.Operation{
		Tags:        []string{"文章管理"},
		Summary:     "批量操作文章",
		Description: "路由级卡 post:create，逐条的权限与状态校验在应用层完成。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("PostBatchRequest", true, "批量操作"),
		Responses: responses(
			200, dataResponse("PostBatchResponse", "受影响数量", 200),
			400, errorResponse("ids 为空或 action 非法"),
		),
	})
}

func postSourceParam() *openapi3.ParameterRef {
	parameter := queryStrParam("source", "文章来源：省略/空串/all 不过滤；original 为 canonical_url NULL 或空串；repost 为非空值；非法非空值返回 400")
	parameter.Value.Schema.Value.Enum = []any{"", "all", "original", "repost"}
	parameter.Value.Schema.Value.Default = "all"
	return parameter
}
