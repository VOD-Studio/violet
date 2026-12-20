package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerPublicPaths 注册公开接口（无需鉴权）：
//   - GET /settings, /github/contributions, /github/repos
//   - GET /projects, /projects/{id}
//   - GET /announcements
//   - GET /emojis, /emojis/groups/{name}
//
// 注：/api/health 位于 /api/v1 之外，单独处理（此处不注册到 v1 Paths）。
func registerPublicPaths(t *openapi3.T) {
	// ---- 公共 schema ----
	// PublicSettings：公开站点配置（不含敏感字段）
	registerSchema(t, "PublicSettings", openapi3.Schemas{
		"site_name":                optStr("站点名称"),
		"site_url":                 optStr("站点 URL"),
		"posts_per_page":           optInt("每页文章数"),
		"comments_enabled":         optBool("是否开启评论"),
		"comments_moderation":      optBool("评论是否需要审核"),
		"google_login_enabled":     optBool("是否启用 Google 登录"),
		"github_login_enabled":     optBool("是否启用 GitHub 登录"),
		"registration_invite_only": optBool("是否仅限邀请注册；开启时注册页需要邀请链接"),
		"github_username":          optStr("GitHub 用户名"),
		"tech_stack":               optStr("技术栈"),
		"bio":                      optStr("个人简介"),
		"footer_text":              optStr("页脚文案"),
		"icp_number":               optStr("工信部 ICP 备案号（留空不展示）"),
		"police_beian":             optStr("公安联网备案号（留空不展示）"),
		"code_runner_enabled":      optBool("当前实例实际生效的运行器启停状态"),
		"code_runner_languages":    strArray("当前实例实际生效的语言白名单，空数组禁用全部"),
	})

	// ProjectDTO
	completionDate := nullableStr("YYYY-MM-DD；开发中条目为 null")
	completionDate.Value.Format = "date"
	registerSchema(t, "ProjectRoadmapItemPreviewDTO", openapi3.Schemas{
		"id":              reqStr("条目 UUID"),
		"number":          optInt64("项目内稳定编号"),
		"title":           reqStr("纯文本标题"),
		"completion_date": completionDate,
	}, "id", "number", "title", "completion_date")
	registerSchema(t, "ProjectRoadmapProgressDTO", openapi3.Schemas{
		"planned":     optInt("未删除的规划中条目数"),
		"in_progress": optInt("未删除的开发中条目数"),
		"completed":   optInt("未删除的已完成条目数"),
		"total":       optInt("未删除条目总数"),
		"percent":     optInt("已完成数除以总数，四舍五入为整数百分比；无条目为 0"),
	}, "planned", "in_progress", "completed", "total", "percent")
	inProgress := refArray("按位置与编号升序选取至多两条开发中条目；无条目为 []", "ProjectRoadmapItemPreviewDTO")
	maxCurrent := uint64(2)
	inProgress.Value.MaxItems = &maxCurrent
	latestCompleted := *t.Components.Schemas["ProjectRoadmapItemPreviewDTO"].Value
	latestCompleted.Nullable = true
	latestCompleted.Description = "按完成日期及编号倒序选取一条；无已完成条目时为 null"
	registerSchema(t, "ProjectRoadmapSummaryDTO", openapi3.Schemas{
		"progress":         optRef("未删除条目的进度概览", "ProjectRoadmapProgressDTO"),
		"in_progress":      inProgress,
		"latest_completed": {Value: &latestCompleted},
	}, "progress", "in_progress", "latest_completed")
	registerSchema(t, "ProjectReleaseSummaryDTO", openapi3.Schemas{
		"tag":          reqStr("最近正式发布的版本"),
		"published_at": reqStr("实际发布时间（RFC3339）"),
		"count":        optInt("公开正式发布总数，不含草稿和预发布"),
		"html_url":     reqStr("最近正式发布的 GitHub 链接"),
	}, "tag", "published_at", "count", "html_url")
	registerSchema(t, "ProjectDTO", openapi3.Schemas{
		"id":           reqStr("项目 ID（UUID）"),
		"title":        reqStr("项目标题"),
		"slug":         reqStr("唯一网址标识（小写字母数字与单连字符，最多 255 字符）"),
		"description":  optStr("项目描述"),
		"url":          optStr("项目链接"),
		"github_url":   optStr("GitHub 仓库链接"),
		"image_url":    optStr("项目封面图链接"),
		"docs_url":     optStr("已可访问的站内文档路径或 HTTP(S) 链接；空串无文档入口"),
		"status":       strEnum("维护状态；归档项目仍公开", "active", "stable", "archived"),
		"tech_stack":   strArray("技术栈"),
		"sort_order":   optInt("排序权重"),
		"created_at":   optStr("创建时间（RFC3339）"),
		"roadmap":      optRef("仅项目列表附带；无条目时计数为零、开发中为 []、最近完成为 null", "ProjectRoadmapSummaryDTO"),
		"release":      optRef("仅不分页的公开总览附带；正式发布不存在或暂不可用时省略", "ProjectReleaseSummaryDTO"),
		"github_stars": optInt("仅分页 include=stars 时附带；仓库查不到时省略，零颗星为 0"),
	}, "status", "docs_url")

	// AnnouncementDTO
	registerSchema(t, "AnnouncementDTO", openapi3.Schemas{
		"id":           optInt32("公告 ID"),
		"title":        reqStr("标题"),
		"content":      reqStr("内容"),
		"type":         strEnum("公告类型（severity 同义冗余，前端读 severity）", "info", "warning", "success", "error"),
		"severity":     strEnum("严重程度（视觉语义：配色/图标/标签）", "info", "warning", "success", "error"),
		"display":      strEnum("展示形态（banner/card/article）", "banner", "card", "article"),
		"is_active":    optBool("是否启用"),
		"start_time":   optStr("生效时间（RFC3339，可空）"),
		"end_time":     optStr("失效时间（RFC3339，可空）"),
		"sort_order":   optInt("排序权重（越小越靠前）"),
		"affects":      strArray("影响范围（功能模块枚举数组）"),
		"content_md":   optStr("Markdown 源（article 形态）"),
		"content_html": optStr("渲染后 HTML（article 形态）"),
		"cover_image":  optStr("封面图 URL（article 形态）"),
		"excerpt":      optStr("摘要（card/article 形态）"),
		"link_url":     optStr("可选行动链接；无链接时省略"),
		"link_text":    optStr("可选链接文字；为空时省略"),
		"created_at":   optStr("创建时间（RFC3339）"),
		"state":        strEnum("排期状态：仅后台列表返回；live 进行中、scheduled 计划中、ended 已结束、inactive 未启用", "live", "scheduled", "ended", "inactive"),
	})

	// EmojiDTO
	registerSchema(t, "EmojiDTO", openapi3.Schemas{
		"id":           optInt32("表情 ID"),
		"group_id":     optInt32("所属分组 ID"),
		"name":         reqStr("表情名称"),
		"url":          reqStr("表情图片 URL"),
		"token":        reqStr("可直接发进正文的系统表情占位符，形如 [name]"),
		"source_url":   optStr("来源 URL"),
		"gif_url":      optStr("GIF 动图 URL"),
		"text_content": optStr("文字内容（文字表情）"),
		"sort_order":   optInt("排序权重"),
		"meta":         optRef("表情元数据（alias/size/type）", "EmojiMetaDTO"),
	})

	// EmojiMetaDTO 表情元数据（源自 B站 meta 子对象与顶层 type，及可拼接行内标记）
	registerSchema(t, "EmojiMetaDTO", openapi3.Schemas{
		"alias":      optStr("别名，用于搜索/补全"),
		"size":       optInt("尺寸：1=小 2=大"),
		"type":       optInt("门槛/表现类型：1=普通 2=会员专属 3=购买所得 4=颜文字 8=可拼接组合表情"),
		"combinable": optBool("是否作为可拼接行内表情（无缝连接而非单图贴纸发送）"),
	})

	// EmojiGroupDTO
	registerSchema(t, "EmojiGroupDTO", openapi3.Schemas{
		"id":         optInt32("分组 ID"),
		"name":       reqStr("分组名称"),
		"source":     optStr("来源"),
		"cover_url":  optStr("分组封面图 URL"),
		"sort_order": optInt("排序权重"),
		"is_enabled": optBool("是否启用"),
		"type":       optInt("分组类型：1=文字（颜文字组）2=图片"),
		"meta":       optRef("分组元数据（size，picker 渲染尺寸）", "EmojiMetaDTO"),
		"emojis":     refArray("分组内表情", "EmojiDTO"),
	})

	// ---- GET /settings ----
	t.Paths.Set("/settings", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:        []string{"站点配置"},
			Summary:     "获取公开站点配置",
			Description: "返回站点公开配置（不含 github_token 等敏感字段）。",
			Responses: responses(
				200, dataResponse("PublicSettings", "公开站点配置", 200),
			),
		},
	})

	// ---- GET /github/contributions ----
	t.Paths.Set("/github/contributions", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:        []string{"GitHub"},
			Summary:     "GitHub 贡献数据",
			Description: "获取 GitHub 贡献日历数据（绿色方块图）。Token 在后端管理，由站点设置里的 github_username 配置。",
			Responses: responses(
				200, &openapi3.ResponseRef{Value: &openapi3.Response{
					Description: strPtr("GitHub 贡献数据（透传 GitHub API，结构以实际为准）"),
					Content: openapi3.Content{
						"application/json": {Schema: &openapi3.SchemaRef{Value: &openapi3.Schema{
							Type: &openapi3.Types{openapi3.TypeObject},
							Properties: openapi3.Schemas{
								"data": {Value: &openapi3.Schema{
									Type:                 &openapi3.Types{openapi3.TypeObject},
									AdditionalProperties: openapi3.AdditionalProperties{Has: openapi3.Ptr(true)},
									Description:          "GitHub 贡献数据（结构由 GitHub API 决定）",
								}},
								"meta": {Ref: "#/components/schemas/" + compMeta},
							},
						}}},
					},
				}},
			),
		},
	})

	// ---- GET /github/repos ----
	t.Paths.Set("/github/repos", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:        []string{"GitHub"},
			Summary:     "GitHub 仓库数据",
			Description: "获取 GitHub 公开仓库列表。Token 在后端管理。",
			Responses: responses(
				200, dataArrayResponse("ProjectDTO", "GitHub 仓库列表（透传 GitHub API，结构以实际为准）", 200, false),
			),
		},
	})

	registerSchema(t, "GitHubRepoDTO", openapi3.Schemas{
		"name": reqStr("仓库名"), "description": reqStr("项目简介"), "url": reqStr("仓库地址"),
		"language": reqStr("主要语言"), "stars": optInt("星标数"), "forks": optInt("Fork 数"), "pinned": optBool("是否置顶"),
	})
	get(t, "/github/repos/{owner}/{repo}", &openapi3.Operation{
		Tags: []string{"GitHub"}, Summary: "读取公开 GitHub 仓库", Security: securityCookie(),
		Description: "只接受仓库标识，固定 GitHub API 主机、禁止重定向、拒绝私有仓库。服务端缓存 5 分钟，每 IP 每分钟 30 次。",
		Parameters:  openapi3.Parameters{pathStrParam("owner", "所有者"), pathStrParam("repo", "仓库名")},
		Responses:   responses(200, dataResponse("GitHubRepoDTO", "公开仓库元数据", 200), 400, errorResponse("无效的仓库标识"), 401, errorResponse("请先登录"), 429, errorResponse("请求过于频繁"), 500, errorResponse("GitHub 暂不可用")),
	})

	// ---- GET /projects ----
	t.Paths.Set("/projects", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:        []string{"项目"},
			Summary:     "项目列表",
			Description: "每个项目附带路线图进度及条目摘要；不传 page/limit 时返回全部，并附带可用的公开 GitHub 正式发布摘要。传入任一参数时返回 offset 分页结果，可用 status 过滤维护状态，include=release 时同样附带正式发布摘要。",
			Parameters: openapi3.Parameters{
				pageParam(), limitParam(100),
				queryStrParam("status", "分页时按维护状态过滤：active（开发中）、stable（维护中）、archived（已归档），空=全部"),
				queryStrParam("include", "分页时可逗号组合：release 附带正式发布摘要（与不分页总览同一来源）；stars 在服务端批量附带 GitHub 星标 github_stars，查不到的仓库不返回该字段"),
			},
			Responses: responses(
				200, dataArrayResponse("ProjectDTO", "项目列表（分页请求附带 meta.pagination）", 200, true),
			),
		},
	})

	// ---- GET /projects/{id} ----
	t.Paths.Set("/projects/{id}", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:       []string{"项目"},
			Summary:    "项目详情",
			Parameters: openapi3.Parameters{pathStrParam("id", "项目 ID（UUID）")},
			Responses: responses(
				200, dataResponse("ProjectDTO", "项目详情", 200),
			),
		},
	})

	get(t, "/projects/by-slug/{slug}", &openapi3.Operation{
		Tags:       []string{"项目"},
		Summary:    "按 slug 获取项目详情",
		Parameters: openapi3.Parameters{pathStrParam("slug", "项目网址标识")},
		Responses: responses(
			200, dataResponse("ProjectDTO", "项目详情", 200),
			404, errorResponse("项目不存在"),
		),
	})

	// ---- GET /announcements ----
	t.Paths.Set("/announcements", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:        []string{"公告"},
			Summary:     "生效公告列表",
			Description: "获取当前生效的公告列表（非分页）。",
			Responses: responses(
				200, dataArrayResponse("AnnouncementDTO", "生效公告列表", 200, false),
			),
		},
	})

	// ---- GET /announcements/{id} ----
	t.Paths.Set("/announcements/{id}", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:        []string{"公告"},
			Summary:     "生效公告详情",
			Description: "按 ID 获取单个生效公告（article 详情页用，非生效返回 404）。",
			Parameters:  openapi3.Parameters{pathIntParam("id", "公告 ID")},
			Responses: responses(
				200, dataResponse("AnnouncementDTO", "公告详情", 200),
				404, errorResponse("公告不存在或未生效"),
			),
		},
	})

	// ---- GET /emojis ----
	t.Paths.Set("/emojis", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:        []string{"表情"},
			Summary:     "获取所有启用表情分组",
			Description: "返回所有启用（is_enabled=true）的表情分组及其表情（非分页）。",
			Responses: responses(
				200, dataArrayResponse("EmojiGroupDTO", "启用的表情分组列表", 200, false),
			),
		},
	})

	// ---- GET /emojis/catalog ----
	t.Paths.Set("/emojis/catalog", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:        []string{"表情"},
			Summary:     "获取渲染用表情目录",
			Description: "返回全部表情分组，含已停用的分组，启用分组排在前面。用于把已有内容里的 [name] 显示成表情：停用只影响以后能否选用，不影响历史内容显示。",
			Responses: responses(
				200, dataArrayResponse("EmojiGroupDTO", "全部表情分组（启用在前）", 200, false),
			),
		},
	})

	// ---- GET /emojis/groups/{name} ----
	t.Paths.Set("/emojis/groups/{name}", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:       []string{"表情"},
			Summary:    "按名称获取指定表情分组",
			Parameters: openapi3.Parameters{pathStrParam("name", "分组名称")},
			Responses: responses(
				200, dataResponse("EmojiGroupDTO", "指定名称的表情分组", 200),
			),
		},
	})

	// ---- GET /stats ----
	registerSchema(t, "PublicStats", openapi3.Schemas{
		"total_posts":           optInt64("文章总数"),
		"total_comments":        optInt64("评论总数"),
		"pending_comments":      optInt64("待审评论数"),
		"pending_friend_links":  optInt64("待审友链数"),
		"failing_subscriptions": optInt64("失败中的订阅数"),
		"total_views":           optInt64("总浏览量"),
		"today_views":           optInt64("今日浏览量"),
		"yesterday_views":       optInt64("昨日浏览量"),
		"week_comments":         optInt64("本周评论数"),
		"last_week_comments":    optInt64("上周评论数"),
	})
	get(t, "/stats", &openapi3.Operation{
		Tags:    []string{"统计"},
		Summary: "站点公开统计",
		Responses: responses(
			200, dataResponse("PublicStats", "站点公开统计", 200),
		),
	})

	// ---- GET /releases ----
	registerSchema(t, "ReleaseCategory", openapi3.Schemas{
		"label": reqStr("分类标题（如「新功能」「Bug 修复」）"),
		"items": strArray("该分类下的条目"),
	})
	registerSchema(t, "ReleaseDTO", openapi3.Schemas{
		"tag":          reqStr("版本号（如 v2.8.9）"),
		"name":         reqStr("发布标题"),
		"published_at": reqStr("发布时间（ISO8601）"),
		"body":         optStr("release notes 原始 Markdown"),
		"categories":   refArray("按标题解析出的分类条目", "ReleaseCategory"),
		"breaking":     optBool("是否含 breaking change"),
		"html_url":     optStr("GitHub Release 页链接"),
	})
	registerSchema(t, "ReleasesResponse", openapi3.Schemas{
		"current_version": reqStr("最新版本号"),
		"releases":        refArray("全部发布版本（时间倒序）", "ReleaseDTO"),
	})
	get(t, "/releases", &openapi3.Operation{
		Tags:    []string{"更新日志"},
		Summary: "版本更新日志",
		Description: "代理 GitHub Releases 并解析 body 为分类条目；Redis 缓存约 1 小时，" +
			"上游失败时回退缓存。",
		Responses: responses(
			200, dataResponse("ReleasesResponse", "版本列表", 200),
		),
	})

	// ---- admin 项目 CRUD ----
	registerSchema(t, "ProjectRequest", openapi3.Schemas{
		"title":       reqStr("项目标题"),
		"slug":        optStr("小写字母数字与单连字符，最多 255 字符；创建时为空按标题生成，更新时省略保留原值"),
		"description": optStr("项目描述"),
		"url":         optStr("项目链接"),
		"github_url":  optStr("GitHub 仓库链接"),
		"image_url":   optStr("封面图链接"),
		"docs_url":    optStr("已可访问的站内路径或 HTTP(S) 链接；空串移除入口，更新时省略保留原值"),
		"status":      strEnum("项目状态；创建时默认 active，更新时省略保留原值", "active", "stable", "archived"),
		"tech_stack":  strArray("技术栈"),
		"sort_order":  optInt("排序权重"),
	}, "title")

	post(t, "/admin/projects", &openapi3.Operation{
		Tags:        []string{"项目"},
		Summary:     "创建项目",
		Description: "需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("ProjectRequest", true, "项目信息"),
		Responses: responses(
			201, messageResponse("项目已创建"),
			400, errorResponse("标题、slug、项目状态或文档地址不合法"),
			409, errorResponse("项目 slug 已被占用"),
		),
	})

	put(t, "/admin/projects/{id}", &openapi3.Operation{
		Tags:        []string{"项目"},
		Summary:     "更新项目",
		Description: "需管理员权限。全量替换；slug、status 和 docs_url 省略时保留原值。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "项目 ID"), csrfHeaderParam()},
		RequestBody: jsonBody("ProjectRequest", true, "项目信息"),
		Responses: responses(
			200, messageResponse("项目已更新"),
			400, errorResponse("标题、slug、项目状态或文档地址不合法"),
			404, errorResponse("项目不存在"),
			409, errorResponse("项目 slug 已被占用"),
		),
	})

	del(t, "/admin/projects/{id}", &openapi3.Operation{
		Tags:        []string{"项目"},
		Summary:     "删除项目",
		Description: "需管理员权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "项目 ID"), csrfHeaderParam()},
		Responses: responses(
			200, messageResponse("项目已删除"),
			404, errorResponse("项目不存在"),
		),
	})
}
