package openapi

import "github.com/getkin/kin-openapi/openapi3"

func registerResumePaths(t *openapi3.T) {
	registerSchema(t, "ResumeThemeConfig", openapi3.Schemas{
		"accent_color":   reqStr("强调色十六进制色值，如 #2f5d8a"),
		"font_scale":     strEnum("字号档位", "compact", "normal", "relaxed"),
		"paper_size":     strEnum("纸张规格", "A4", "Letter"),
		"page_margin_mm": optInt("页边距（毫米，8–24）"),
	}, "accent_color", "font_scale", "paper_size", "page_margin_mm")

	registerSchema(t, "ResumePrivacyMask", openapi3.Schemas{
		"hide_phone":         optBool("隐藏联系电话"),
		"hide_wechat":        optBool("隐藏微信号"),
		"hide_email":         optBool("隐藏联系邮箱"),
		"hide_location":      optBool("隐藏所在城市"),
		"hide_avatar":        optBool("隐藏头像"),
		"hide_salary":        optBool("隐藏求职意向中的期望薪资"),
		"show_personal_info": optBool("是否展示自定义个人信息（默认 false）"),
		"alias_org":          optBool("是否用对外代称替换雇主名称并隐藏机构说明"),
		"hidden_section_ids": strArray("强制隐藏的区块 ID 列表"),
		"hidden_bullet_ids":  strArray("强制隐藏的要点 ID 列表"),
		"watermark":          optStr("页脚水印文本"),
	}, "hide_phone", "hide_wechat", "hide_email", "hide_location", "hide_avatar", "hide_salary", "show_personal_info", "alias_org", "hidden_section_ids")

	registerSchema(t, "ResumeLink", openapi3.Schemas{
		"id":    reqStr("链接稳定标识"),
		"label": reqStr("链接显示名"),
		"url":   reqStr("安全外部链接（http/https/mailto）"),
	}, "id", "label", "url")

	registerSchema(t, "ResumeKeyValueItem", openapi3.Schemas{
		"id":    reqStr("键值项稳定标识"),
		"label": reqStr("字段名"),
		"value": reqStr("字段值"),
	}, "id", "label", "value")

	registerSchema(t, "ResumeJobIntent", openapi3.Schemas{
		"role":         optStr("期望岗位"),
		"city":         optStr("期望城市"),
		"salary":       optStr("期望薪资（公开默认隐藏）"),
		"availability": optStr("到岗时间"),
		"work_type":    optStr("工作形式"),
	})

	registerSchema(t, "ResumeBullet", openapi3.Schemas{
		"id":     reqStr("要点稳定标识"),
		"kind":   strEnum("要点语义类型", "do", "res", "bg", "hard", "sol"),
		"text":   reqStr("要点正文（安全 Markdown 子集）"),
		"hidden": optBool("是否在简历中隐藏"),
	}, "id", "kind", "text")

	registerSchema(t, "ResumeTypedLink", openapi3.Schemas{
		"id":         reqStr("链接稳定标识"),
		"kind":       strEnum("链接分类", "repo", "live", "demo", "doc", "article", "video", "store", "other"),
		"label":      reqStr("显示名称"),
		"url":        optStr("目标地址（私有仓库对外隐藏）"),
		"is_private": optBool("是否私有地址"),
	}, "id", "kind", "label")

	registerSchema(t, "ResumeSubProject", openapi3.Schemas{
		"id":         reqStr("子项目稳定标识"),
		"title":      reqStr("子项目名称"),
		"subtitle":   optStr("角色与团队规模"),
		"start_date": optStr("起始时间"),
		"end_date":   optStr("结束时间"),
		"is_current": optBool("是否至今"),
		"bullets":    refArray("子项目要点列表", "ResumeBullet"),
		"hidden":     optBool("是否隐藏"),
	}, "id", "title")

	registerSchema(t, "ResumeExperienceRole", openapi3.Schemas{
		"id":              reqStr("职位稳定标识"),
		"title":           reqStr("职位名称"),
		"department":      optStr("所属部门"),
		"employment_type": optStr("雇佣类型"),
		"location":        optStr("办公地点"),
		"team_info":       optStr("团队规模或晋升说明"),
		"start_date":      optStr("起始时间"),
		"end_date":        optStr("结束时间"),
		"is_current":      optBool("是否至今"),
		"summary_md":      optStr("职位一句话概述"),
		"bullets":         refArray("职位要点列表", "ResumeBullet"),
		"sub_projects":    refArray("职位下子项目列表", "ResumeSubProject"),
		"tags":            strArray("技术栈标签"),
		"hidden":          optBool("是否隐藏"),
	}, "id", "title")

	registerSchema(t, "ResumeBasics", openapi3.Schemas{
		"name":            reqStr("姓名或对外署名"),
		"english_name":    optStr("英文名或拼音署名"),
		"headline":        reqStr("求职意向或职业头衔"),
		"avatar_media_id": optStr("本站媒体库素材 UUID"),
		"avatar_url":      optStr("头像相对路径（/uploads/...）"),
		"email":           reqStr("联系邮箱"),
		"phone":           reqStr("联系电话"),
		"wechat":          optStr("微信号"),
		"location":        reqStr("所在城市"),
		"website":         reqStr("个人主页"),
		"links":           refArray("外部链接列表", "ResumeLink"),
		"personal_info":   refArray("自定义个人信息键值列表（公开默认隐藏）", "ResumeKeyValueItem"),
		"intent":          optRef("独立求职意向块", "ResumeJobIntent"),
		"summary_md":      reqStr("个人简介（安全 Markdown 子集）"),
	}, "name", "headline", "email", "phone", "location", "website", "links", "summary_md")

	registerSchema(t, "ResumeSectionItem", openapi3.Schemas{
		"id":                reqStr("条目稳定标识"),
		"visible":           optBool("是否对外可见"),
		"title":             reqStr("主标题"),
		"public_alias":      optStr("对外代称（启用 alias_org 时替换主标题）"),
		"org_note":          optStr("机构说明"),
		"subtitle":          reqStr("副标题"),
		"employment_type":   optStr("雇佣或项目性质"),
		"team_info":         optStr("团队规模或一句话说明"),
		"metrics":           optStr("项目指标/亮点"),
		"location":          optStr("地点"),
		"url":               optStr("相关链接"),
		"start_date":        optStr("起始时间"),
		"end_date":          optStr("结束时间"),
		"is_current":        optBool("是否至今"),
		"description_md":    reqStr("条目描述（安全 Markdown 子集）"),
		"bullets":           refArray("结构化要点列表", "ResumeBullet"),
		"roles":             refArray("同公司多职位列表", "ResumeExperienceRole"),
		"sub_projects":      refArray("条目下子项目列表", "ResumeSubProject"),
		"links":             refArray("带类型链接列表", "ResumeTypedLink"),
		"tags":              strArray("技能/技术标签"),
		"source_project_id": optStr("站内项目来源 ID"),
		"source_repo":       optStr("GitHub 仓库来源 owner/repo"),
		"source_synced_at":  optStr("最近同步时间 RFC3339"),
	}, "id", "visible", "title", "subtitle", "description_md", "tags")

	registerSchema(t, "ResumeSection", openapi3.Schemas{
		"id":      reqStr("区块稳定标识"),
		"type":    strEnum("区块类型", "experience", "projects", "education", "skills", "awards", "publications", "certifications", "languages", "research", "portfolio", "custom"),
		"title":   reqStr("区块标题"),
		"visible": optBool("区块是否可见"),
		"items":   refArray("区块有序条目", "ResumeSectionItem"),
	}, "id", "type", "title", "visible", "items")

	registerSchema(t, "ResumeDocument", openapi3.Schemas{
		"schema_version": optInt("结构化文档 Schema 版本，当前为 1"),
		"basics":         optRef("个人信息", "ResumeBasics"),
		"sections":       refArray("有序区块列表", "ResumeSection"),
	}, "schema_version", "basics", "sections")

	registerSchema(t, "ResumeQuotaDTO", openapi3.Schemas{
		"count":        optInt64("当前已创建简历份数"),
		"max_per_user": optInt("单用户允许创建的简历数量上限"),
	}, "count", "max_per_user")

	registerSchema(t, "ResumeSummaryDTO", openapi3.Schemas{
		"id":                      reqStr("简历 UUID"),
		"title":                   reqStr("工作区内部管理标题"),
		"locale":                  reqStr("BCP 47 语言代码"),
		"template_id":             reqStr("排版模板标识"),
		"theme_config":            optRef("主题配置", "ResumeThemeConfig"),
		"draft_doc":               optRef("工作稿文档（用于工作区缩略图预览）", "ResumeDocument"),
		"is_published":            optBool("是否已有发布版本"),
		"is_primary_public":       optBool("是否为本人公开主简历"),
		"has_unpublished_changes": optBool("工作稿与发布版是否存在未发布差异"),
		"public_allow_pdf":        optBool("公开页是否允许导出 PDF"),
		"active_share_count":      optInt64("当前生效中的私密分享短链数"),
		"version":                 optInt64("乐观锁版本号"),
		"published_at":            nullableStr("最近发布时间 RFC3339"),
		"created_at":              reqStr("创建时间 RFC3339"),
		"updated_at":              reqStr("更新时间 RFC3339"),
	}, "id", "title", "locale", "template_id", "theme_config", "draft_doc", "is_published", "is_primary_public", "has_unpublished_changes", "public_allow_pdf", "version", "published_at", "created_at", "updated_at")

	registerSchema(t, "ResumePresentation", openapi3.Schemas{
		"title":        reqStr("发布时的标题"),
		"locale":       reqStr("发布时的语言代码"),
		"template_id":  reqStr("发布时的模板"),
		"theme_config": optRef("发布时的主题配置", "ResumeThemeConfig"),
	}, "title", "locale", "template_id", "theme_config")

	registerSchema(t, "ResumeDetailDTO", openapi3.Schemas{
		"id":                      reqStr("简历 UUID"),
		"owner_id":                reqStr("归属用户 UUID"),
		"title":                   reqStr("简历管理标题"),
		"locale":                  reqStr("BCP 47 语言代码"),
		"template_id":             reqStr("排版模板标识"),
		"theme_config":            optRef("主题配置", "ResumeThemeConfig"),
		"draft_doc":               optRef("工作稿文档", "ResumeDocument"),
		"published_doc":           {Value: &openapi3.Schema{Description: "已发布文档快照，未发布为 null", Nullable: true, AllOf: openapi3.SchemaRefs{{Ref: "#/components/schemas/ResumeDocument"}}}},
		"published_presentation":  {Value: &openapi3.Schema{Description: "与 published_doc 同次发布的展示配置，未发布为 null", Nullable: true, AllOf: openapi3.SchemaRefs{{Ref: "#/components/schemas/ResumePresentation"}}}},
		"published_hash":          reqStr("已发布内容哈希"),
		"is_published":            optBool("是否已发布"),
		"is_primary_public":       optBool("是否为本人公开主简历"),
		"has_unpublished_changes": optBool("是否存在未发布变更"),
		"public_privacy_mask":     optRef("公开脱敏规则", "ResumePrivacyMask"),
		"public_allow_pdf":        optBool("公开是否允许 PDF 导出"),
		"version":                 optInt64("乐观锁版本号"),
		"published_at":            nullableStr("最近发布时间 RFC3339"),
		"created_at":              reqStr("创建时间 RFC3339"),
		"updated_at":              reqStr("更新时间 RFC3339"),
	}, "id", "owner_id", "title", "locale", "template_id", "theme_config", "draft_doc", "published_doc", "published_presentation", "published_hash", "is_published", "is_primary_public", "has_unpublished_changes", "public_privacy_mask", "public_allow_pdf", "version", "published_at", "created_at", "updated_at")

	registerSchema(t, "ResumePublicOwnerDTO", openapi3.Schemas{
		"username":     reqStr("用户名"),
		"display_name": reqStr("展示昵称"),
		"avatar_url":   reqStr("头像 URL"),
	}, "username", "display_name", "avatar_url")

	registerSchema(t, "PublicResumeDTO", openapi3.Schemas{
		"id":           reqStr("简历 UUID"),
		"title":        reqStr("简历标题"),
		"locale":       reqStr("语言代码"),
		"template_id":  reqStr("模板标识"),
		"theme_config": optRef("主题配置", "ResumeThemeConfig"),
		"document":     optRef("经服务端脱敏裁剪的公开文档", "ResumeDocument"),
		"allow_pdf":    optBool("是否允许公开下载 PDF"),
		"published_at": reqStr("发布时间 RFC3339"),
		"updated_at":   reqStr("更新时间 RFC3339"),
		"owner":        optRef("简历作者展示信息", "ResumePublicOwnerDTO"),
	}, "id", "title", "locale", "template_id", "theme_config", "document", "allow_pdf", "published_at", "updated_at", "owner")

	registerSchema(t, "ResumeRevisionDTO", openapi3.Schemas{
		"id":           reqStr("历史快照 UUID"),
		"revision_no":  optInt("递增版本号"),
		"note":         reqStr("发布说明"),
		"title":        reqStr("发布时的标题"),
		"locale":       reqStr("发布时的语言代码"),
		"template_id":  reqStr("模板标识"),
		"theme_config": optRef("主题快照", "ResumeThemeConfig"),
		"doc_snapshot": optRef("文档快照", "ResumeDocument"),
		"content_hash": reqStr("快照哈希"),
		"created_at":   reqStr("发布时间 RFC3339"),
	}, "id", "revision_no", "note", "title", "locale", "template_id", "theme_config", "doc_snapshot", "content_hash", "created_at")

	registerSchema(t, "ResumeExportJSONDTO", openapi3.Schemas{
		"schema_version": optInt("导出 Schema 版本，固定为 1"),
		"exported_at":    reqStr("导出时间 RFC3339"),
		"title":          reqStr("简历标题"),
		"locale":         reqStr("语言代码"),
		"template_id":    reqStr("模板标识"),
		"theme_config":   optRef("主题配置", "ResumeThemeConfig"),
		"document":       optRef("完整结构化简历文档", "ResumeDocument"),
	}, "schema_version", "title", "locale", "template_id", "theme_config", "document")

	registerSchema(t, "ResumeCreateRequest", openapi3.Schemas{
		"title":        optStr("简历标题"),
		"locale":       optStr("语言代码，默认 zh-CN"),
		"template_id":  optStr("模板标识，默认 classic-mono"),
		"theme_config": optRef("可选主题配置", "ResumeThemeConfig"),
		"draft_doc":    optRef("可选初始工作稿", "ResumeDocument"),
	})

	registerSchema(t, "ResumeCloneRequest", openapi3.Schemas{
		"title": optStr("副本标题，省略时自动追加「(副本)」"),
	})

	registerSchema(t, "ResumeSaveRequest", openapi3.Schemas{
		"expected_version": optInt64("乐观锁版本号"),
		"title":            reqStr("简历标题"),
		"locale":           reqStr("语言代码"),
		"template_id":      reqStr("模板标识"),
		"theme_config":     optRef("主题配置", "ResumeThemeConfig"),
		"draft_doc":        optRef("完整工作稿文档", "ResumeDocument"),
	}, "expected_version", "draft_doc")

	registerSchema(t, "ResumeVersionRequest", openapi3.Schemas{
		"expected_version": optInt64("乐观锁版本号"),
	}, "expected_version")

	registerSchema(t, "ResumePublishRequest", openapi3.Schemas{
		"expected_version": optInt64("乐观锁版本号"),
		"note":             optStr("发布说明备注"),
	}, "expected_version")

	registerSchema(t, "ResumeSetPrimaryRequest", openapi3.Schemas{
		"expected_version":    optInt64("乐观锁版本号"),
		"enabled":             optBool("是否设为本人唯一公开主简历"),
		"public_privacy_mask": optRef("可选更新公开脱敏规则", "ResumePrivacyMask"),
		"public_allow_pdf":    optBool("可选更新是否允许公开导出 PDF"),
	}, "expected_version", "enabled")

	registerSchema(t, "ResumeAdminSettingsDTO", openapi3.Schemas{
		"default_username": reqStr("站点 /resume 快捷入口绑定的用户名，空串表示未绑定"),
		"max_per_user":     optInt("单用户允许创建的简历数量上限"),
	}, "default_username", "max_per_user")

	registerSchema(t, "ResumeAdminUpdateSettingsRequest", openapi3.Schemas{
		"default_username": optStr("绑定的用户名，传空串取消绑定"),
		"max_per_user":     optInt("单用户配额上限（1–100）"),
	})

	registerSchema(t, "ResumeAdminPublicDTO", openapi3.Schemas{
		"id":                   reqStr("简历 UUID"),
		"title":                reqStr("简历标题"),
		"locale":               reqStr("语言代码"),
		"template_id":          reqStr("模板标识"),
		"public_allow_pdf":     optBool("公开页是否允许导出 PDF"),
		"active_share_count":   optInt64("当前有效私密分享短链数"),
		"share_view_count":     optInt64("名下私密短链累计浏览次数"),
		"share_download_count": optInt64("名下私密短链累计 PDF 下载次数"),
		"published_at":         nullableStr("发布时间 RFC3339"),
		"updated_at":           reqStr("更新时间 RFC3339"),
		"owner_id":             reqStr("归属用户 UUID"),
		"owner":                optRef("作者展示信息", "ResumePublicOwnerDTO"),
	}, "id", "title", "locale", "template_id", "public_allow_pdf", "active_share_count", "share_view_count", "share_download_count", "published_at", "updated_at", "owner_id", "owner")

	registerSchema(t, "ResumeAdminMemberResumeMetaDTO", openapi3.Schemas{
		"id":                reqStr("简历 UUID"),
		"title":             reqStr("简历标题（不含正文）"),
		"template_id":       reqStr("模板标识"),
		"is_published":      optBool("是否已有发布版本"),
		"is_primary_public": optBool("是否为本人公开主简历"),
		"public_allow_pdf":  optBool("公开页是否允许导出 PDF"),
		"published_at":      nullableStr("最近发布时间 RFC3339"),
		"updated_at":        reqStr("更新时间 RFC3339"),
	}, "id", "title", "template_id", "is_published", "is_primary_public", "public_allow_pdf", "published_at", "updated_at")

	registerSchema(t, "ResumeAdminMemberShareMetaDTO", openapi3.Schemas{
		"id":               reqStr("私密短链 UUID"),
		"resume_id":        reqStr("归属简历 UUID"),
		"token_preview":    reqStr("脱敏后的短链前缀预览（不可用于构造可访问路径）"),
		"label":            optStr("备注标签"),
		"has_passcode":     optBool("是否设有访问码"),
		"allow_pdf":        optBool("是否允许下载 PDF"),
		"is_active":        optBool("当前是否有效"),
		"expires_at":       nullableStr("过期时间 RFC3339"),
		"revoked_at":       nullableStr("停用/吊销时间 RFC3339"),
		"view_count":       optInt64("累计浏览次数"),
		"download_count":   optInt64("累计 PDF 下载次数"),
		"last_accessed_at": nullableStr("最近访问时间 RFC3339"),
	}, "id", "resume_id", "token_preview", "has_passcode", "allow_pdf", "is_active", "view_count", "download_count")

	registerSchema(t, "ResumeAdminMemberDetailDTO", openapi3.Schemas{
		"owner":              optRef("成员展示信息", "ResumePublicOwnerDTO"),
		"owner_id":           reqStr("成员 UUID"),
		"max_per_user":       optInt("当前站点单用户简历配额上限"),
		"resumes":            refArray("成员名下全部简历元数据（只含标题与状态，不含正文）", "ResumeAdminMemberResumeMetaDTO"),
		"share_links":        refArray("成员名下只读私密短链统计列表", "ResumeAdminMemberShareMetaDTO"),
		"active_share_count": optInt64("成员当前有效私密短链总数"),
	}, "owner", "owner_id", "max_per_user", "resumes", "share_links", "active_share_count")

	registerSchema(t, "ResumeAdminUnpublishRequest", openapi3.Schemas{
		"reason": optStr("下架原因（记入审计日志）"),
	})

	cookieSec := securityCookie()
	adminSec := securityAdmin()

	// 公开入口
	get(t, "/resume", &openapi3.Operation{
		Tags: []string{"简历"}, Summary: "获取站点默认公开主简历",
		Description: "匿名读取管理员在后台绑定到 /resume 的用户公开主简历（脱敏后发布态）；未配置或未公开时返回 404。",
		Responses:   responses(200, dataResponse("PublicResumeDTO", "站点默认公开简历", 200), 404, errorResponse("未配置或未公开")),
	})
	get(t, "/users/{username}/resume", &openapi3.Operation{
		Tags: []string{"简历"}, Summary: "获取指定用户的公开主简历",
		Description: "匿名读取指定用户设为主简历的已发布脱敏简历。",
		Parameters:  openapi3.Parameters{pathStrParam("username", "用户名")},
		Responses:   responses(200, dataResponse("PublicResumeDTO", "用户公开主简历", 200), 404, errorResponse("用户不存在或未公开简历")),
	})

	// 个人工作区（需登录 + resume:self）
	get(t, "/me/resumes", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "列出本人全部简历",
		Description: "需登录且具备 resume:self 权限（所有注册用户默认自带，可由管理员按角色收回）。",
		Security:    cookieSec,
		Responses:   responses(200, dataArrayResponse("ResumeSummaryDTO", "个人简历列表", 200, false), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限")),
	})
	get(t, "/me/resumes/quota", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "查询本人简历配额",
		Description: "返回当前用户的已建简历数与站点配置的单用户上限。需 resume:self 权限。",
		Security:    cookieSec,
		Responses:   responses(200, dataResponse("ResumeQuotaDTO", "个人配额信息", 200), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限")),
	})
	post(t, "/me/resumes", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "新建个人简历草稿",
		Description: "创建一份新的工作稿简历，受单用户配额限制。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("ResumeCreateRequest", false, "新建简历参数"),
		Responses:   responses(201, dataResponse("ResumeDetailDTO", "新建简历详情", 201), 400, errorResponse("参数校验失败或超出配额"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限")),
	})
	post(t, "/me/resumes/import", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "从 Schema v1 JSON 导入新建简历",
		Description: "校验标准 Schema v1 JSON 并导入创建一份新草稿。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("ResumeExportJSONDTO", true, "导出 JSON 载荷"),
		Responses:   responses(201, dataResponse("ResumeDetailDTO", "导入生成的简历", 201), 400, errorResponse("JSON 校验失败或超出配额"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限")),
	})
	get(t, "/me/resumes/{id}", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "获取本人简历详情",
		Description: "返回工作稿、发布态与脱敏配置。仅限本人且需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID")},
		Responses:   responses(200, dataResponse("ResumeDetailDTO", "简历详情", 200), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历不存在")),
	})
	put(t, "/me/resumes/{id}", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "保存本人简历工作稿",
		Description: "按乐观锁保存工作稿与排版主题，不改动已发布内容。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID"), csrfHeaderParam()},
		RequestBody: jsonBody("ResumeSaveRequest", true, "完整工作稿"),
		Responses:   responses(200, dataResponse("ResumeDetailDTO", "保存后的简历", 200), 400, errorResponse("文档校验失败"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历不存在"), 409, errorResponse("版本冲突")),
	})
	del(t, "/me/resumes/{id}", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "软删除本人简历",
		Description: "删除非公开主简历，需传递 expected_version（query 或 body）。公开主简历需先取消公开。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID"), queryStrParam("expected_version", "乐观锁版本号（可选，亦可在 body 传递）"), csrfHeaderParam()},
		Responses:   responses(204, noContentResponse("已删除"), 400, errorResponse("缺少版本号"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历不存在"), 409, errorResponse("版本冲突或当前为公开主简历")),
	})
	post(t, "/me/resumes/{id}/clone", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "复制本人简历为新草稿",
		Description: "复制工作稿与主题为新简历，不继承公开主简历标记。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "源简历 UUID"), csrfHeaderParam()},
		RequestBody: jsonBody("ResumeCloneRequest", false, "副本标题"),
		Responses:   responses(201, dataResponse("ResumeDetailDTO", "副本简历", 201), 400, errorResponse("超出配额"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历不存在")),
	})
	post(t, "/me/resumes/{id}/publish", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "发布当前工作稿",
		Description: "校验完整性后原子更新发布态并生成一条不可变历史快照。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID"), csrfHeaderParam()},
		RequestBody: jsonBody("ResumePublishRequest", true, "发布参数"),
		Responses:   responses(200, dataResponse("ResumeDetailDTO", "发布后的简历", 200), 400, errorResponse("未通过发布完整性校验"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历不存在"), 409, errorResponse("版本冲突")),
	})
	post(t, "/me/resumes/{id}/primary", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "设置或取消公开主简历",
		Description: "原子切换本人唯一公开主简历，并可同时更新公开脱敏策略与 PDF 开关。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID"), csrfHeaderParam()},
		RequestBody: jsonBody("ResumeSetPrimaryRequest", true, "公开设置"),
		Responses:   responses(200, dataResponse("ResumeDetailDTO", "更新后的简历", 200), 400, errorResponse("简历尚未发布"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历不存在"), 409, errorResponse("版本冲突")),
	})
	get(t, "/me/resumes/{id}/revisions", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "获取历史发布快照列表",
		Description: "按版本号倒序返回最近 20 次发布快照。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID")},
		Responses:   responses(200, dataArrayResponse("ResumeRevisionDTO", "历史快照列表", 200, false), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历不存在")),
	})
	post(t, "/me/resumes/{id}/revisions/{revId}/restore", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "将历史快照恢复到工作稿",
		Description: "恢复内容到工作稿（不影响已发布态），需携带 expected_version。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID"), pathStrParam("revId", "快照 UUID"), csrfHeaderParam()},
		RequestBody: jsonBody("ResumeVersionRequest", true, "乐观锁版本"),
		Responses:   responses(200, dataResponse("ResumeDetailDTO", "恢复后的简历", 200), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历或快照不存在"), 409, errorResponse("版本冲突")),
	})
	get(t, "/me/resumes/{id}/export", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "导出 Schema v1 JSON 备份",
		Description: "导出工作稿（默认）或已发布版本（target=published）的结构化 JSON。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID"), queryStrParam("target", "导出目标：draft（默认）或 published")},
		Responses:   responses(200, dataResponse("ResumeExportJSONDTO", "导出 JSON", 200), 400, errorResponse("尚未发布"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历不存在")),
	})

	pdfBinaryResp := &openapi3.ResponseRef{Value: &openapi3.Response{
		Description: strPtr("矢量 PDF 文件二进制流（Content-Type: application/pdf）"),
		Content: openapi3.Content{
			"application/pdf": &openapi3.MediaType{
				Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{Type: &openapi3.Types{openapi3.TypeString}, Format: "binary"}},
			},
		},
	}}

	get(t, "/resume/pdf", &openapi3.Operation{
		Tags: []string{"简历"}, Summary: "导出站点默认公开主简历 PDF",
		Description: "下载站点 /resume 绑定的公开主简历脱敏 PDF（由服务端无头 Chromium 渲染并缓存）。",
		Responses:   responses(200, pdfBinaryResp, 403, errorResponse("未开启公开 PDF 导出"), 404, errorResponse("未配置或未公开"), 429, errorResponse("导出过于频繁"), 503, errorResponse("PDF 渲染服务未配置或繁忙")),
	})
	get(t, "/users/{username}/resume/pdf", &openapi3.Operation{
		Tags: []string{"简历"}, Summary: "导出指定用户公开主简历 PDF",
		Description: "下载指定用户的公开主简历脱敏 PDF。",
		Parameters:  openapi3.Parameters{pathStrParam("username", "用户名")},
		Responses:   responses(200, pdfBinaryResp, 403, errorResponse("未开启公开 PDF 导出"), 404, errorResponse("用户不存在或未公开简历"), 429, errorResponse("导出过于频繁"), 503, errorResponse("PDF 渲染服务未配置或繁忙")),
	})
	get(t, "/me/resumes/{id}/pdf", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "导出本人简历 PDF",
		Description: "导出本人工作稿（target=draft）或发布版（target=published）的矢量 PDF。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID"), queryStrParam("target", "导出目标：draft 或 published（省略时优先 published）")},
		Responses:   responses(200, pdfBinaryResp, 400, errorResponse("尚未发布或超过页数上限"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历不存在"), 429, errorResponse("导出过于频繁"), 503, errorResponse("PDF 渲染服务未配置或繁忙")),
	})

	registerSchema(t, "ResumeShareLinkDTO", openapi3.Schemas{
		"id":               reqStr("分享链接 UUID"),
		"resume_id":        reqStr("所属简历 UUID"),
		"token":            reqStr("高熵短链令牌"),
		"label":            optStr("备注标签"),
		"has_passcode":     optBool("是否启用了访问码"),
		"privacy_mask":     optRef("该短链独立生效的脱敏规则", "ResumePrivacyMask"),
		"allow_pdf":        optBool("是否允许下载 PDF"),
		"expires_at":       nullableStr("过期时间（RFC3339），null 表示永不过期"),
		"revoked_at":       nullableStr("吊销时间（RFC3339）"),
		"is_active":        optBool("当前是否有效"),
		"view_count":       optInt64("累计浏览次数"),
		"download_count":   optInt64("累计 PDF 下载次数"),
		"last_accessed_at": nullableStr("最近访问时间"),
		"created_at":       reqStr("创建时间"),
		"updated_at":       reqStr("更新时间"),
	}, "id", "resume_id", "token", "has_passcode", "privacy_mask", "allow_pdf", "is_active", "view_count", "download_count", "created_at", "updated_at")

	registerSchema(t, "ResumeCreateShareRequest", openapi3.Schemas{
		"label":           optStr("投递备注标签（最多 120 字）"),
		"passcode":        optStr("可选访问码（4–64 字符）"),
		"privacy_mask":    optRef("该短链独立脱敏规则", "ResumePrivacyMask"),
		"allow_pdf":       optBool("是否允许导出 PDF（默认 true）"),
		"expires_at":      nullableStr("显式过期时间（RFC3339）"),
		"expires_in_days": optInt("便捷有效天数（1–3650）"),
	})

	registerSchema(t, "ResumeUpdateShareRequest", openapi3.Schemas{
		"label":           optStr("备注标签"),
		"passcode":        optStr("重设新访问码（4–64 字符）"),
		"clear_passcode":  optBool("为 true 时清除访问码"),
		"privacy_mask":    optRef("该短链独立脱敏规则", "ResumePrivacyMask"),
		"allow_pdf":       optBool("是否允许导出 PDF"),
		"expires_at":      nullableStr("显式过期时间（RFC3339）"),
		"expires_in_days": optInt("便捷有效天数"),
		"clear_expiry":    optBool("为 true 时改为永不过期"),
	})

	registerSchema(t, "ResumeVerifySharePasscodeRequest", openapi3.Schemas{
		"passcode": reqStr("访客输入的访问码"),
	}, "passcode")

	registerSchema(t, "ResumeVerifySharePasscodeResponse", openapi3.Schemas{
		"verified": optBool("访问码是否校验通过"),
	}, "verified")

	registerSchema(t, "ResumeSharedResponseDTO", openapi3.Schemas{
		"requires_passcode": optBool("为 true 时需先调用 /verify 校验访问码，resume 为 null"),
		"label":             optStr("分享备注标签"),
		"allow_pdf":         optBool("是否允许导出 PDF（锁定时为 false）"),
		"watermark":         optStr("页脚水印文本"),
		"expires_at":        nullableStr("过期时间"),
		"resume":            {Value: &openapi3.Schema{Description: "解锁后的脱敏简历，未验证时为 null", Nullable: true, AllOf: openapi3.SchemaRefs{{Ref: "#/components/schemas/PublicResumeDTO"}}}},
	}, "requires_passcode", "allow_pdf")

	get(t, "/me/resumes/{id}/shares", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "获取简历的私密分享短链列表",
		Description: "列出当前简历的全部私密短链配置与访问统计。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID")},
		Responses:   responses(200, dataArrayResponse("ResumeShareLinkDTO", "分享短链列表", 200, false), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历不存在")),
	})
	post(t, "/me/resumes/{id}/shares", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "创建私密分享短链",
		Description: "为已发布简历生成独立高熵短链，支持独立脱敏、访问码、有效期与 PDF 开关。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID"), csrfHeaderParam()},
		RequestBody: jsonBody("ResumeCreateShareRequest", true, "分享短链配置"),
		Responses:   responses(201, dataResponse("ResumeShareLinkDTO", "创建后的分享短链", 201), 400, errorResponse("简历未发布、配额已满或参数非法"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("简历不存在")),
	})
	patch(t, "/me/resumes/{id}/shares/{shareId}", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "更新私密分享短链配置",
		Description: "修改短链备注、脱敏规则、PDF 开关、有效期或访问码。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID"), pathStrParam("shareId", "短链 UUID"), csrfHeaderParam()},
		RequestBody: jsonBody("ResumeUpdateShareRequest", true, "更新字段"),
		Responses:   responses(200, dataResponse("ResumeShareLinkDTO", "更新后的分享短链", 200), 400, errorResponse("参数非法"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("分享短链不存在"), 409, errorResponse("已吊销的短链不可修改")),
	})
	del(t, "/me/resumes/{id}/shares/{shareId}", &openapi3.Operation{
		Tags: []string{"简历工作区"}, Summary: "吊销私密分享短链",
		Description: "立即使指定分享短链失效。需 resume:self 权限。",
		Security:    cookieSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID"), pathStrParam("shareId", "短链 UUID"), csrfHeaderParam()},
		Responses:   responses(204, noContentResponse("已吊销"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:self 权限"), 404, errorResponse("分享短链不存在")),
	})
	get(t, "/resumes/shared/{token}", &openapi3.Operation{
		Tags: []string{"简历"}, Summary: "访问私密分享短链简历",
		Description: "按短链 token 读取脱敏发布版简历；设有访问码且未验证时仅返回门禁元信息。过期、吊销或不存在统一返回 404。",
		Parameters:  openapi3.Parameters{pathStrParam("token", "私密短链 token")},
		Responses:   responses(200, dataResponse("ResumeSharedResponseDTO", "短链访问响应", 200), 404, errorResponse("分享链接不存在或已失效")),
	})
	post(t, "/resumes/shared/{token}/verify", &openapi3.Operation{
		Tags: []string{"简历"}, Summary: "校验私密分享短链访问码",
		Description: "校验访问码并在通过后下发作用域受限的短期 HttpOnly Cookie（带防爆破限流）。",
		Parameters:  openapi3.Parameters{pathStrParam("token", "私密短链 token"), csrfHeaderParam()},
		RequestBody: jsonBody("ResumeVerifySharePasscodeRequest", true, "访问码"),
		Responses:   responses(200, dataResponse("ResumeVerifySharePasscodeResponse", "校验通过", 200), 401, errorResponse("访问码错误"), 404, errorResponse("分享链接不存在或已失效"), 429, errorResponse("尝试过于频繁")),
	})
	get(t, "/resumes/shared/{token}/pdf", &openapi3.Operation{
		Tags: []string{"简历"}, Summary: "导出私密分享短链脱敏 PDF",
		Description: "按该短链独立脱敏规则与水印导出矢量 PDF，受访问码凭证与 allow_pdf 控制。",
		Parameters:  openapi3.Parameters{pathStrParam("token", "私密短链 token")},
		Responses:   responses(200, pdfBinaryResp, 403, errorResponse("未通过访问码校验或禁止下载 PDF"), 404, errorResponse("分享链接不存在或已失效"), 429, errorResponse("导出过于频繁"), 503, errorResponse("PDF 渲染服务未配置或繁忙")),
	})

	registerSchema(t, "ResumeRendererHealthDTO", openapi3.Schemas{
		"configured":           optBool("是否已配置服务端 PDF 渲染器地址"),
		"healthy":              optBool("渲染器是否可达且健康"),
		"browser_connected":    optBool("常驻 Chromium 进程当前是否在线"),
		"chromium_version":     optStr("常驻 Chromium 浏览器版本"),
		"active_jobs":          optInt("当前并发渲染中的任务数"),
		"queued_jobs":          optInt("当前排队任务数"),
		"max_concurrent":       optInt("最大并发渲染槽位"),
		"max_queue":            optInt("最大排队容量"),
		"total_rendered":       optInt64("累计完成渲染次数"),
		"total_failed":         optInt64("累计渲染失败次数"),
		"browser_restarts":     optInt64("累计平滑重启浏览器次数"),
		"rss_mb":               optInt("渲染器常驻物理内存（PSS，MB）"),
		"max_browser_rss_mb":   optInt("平滑重启内存阈值（MB）"),
		"max_jobs_per_browser": optInt64("平滑重启累计任务阈值"),
		"cache_file_count":     optInt64("当前有效 PDF 缓存文件数"),
		"cache_total_bytes":    optInt64("当前有效 PDF 缓存总字节数"),
		"renderer_version":     reqStr("渲染器版本号"),
		"message":              optStr("未配置或不可用时的诊断提示"),
	}, "configured", "healthy", "browser_connected", "active_jobs", "queued_jobs", "max_concurrent", "max_queue", "total_rendered", "total_failed", "browser_restarts", "rss_mb", "max_browser_rss_mb", "max_jobs_per_browser", "cache_file_count", "cache_total_bytes", "renderer_version")

	// 后台治理接口
	get(t, "/admin/resumes/renderer-health", &openapi3.Operation{
		Tags: []string{"简历治理"}, Summary: "查询服务端 PDF 渲染服务健康状态",
		Description: "探测独立内网 resume-renderer 实时健康、容量与 PDF 缓存占用状态。需 resume:view 权限。",
		Security:    adminSec,
		Responses:   responses(200, dataResponse("ResumeRendererHealthDTO", "渲染服务健康状态", 200), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:view 权限")),
	})
	post(t, "/admin/resumes/renderer-restart", &openapi3.Operation{
		Tags: []string{"简历治理"}, Summary: "平滑重启服务端 PDF 渲染服务",
		Description: "请求独立内网 resume-renderer 排空在途任务并滚动重启常驻 Chromium 实例。需 resume:manage 权限。",
		Security:    adminSec, Parameters: openapi3.Parameters{csrfHeaderParam()},
		Responses:   responses(204, noContentResponse("已发起平滑重启"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:manage 权限"), 503, errorResponse("PDF 渲染服务未配置或不可用")),
	})
	get(t, "/admin/resumes/members/{userId}", &openapi3.Operation{
		Tags: []string{"简历治理"}, Summary: "查询成员简历与私密短链治理详情",
		Description: "只返回指定成员名下简历标题、发布状态与私密短链只读统计，绝不返回工作稿或发布正文。需 resume:view 权限。",
		Security:    adminSec, Parameters: openapi3.Parameters{pathStrParam("userId", "成员 UUID")},
		Responses:   responses(200, dataResponse("ResumeAdminMemberDetailDTO", "成员简历治理详情", 200), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:view 权限"), 404, errorResponse("用户不存在")),
	})
	get(t, "/admin/resumes/settings", &openapi3.Operation{
		Tags: []string{"简历治理"}, Summary: "获取站点简历治理配置",
		Description: "读取站点 /resume 快捷绑定用户名与单用户配额上限。需 resume:view 权限。",
		Security:    adminSec,
		Responses:   responses(200, dataResponse("ResumeAdminSettingsDTO", "治理配置", 200), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:view 权限")),
	})
	put(t, "/admin/resumes/settings", &openapi3.Operation{
		Tags: []string{"简历治理"}, Summary: "更新站点简历治理配置",
		Description: "配置站点 /resume 绑定的用户名与单用户简历配额上限。需 resume:manage 权限。",
		Security:    adminSec, Parameters: openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("ResumeAdminUpdateSettingsRequest", true, "治理配置"),
		Responses:   responses(200, dataResponse("ResumeAdminSettingsDTO", "更新后的配置", 200), 400, errorResponse("用户不存在或配额非法"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:manage 权限")),
	})
	get(t, "/admin/resumes/public", &openapi3.Operation{
		Tags: []string{"简历治理"}, Summary: "分页列出全站公开主简历",
		Description: "供管理员巡检全站已公开主简历。需 resume:view 权限。",
		Security:    adminSec, Parameters: openapi3.Parameters{pageParam(), limitParam(100), queryStrParam("q", "按简历标题或作者用户名/昵称搜索")},
		Responses:   responses(200, dataArrayResponse("ResumeAdminPublicDTO", "公开简历列表", 200, true), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:view 权限")),
	})
	post(t, "/admin/resumes/{id}/unpublish", &openapi3.Operation{
		Tags: []string{"简历治理"}, Summary: "紧急下架违规公开简历",
		Description: "撤销目标简历的发布态与公开主简历标记，并记录审计日志。需 resume:manage 权限。",
		Security:    adminSec, Parameters: openapi3.Parameters{pathStrParam("id", "简历 UUID"), csrfHeaderParam()},
		RequestBody: jsonBody("ResumeAdminUnpublishRequest", false, "下架原因"),
		Responses:   responses(204, noContentResponse("已下架"), 401, errorResponse("未登录"), 403, errorResponse("缺少 resume:manage 权限"), 404, errorResponse("简历不存在")),
	})
}
