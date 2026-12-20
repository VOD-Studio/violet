package openapi

import "github.com/getkin/kin-openapi/openapi3"

func registerNotePaths(t *openapi3.T) {
	noteType := strEnum("手记分类，未分类不代表踩坑", "unclassified", "pitfall", "idea", "excerpt")
	registerSchema(t, "NotePitfallDTO", openapi3.Schemas{
		"symptom":  reqStr("现象；未填写时为空串"),
		"cause":    reqStr("根因；未填写时为空串"),
		"remedy":   reqStr("修法；未填写时为空串"),
		"resolved": optBool("作者是否标记为已解决"),
		"code":     reqStr("可复制的代码；保留原始空格和换行"),
	}, "symptom", "cause", "remedy", "resolved", "code")
	registerSchema(t, "PublicNoteProjectDTO", openapi3.Schemas{
		"id": reqStr("项目 UUID"), "title": reqStr("项目公开名称"),
	}, "id", "title")
	nullableObject := func(name string) *openapi3.SchemaRef {
		return &openapi3.SchemaRef{Value: &openapi3.Schema{
			Type: &openapi3.Types{openapi3.TypeObject}, Nullable: true,
			AllOf: openapi3.SchemaRefs{{Ref: "#/components/schemas/" + name}},
		}}
	}
	registerSchema(t, "NoteJournalDTO", openapi3.Schemas{
		"type": noteType, "project_id": nullableStr("公开项目 UUID；null 表示取消关联"),
		"pitfall": nullableObject("NotePitfallDTO"),
	}, "type", "project_id", "pitfall")
	registerSchema(t, "NoteSaveRequest", openapi3.Schemas{
		"title":      optStr("笔记标题，可空；缺省视为空标题，最多 120 字符"),
		"content_md": reqStr("正文 Markdown 源，去空白后非空；content_html 由服务端渲染生成"),
		"tags":       strArray("标签名列表，最多 8 个；缺省视为清空标签（PUT 全量替换语义）"),
		"journal":    nullableObject("NoteJournalDTO"),
	}, "content_md")
	summaryFields := openapi3.Schemas{
		"id":           reqStr("笔记 UUID（公开地址即用 ID，标题可选故不设 slug）"),
		"author_id":    reqStr("作者 UUID"),
		"title":        reqStr("标题，空串表示无标题"),
		"status":       strEnum("笔记状态", "draft", "published"),
		"tags":         strArray("标签名列表"),
		"created_at":   reqStr("创建时间，RFC3339"),
		"updated_at":   reqStr("最近编辑时间，RFC3339"),
		"published_at": nullableStr("首次发布时间，RFC3339；从未发布为 null，发布后编辑不变"),
	}
	summaryRequired := make([]string, 0, len(summaryFields)+3)
	summaryRequired = append(summaryRequired, "id", "author_id", "title", "status", "tags", "created_at", "updated_at", "published_at")
	listFields := make(openapi3.Schemas, len(summaryFields)+2)
	for key, value := range summaryFields {
		listFields[key] = value
	}
	listFields["excerpt"] = reqStr("正文去掉 Markdown 标记后的开头，最多 80 字，超长以省略号结尾")
	listFields["journal"] = optRef("类型、关联项目与踩坑记录", "NoteJournalDTO")
	registerSchema(t, "NoteSummaryDTO", listFields, append(summaryRequired, "excerpt", "journal")...)
	registerSchema(t, "NoteTypeCountsDTO", openapi3.Schemas{
		"all":          optInt64("全部手写记录数"),
		"unclassified": optInt64("未分类（含历史记录）"),
		"pitfall":      optInt64("踩坑"),
		"idea":         optInt64("想法"),
		"excerpt":      optInt64("摘录"),
		"today":        optInt64("今天（站点时区）新记的条数，不分类型"),
	}, "all", "unclassified", "pitfall", "idea", "excerpt", "today")
	detailFields := make(openapi3.Schemas, len(summaryFields)+3)
	for key, value := range summaryFields {
		detailFields[key] = value
	}
	detailFields["content_md"] = reqStr("正文 Markdown 源")
	detailFields["content_html"] = reqStr("阅读端权威渲染源")
	detailFields["journal"] = optRef("手记时间线元数据", "NoteJournalDTO")
	registerSchema(t, "NoteDTO", detailFields, append(summaryRequired, "content_md", "content_html", "journal")...)
	registerSchema(t, "PublicNoteDTO", openapi3.Schemas{
		"id":           reqStr("笔记 UUID"),
		"title":        reqStr("标题，空串表示无标题"),
		"content_html": reqStr("阅读端权威渲染源"),
		"tags":         strArray("标签名列表"),
		"published_at": reqStr("首次发布时间，RFC3339"),
		"type":         noteType,
		"project":      nullableObject("PublicNoteProjectDTO"),
		"pitfall":      nullableObject("NotePitfallDTO"),
	}, "id", "title", "content_html", "tags", "published_at", "type", "project", "pitfall")

	secure := securityAdmin()
	get(t, "/admin/notes", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "笔记管理列表",
		Description: "分页读取笔记管理列表（含草稿），支持按状态与手写类型筛选。需 note:view 权限。",
		Security:    secure, Parameters: openapi3.Parameters{
			pageParam(), limitParam(100),
			queryStrParam("status", "状态筛选：draft 或 published，缺省返回全部状态"),
			queryStrParam("type", "手写类型：unclassified、pitfall、idea、excerpt，缺省返回全部；仓库进展不是手写类型"),
			queryStrParam("keyword", "按标题或正文包含该词筛选，不区分大小写"),
		},
		Responses: responses(200, dataArrayResponse("NoteSummaryDTO", "笔记列表", 200, true), 400, errorResponse("类型无效"), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:view 权限")),
	})
	get(t, "/admin/notes/counts", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "笔记管理各类型数量",
		Description: "按手写类型计数，遵循状态筛选，不受关键词影响；另给出今天新记的条数。仓库进展不计入。需 note:view 权限。",
		Security:    secure, Parameters: openapi3.Parameters{
			queryStrParam("status", "同列表的状态筛选"),
		},
		Responses: responses(200, dataResponse("NoteTypeCountsDTO", "各类型数量", 200), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:view 权限")),
	})
	post(t, "/admin/notes", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "创建笔记",
		Description: "创建草稿；journal 缺省时为未分类。类型为 pitfall 时必须提供踩坑字段，其他类型的 pitfall 为 null。需 note:manage 权限。",
		Security:    secure, Parameters: openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("NoteSaveRequest", true, "笔记内容"),
		Responses:   responses(201, dataResponse("NoteDTO", "新建草稿笔记", 201), 400, errorResponse("内容或标签校验失败"), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:manage 权限")),
	})
	get(t, "/admin/notes/{id}", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "笔记详情",
		Description: "读取单条笔记（含草稿与 Markdown 源）。需 note:view 权限。",
		Security:    secure, Parameters: openapi3.Parameters{pathStrParam("id", "笔记 UUID")},
		Responses: responses(200, dataResponse("NoteDTO", "笔记详情", 200), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:view 权限"), 404, errorResponse("笔记不存在")),
	})
	put(t, "/admin/notes/{id}", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "全量保存笔记",
		Description: "全量替换标题、正文与标签；journal 缺省或 null 时保留，传对象时整体替换。状态与首次发布时间不变。需 note:manage 权限。",
		Security:    secure, Parameters: openapi3.Parameters{pathStrParam("id", "笔记 UUID"), csrfHeaderParam()},
		RequestBody: jsonBody("NoteSaveRequest", true, "笔记内容"),
		Responses:   responses(200, dataResponse("NoteDTO", "保存后的笔记", 200), 400, errorResponse("内容或标签校验失败"), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:manage 权限"), 404, errorResponse("笔记不存在")),
	})
	post(t, "/admin/notes/{id}/publish", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "发布笔记",
		Description: "draft→published 单向发布并盖首次发布时间；已发布时幂等无副作用。需 note:manage 权限。",
		Security:    secure, Parameters: openapi3.Parameters{pathStrParam("id", "笔记 UUID"), csrfHeaderParam()},
		Responses: responses(200, dataResponse("NoteDTO", "发布后的笔记", 200), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:manage 权限"), 404, errorResponse("笔记不存在")),
	})
	registerSchema(t, "NotePostDraftDTO", openapi3.Schemas{
		"post_id": reqStr("转出文章的 UUID"),
		"title":   reqStr("文章当前标题"),
		"status":  strEnum("文章当前状态", "draft", "scheduled", "published", "archived"),
		"trashed": optBool("文章是否在回收站"),
	}, "post_id", "title", "status", "trashed")
	registerSchema(t, "NotePostDraftResultDTO", openapi3.Schemas{
		"post":    optRef("新建或已有的文章", "NotePostDraftDTO"),
		"created": optBool("true 为本次新建；false 表示这条手记早已转出过"),
	}, "post", "created")
	get(t, "/admin/notes/{id}/post-draft", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "手记转出的文章",
		Description: "返回这条手记转出的文章及其当前状态，回收站里的也返回；从未转出时 data 为 null。需 note:view 权限。",
		Security:    secure, Parameters: openapi3.Parameters{pathStrParam("id", "笔记 UUID")},
		Responses: responses(200, dataResponse("NotePostDraftDTO", "转出的文章，可为 null", 200), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:view 权限"), 404, errorResponse("笔记不存在")),
	})
	post(t, "/admin/notes/{id}/post-draft", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "手记转文章草稿",
		Description: "以当前用户为作者新建文章草稿：带上正文与标签，踩坑手记按现象、根因、修法、代码追加固定小节；无标题时取正文首行，再退回「手记 日期」（Asia/Shanghai）。原手记不变。一条手记只转出一篇文章：已转出过时不新建，返回 200 与那篇文章（含回收站），新建返回 201。需 note:view 与 post:create 权限。",
		Security:    secure, Parameters: openapi3.Parameters{pathStrParam("id", "笔记 UUID"), csrfHeaderParam()},
		Responses: responses(
			200, dataResponse("NotePostDraftResultDTO", "已转出过的文章", 200),
			201, dataResponse("NotePostDraftResultDTO", "新建的文章草稿", 201),
			401, errorResponse("未认证"), 403, errorResponse("缺少 note:view 或 post:create 权限"), 404, errorResponse("笔记不存在"),
		),
	})
	del(t, "/admin/notes/{id}", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "删除笔记",
		Description: "物理删除笔记（note_tags 级联清理）；状态机无撤回路径，误发走编辑或删除。需 note:manage 权限。",
		Security:    secure, Parameters: openapi3.Parameters{pathStrParam("id", "笔记 UUID"), csrfHeaderParam()},
		Responses: responses(204, noContentResponse("笔记已删除"), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:manage 权限"), 404, errorResponse("笔记不存在")),
	})
	get(t, "/notes", &openapi3.Operation{
		Tags: []string{"笔记"}, Summary: "公开笔记流",
		Description: "匿名读取已发布手记，按 published_at 与 id 复合游标倒序分页。标签、类型和公开项目条件取交集；草稿不出现。",
		Parameters: openapi3.Parameters{
			queryStrParam("cursor", "下一页不透明游标"), queryStrParam("tag", "标签 slug"),
			queryStrParam("type", "手记类型：unclassified、pitfall、idea 或 excerpt"),
			queryStrParam("project_id", "已关联的公开项目 UUID"), limitParam(50),
		},
		Responses: responses(200, dataArrayResponse("PublicNoteDTO", "公开笔记列表", 200, true), 400, errorResponse("分页游标或筛选条件非法")),
	})
	get(t, "/notes/{id}", &openapi3.Operation{
		Tags: []string{"笔记"}, Summary: "公开笔记详情",
		Description: "匿名按 ID 读取已发布笔记；草稿与无效 ID 一律 404。",
		Parameters:  openapi3.Parameters{pathStrParam("id", "笔记 UUID")},
		Responses:   responses(200, dataResponse("PublicNoteDTO", "公开笔记详情", 200), 404, errorResponse("笔记不存在")),
	})
}
