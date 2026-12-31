package openapi

import "github.com/getkin/kin-openapi/openapi3"

func registerDiaryPaths(t *openapi3.T) {
	registerSchema(t, "DiaryAuthorDTO", openapi3.Schemas{
		"id":           reqStr("作者 UUID"),
		"username":     reqStr("作者用户名"),
		"display_name": reqStr("作者展示名"),
		"avatar_url":   reqStr("作者头像地址，可为空串"),
		"is_bot":       optBool("是否为站内 Bot 账号"),
	}, "id", "username", "display_name", "avatar_url", "is_bot")

	registerSchema(t, "DiaryDTO", openapi3.Schemas{
		"id":           reqStr("日记 UUID"),
		"diary_date":   reqStr("日记归属日期，YYYY-MM-DD（站点时区）"),
		"title":        reqStr("日记标题，可为空串"),
		"content_md":   reqStr("正文 Markdown 源"),
		"content_html": reqStr("阅读端预渲染 HTML"),
		"mood":         reqStr("心情标签，可为空串"),
		"images":       strArray("配图 URL 列表，最多 4 张"),
		"author":       optRef("作者公开资料", "DiaryAuthorDTO"),
		"created_at":   reqStr("创建时间，RFC3339"),
		"updated_at":   reqStr("最近更新时间，RFC3339"),
	}, "id", "diary_date", "title", "content_md", "content_html", "mood", "images", "author", "created_at", "updated_at")

	get(t, "/diaries", &openapi3.Operation{
		Tags:    []string{"莫芙日记"},
		Summary: "公开莫芙日记流",
		Description: "匿名按日期（diary_date）与创建时间倒序游标分页读取莫芙日记，" +
			"支持按年份、月份与心情筛选。",
		Parameters: openapi3.Parameters{
			queryStrParam("cursor", "下一页不透明游标"),
			queryIntParam("year", "按年份筛选（4 位数字，如 2026）"),
			queryIntParam("month", "按月份筛选（1–12，须与 year 同时传入）"),
			queryStrParam("mood", "按心情精确筛选"),
			limitParam(50),
		},
		Responses: responses(
			200, dataArrayResponse("DiaryDTO", "公开莫芙日记列表", 200, true),
			400, errorResponse("分页游标或筛选参数非法"),
		),
	})

	get(t, "/diaries/{id}", &openapi3.Operation{
		Tags:        []string{"莫芙日记"},
		Summary:     "公开莫芙日记详情",
		Description: "匿名按 ID 读取单篇莫芙日记；不存在或 ID 非法一律 404。",
		Parameters:  openapi3.Parameters{pathStrParam("id", "日记 UUID")},
		Responses: responses(
			200, dataResponse("DiaryDTO", "莫芙日记详情", 200),
			404, errorResponse("日记不存在"),
		),
	})

	del(t, "/admin/diaries/{id}", &openapi3.Operation{
		Tags:        []string{"莫芙日记管理"},
		Summary:     "删除莫芙日记",
		Description: "管理员物理删除指定莫芙日记并释放其素材引用。需 note:manage 权限。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "日记 UUID"), csrfHeaderParam()},
		Responses: responses(
			204, noContentResponse("日记已删除"),
			401, errorResponse("未认证"),
			403, errorResponse("缺少 note:manage 权限"),
			404, errorResponse("日记不存在"),
		),
	})
}
