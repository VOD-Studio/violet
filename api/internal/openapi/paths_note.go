package openapi

import "github.com/getkin/kin-openapi/openapi3"

func registerNotePaths(t *openapi3.T) {
	noteType := strEnum("笔记形态分类：quick 随记、topic 主题笔记、pitfall 踩坑；保留 unclassified/idea/excerpt 兼容旧记录", "unclassified", "quick", "topic", "pitfall", "idea", "excerpt")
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
	registerSchema(t, "PublicNoteNotebookDTO", openapi3.Schemas{
		"id": reqStr("笔记本 UUID"), "title": reqStr("笔记本名称"),
	}, "id", "title")
	nullableObject := func(name string) *openapi3.SchemaRef {
		return &openapi3.SchemaRef{Value: &openapi3.Schema{
			Type: &openapi3.Types{openapi3.TypeObject}, Nullable: true,
			AllOf: openapi3.SchemaRefs{{Ref: "#/components/schemas/" + name}},
		}}
	}
	registerSchema(t, "NoteJournalDTO", openapi3.Schemas{
		"type":           noteType,
		"project_id":     nullableStr("公开项目 UUID；null 表示取消关联"),
		"notebook_id":    nullableStr("所属笔记本 UUID；null 表示移出笔记本"),
		"notebook_order": optInt64("笔记本内排序值（升序）"),
		"pitfall":        nullableObject("NotePitfallDTO"),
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
	listFields["journal"] = optRef("类型、所属笔记本、关联项目与踩坑记录", "NoteJournalDTO")
	registerSchema(t, "NoteSummaryDTO", listFields, append(summaryRequired, "excerpt", "journal")...)
	registerSchema(t, "NoteTypeCountsDTO", openapi3.Schemas{
		"all":          optInt64("全部手写记录数"),
		"quick":        optInt64("随记"),
		"topic":        optInt64("主题笔记"),
		"unclassified": optInt64("未分类（含历史记录）"),
		"pitfall":      optInt64("踩坑"),
		"idea":         optInt64("想法"),
		"excerpt":      optInt64("摘录"),
		"today":        optInt64("今天（站点时区）新记的条数，不分类型"),
	}, "all", "quick", "topic", "unclassified", "pitfall", "idea", "excerpt", "today")
	detailFields := make(openapi3.Schemas, len(summaryFields)+3)
	for key, value := range summaryFields {
		detailFields[key] = value
	}
	detailFields["content_md"] = reqStr("正文 Markdown 源")
	detailFields["content_html"] = reqStr("阅读端权威渲染源")
	detailFields["journal"] = optRef("笔记形态与归属元数据", "NoteJournalDTO")
	registerSchema(t, "NoteDTO", detailFields, append(summaryRequired, "content_md", "content_html", "journal")...)
	registerSchema(t, "PublicNoteDTO", openapi3.Schemas{
		"id":             reqStr("笔记 UUID"),
		"title":          reqStr("标题，空串表示无标题"),
		"content_html":   reqStr("阅读端权威渲染源"),
		"tags":           strArray("标签名列表"),
		"published_at":   reqStr("首次发布时间，RFC3339"),
		"updated_at":     reqStr("最近更新时间，RFC3339"),
		"section_count":  optInt64("正文 H2/H3 小节数"),
		"type":           noteType,
		"project":        nullableObject("PublicNoteProjectDTO"),
		"notebook":       nullableObject("PublicNoteNotebookDTO"),
		"notebook_order": optInt64("所属笔记本中的顺序值"),
		"pitfall":        nullableObject("NotePitfallDTO"),
	}, "id", "title", "content_html", "tags", "published_at", "updated_at", "section_count", "type", "project", "notebook", "notebook_order", "pitfall")

	registerSchema(t, "PublicNotebookDTO", openapi3.Schemas{
		"id":          reqStr("笔记本 UUID"),
		"title":       reqStr("笔记本名称"),
		"description": reqStr("笔记本简介"),
		"note_count":  optInt64("已发布笔记数"),
	}, "id", "title", "description", "note_count")
	registerSchema(t, "PublicTagCountDTO", openapi3.Schemas{
		"name":  reqStr("标签名"),
		"slug":  reqStr("标签 slug"),
		"count": optInt64("已发布笔记数"),
	}, "name", "slug", "count")
	registerSchema(t, "NoteSidebarCountsDTO", openapi3.Schemas{
		"all":     optInt64("全部已发布笔记数"),
		"quick":   optInt64("随记大类总数（含历史未分类、想法、摘录）"),
		"topic":   optInt64("主题笔记数"),
		"pitfall": optInt64("踩坑数"),
	}, "all", "quick", "topic", "pitfall")
	registerSchema(t, "NoteSidebarDTO", openapi3.Schemas{
		"counts":    optRef("类型计数", "NoteSidebarCountsDTO"),
		"notebooks": refArray("公开笔记本列表", "PublicNotebookDTO"),
		"tags":      refArray("已发布笔记标签及计数", "PublicTagCountDTO"),
	}, "counts", "notebooks", "tags")
	registerSchema(t, "PublicNotebookDetailDTO", openapi3.Schemas{
		"id":          reqStr("笔记本 UUID"),
		"title":       reqStr("笔记本名称"),
		"description": reqStr("笔记本简介"),
		"note_count":  optInt64("已发布笔记数"),
		"notes":       refArray("按阅读顺序排列的已发布笔记", "PublicNoteDTO"),
	}, "id", "title", "description", "note_count", "notes")
	registerSchema(t, "NotebookAdminDTO", openapi3.Schemas{
		"id":              reqStr("笔记本 UUID"),
		"author_id":       reqStr("创建者 UUID"),
		"title":           reqStr("笔记本名称"),
		"description":     reqStr("笔记本简介"),
		"sort_order":      optInt64("侧栏排序值（升序）"),
		"note_count":      optInt64("归属笔记总数（含草稿）"),
		"published_count": optInt64("已发布笔记数"),
		"created_at":      reqStr("创建时间，RFC3339"),
		"updated_at":      reqStr("更新时间，RFC3339"),
	}, "id", "author_id", "title", "description", "sort_order", "note_count", "published_count", "created_at", "updated_at")
	registerSchema(t, "NotebookSaveRequest", openapi3.Schemas{
		"title":       reqStr("笔记本名称，1–120 字符"),
		"description": optStr("笔记本简介，最多 2000 字符"),
	}, "title")
	registerSchema(t, "NotebookReorderRequest", openapi3.Schemas{
		"ids": strArray("按目标顺序排列的 UUID 列表"),
	}, "ids")

	secure := securityAdmin()
	get(t, "/admin/notes", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "笔记管理列表",
		Description: "分页读取笔记管理列表（含草稿），支持按状态、类型、笔记本与关键词筛选。需 note:view 权限。",
		Security:    secure, Parameters: openapi3.Parameters{
			pageParam(), limitParam(100),
			queryStrParam("status", "状态筛选：draft 或 published，缺省返回全部状态"),
			queryStrParam("type", "笔记类型：quick、topic、pitfall、unclassified、idea、excerpt"),
			queryStrParam("notebook_id", "按所属笔记本 UUID 筛选"),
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
		"created": optBool("true 为本次新建；false 表示这条笔记早已转出过"),
	}, "post", "created")
	get(t, "/admin/notes/{id}/post-draft", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "笔记转出的文章",
		Description: "返回这条笔记转出的文章及其当前状态，回收站里的也返回；从未转出时 data 为 null。需 note:view 权限。",
		Security:    secure, Parameters: openapi3.Parameters{pathStrParam("id", "笔记 UUID")},
		Responses: responses(200, dataResponse("NotePostDraftDTO", "转出的文章，可为 null", 200), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:view 权限"), 404, errorResponse("笔记不存在")),
	})
	post(t, "/admin/notes/{id}/post-draft", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "笔记转文章草稿",
		Description: "以当前用户为作者新建文章草稿：带上正文与标签，踩坑笔记按现象、根因、修法、代码追加固定小节；无标题时取正文首行，再退回「手记 日期」（Asia/Shanghai）。原笔记不变。一条笔记只转出一篇文章：已转出过时不新建，返回 200 与那篇文章（含回收站），新建返回 201。需 note:view 与 post:create 权限。",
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

	get(t, "/admin/notebooks", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "笔记本管理列表",
		Description: "读取全部轻量笔记本及包含草稿/已发布笔记计数。需 note:view 权限。",
		Security:    secure,
		Responses:   responses(200, dataArrayResponse("NotebookAdminDTO", "笔记本列表", 200, false), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:view 权限")),
	})
	post(t, "/admin/notebooks", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "创建笔记本",
		Description: "创建轻量笔记本用于有序归集相关笔记。需 note:manage 权限。",
		Security:    secure, Parameters: openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("NotebookSaveRequest", true, "笔记本内容"),
		Responses:   responses(201, dataResponse("NotebookAdminDTO", "新建笔记本", 201), 400, errorResponse("参数校验失败"), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:manage 权限")),
	})
	put(t, "/admin/notebooks/order", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "调整笔记本排序",
		Description: "按传入的笔记本 UUID 顺序更新侧栏展示次序。需 note:manage 权限。",
		Security:    secure, Parameters: openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("NotebookReorderRequest", true, "排序后的笔记本 ID 列表"),
		Responses:   responses(204, noContentResponse("排序已更新"), 400, errorResponse("ID 列表非法"), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:manage 权限")),
	})
	put(t, "/admin/notebooks/{id}", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "编辑笔记本",
		Description: "更新笔记本标题与简介。需 note:manage 权限。",
		Security:    secure, Parameters: openapi3.Parameters{pathStrParam("id", "笔记本 UUID"), csrfHeaderParam()},
		RequestBody: jsonBody("NotebookSaveRequest", true, "笔记本内容"),
		Responses:   responses(200, dataResponse("NotebookAdminDTO", "更新后的笔记本", 200), 400, errorResponse("参数校验失败"), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:manage 权限"), 404, errorResponse("笔记本不存在")),
	})
	del(t, "/admin/notebooks/{id}", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "删除笔记本",
		Description: "删除笔记本本身，原归属该笔记本的笔记会保留并自动解除归属。需 note:manage 权限。",
		Security:    secure, Parameters: openapi3.Parameters{pathStrParam("id", "笔记本 UUID"), csrfHeaderParam()},
		Responses:   responses(204, noContentResponse("笔记本已删除"), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:manage 权限"), 404, errorResponse("笔记本不存在")),
	})
	put(t, "/admin/notebooks/{id}/notes/order", &openapi3.Operation{
		Tags: []string{"笔记管理"}, Summary: "调整笔记本内笔记排序",
		Description: "按传入的笔记 UUID 顺序更新笔记本内的阅读顺序。需 note:manage 权限。",
		Security:    secure, Parameters: openapi3.Parameters{pathStrParam("id", "笔记本 UUID"), csrfHeaderParam()},
		RequestBody: jsonBody("NotebookReorderRequest", true, "排序后的笔记 ID 列表"),
		Responses:   responses(204, noContentResponse("排序已更新"), 400, errorResponse("ID 列表非法"), 401, errorResponse("未认证"), 403, errorResponse("缺少 note:manage 权限"), 404, errorResponse("笔记本不存在")),
	})

	get(t, "/notes", &openapi3.Operation{
		Tags: []string{"笔记"}, Summary: "公开笔记流",
		Description: "匿名读取已发布笔记，按 published_at 与 id 复合游标倒序分页。支持按关键词、形态类型、笔记本、标签和公开项目组合筛选；草稿不出现。",
		Parameters: openapi3.Parameters{
			queryStrParam("cursor", "下一页不透明游标"),
			queryStrParam("q", "按标题或正文包含该词筛选（不区分大小写）"),
			queryStrParam("tag", "标签 slug"),
			queryStrParam("type", "笔记类型：quick（含历史未分类/想法/摘录）、topic、pitfall 或旧类型值"),
			queryStrParam("notebook_id", "所属笔记本 UUID"),
			queryStrParam("project_id", "已关联的公开项目 UUID"),
			limitParam(50),
		},
		Responses: responses(200, dataArrayResponse("PublicNoteDTO", "公开笔记列表", 200, true), 400, errorResponse("分页游标或筛选条件非法")),
	})
	get(t, "/notes/sidebar", &openapi3.Operation{
		Tags: []string{"笔记"}, Summary: "公开笔记侧栏统计与目录",
		Description: "匿名读取已发布笔记的形态分类计数、公开笔记本目录与标签计数，用于笔记页左侧筛选侧栏。",
		Responses:   responses(200, dataResponse("NoteSidebarDTO", "侧栏统计与目录", 200)),
	})
	get(t, "/notes/books/{id}", &openapi3.Operation{
		Tags: []string{"笔记"}, Summary: "公开笔记本详情与有序目录",
		Description: "匿名读取指定笔记本简介及按阅读顺序排列的全部已发布笔记。",
		Parameters:  openapi3.Parameters{pathStrParam("id", "笔记本 UUID")},
		Responses:   responses(200, dataResponse("PublicNotebookDetailDTO", "公开笔记本详情", 200), 404, errorResponse("笔记本不存在")),
	})
	get(t, "/notes/{id}", &openapi3.Operation{
		Tags: []string{"笔记"}, Summary: "公开笔记详情",
		Description: "匿名按 ID 读取已发布笔记；草稿与无效 ID 一律 404。",
		Parameters:  openapi3.Parameters{pathStrParam("id", "笔记 UUID")},
		Responses:   responses(200, dataResponse("PublicNoteDTO", "公开笔记详情", 200), 404, errorResponse("笔记不存在")),
	})
}
