package routing

import (
	"fmt"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"violet-api/internal/middleware"
	"violet-api/internal/openapi"
)

// RegisterRoutes 注册全部业务路由。
//
// r 在调用前应已挂载全局中间件（Recoverer/RequestID/Logger/CORS/SecurityHeaders）。
// 本函数负责：健康检查、API v1（公开 + admin sub-router）、MCP 端点、图片服务。
func RegisterRoutes(r chi.Router, d *Deps) {
	cfg := d.Cfg

	// 健康检查（无版本前缀）
	r.Get("/api/health", healthHandler)

	// =====================================================
	// API v1（公开路由 + admin sub-router）
	// =====================================================
	r.Route("/api/v1", func(v1 chi.Router) {
		// CSRF 防护（仅 state-changing 方法校验；GET/HEAD/OPTIONS 免验）。
		// 与 cookie 鉴权方案配套：浏览器自动携带 cookie，必须额外校验 X-CSRF-Token。
		// opaque session 模型下无 refresh 端点，CSRF 保护所有写操作，无显式豁免。
		v1.Use(middleware.CSRF(cfg.Cookie, nil))
		if d.PublicCache != nil {
			v1.Use(d.PublicCache.InvalidateOnMutation(isPublicCacheInvalidatingRequest))
		}

		// OpenAPI 文档端点（无需 CSRF/鉴权，仅返回结构描述，供 Apifox 导入）
		v1.Get("/openapi.json", openapi.Handler())

		// 公开站点设置、站点身份与只读统计
		v1.With(d.cachePublic()).Get("/settings", d.Settings.GetPublicSettings)
		registerSiteIdentityRoutes(v1, d)
		registerSiteImpressionRoutes(v1, d)
		registerMusicPublicRoutes(v1, d)
		registerPresencePublicRoutes(v1, d)
		registerDrawPresetPublicRoutes(v1, d)
		registerMofuBotRoutes(v1, d)
		v1.Get("/stats", d.Stats.GetPublicStats)

		// GitHub 数据（公开，Token 在后端管理）
		v1.Route("/github", func(r chi.Router) {
			r.Get("/contributions", d.GitHub.GetContributions)
			r.Get("/repos", d.GitHub.GetRepos)
			r.With(d.SessionAuth, d.limit("link_cards", "GET /api/v1/github/repos/{owner}/{repo}")).Get("/repos/{owner}/{repo}", d.GitHub.GetRepo)
		})

		// 更新日志（公开，后端代理 GitHub Releases + Redis 缓存）
		v1.Get("/releases", d.Releases.GetReleases)

		// 认证
		registerAuthRoutes(v1, d)

		// 文章（前台公开）
		registerPostPublicRoutes(v1, d)

		// 标签（公开 List + 管理写操作）
		registerTagRoutes(v1, d)

		// 评论（前台公开 + 双轨认证 + admin 审核写操作散在 /comments/{id}）
		registerCommentRoutes(v1, d)

		// 推文（公开时间线/详情/用户列表 + 登录发布/删除）
		registerTweetRoutes(v1, d)

		// 媒体（公开获取 + 登录上传 + 音乐/表情公开查询）
		registerMediaRoutes(v1, d)

		// 通知（登录用户：列表/未读计数/标记已读）
		registerNotificationRoutes(v1, d)

		// 聊天（登录用户：私聊/私有房间/消息/事件流/推送订阅）
		registerChatRoutes(v1, d)

		// 自定义表情（登录用户：自助上传/删除/收藏）
		registerCustomEmojiRoutes(v1, d)

		// 项目 / 公告（公开）
		v1.Route("/projects", func(r chi.Router) {
			r.With(d.cachePublic()).Get("/", d.Content.ListProjects)
			registerRoadmapPublicRoutes(r, d.Roadmap)
			r.With(d.cachePublic()).Get("/by-slug/{slug}", d.Content.GetProjectBySlug)
			r.With(d.cachePublic()).Get("/{id}", d.Content.GetProject)
		})
		v1.Route("/announcements", func(r chi.Router) {
			r.With(d.cachePublic()).Get("/", d.Content.ListActiveAnnouncements)
			r.With(d.cachePublic()).Get("/{id}", d.Content.GetActiveAnnouncement)
		})

		// 友链（前台公开：列表 + 申请 + 发码）
		registerFriendLinkRoutes(v1, d)

		// 链接卡片（公开批量取卡片；IP 限流）
		registerLinkCardRoutes(v1, d)

		// 系列书（前台公开：书架 + 详情 + 章节上下文）
		registerSeriesRoutes(v1, d)

		// 图集（前台公开浏览流与详情）
		registerGalleryPublicRoutes(v1, d)

		// 笔记（前台公开：知识笔记流 + 详情）
		registerNotePublicRoutes(v1, d)
		// 莫芙日记（前台公开：MofuBot 专属每日日记流 + 详情）
		registerDiaryPublicRoutes(v1, d)
		v1.With(d.cachePublic()).Get("/journal", d.Journal.Browse)
		v1.With(d.cachePublic()).Get("/journal/growth", d.Journal.Growth)
		v1.Get("/journal/progress/{projectId}/{day}", d.Journal.GetDay)
		// 人设档案（前台公开：唯一当前人设）
		registerPersonaPublicRoute(v1, d)

		// 简历（公开主简历 + 本人工作区）
		registerResumeRoutes(v1, d)

		// 发布物（首页统一文章、笔记与图集时间流）
		registerPublicationRoutes(v1, d)

		// 代码运行器（登录可执行，SSE 用 GET 绕过 CSRF）
		registerCodeRunnerRoutes(v1, d)
		registerOMPUsageQueryRoutes(v1, d)

		// 管理后台（独立 sub-router，SessionAuth + AdminRequired 基线）
		v1.Mount("/admin", NewAdminRouter(d))
	})

	// MCP 端点（顶层挂载，绕过 v1 CSRF/SessionAuth；PAT 鉴权在 handler 内）
	registerMCPRoutes(r, d)

	registerOMPUsageIngestRoute(r, d)

	// 图片服务（动态 resize/转码 + 二级缓存 + ETag/304）
	r.With(d.limit("image_processing", "GET "+cfg.UploadPathPrefix+"*")).Get(cfg.UploadPathPrefix+"*", d.Image.ServeImage)
}

// healthHandler 健康检查（无版本前缀，无鉴权）。
func healthHandler(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	fmt.Fprintf(w, `{"status":"ok","message":"博客 API 服务运行中"}`)
}

// --- 公开域路由注册函数 ---

// registerAuthRoutes 注册 /auth 路由。
// 公开端点（csrf-token/register/login 等）+ 限流防暴力；session 端点只读探活；
// 登录态组（logout/me/profile/password）。
func registerAuthRoutes(v1 chi.Router, d *Deps) {
	authH := d.Auth

	v1.Route("/auth", func(r chi.Router) {
		r.Get("/csrf-token", authH.GetCSRFToken)
		// 认证类接口限流（防暴力破解与邮件轰炸）
		r.With(d.limit("auth", "POST /api/v1/auth/register")).Post("/register", authH.Register)
		r.With(d.limit("auth", "POST /api/v1/auth/verify-email")).Post("/verify-email", authH.VerifyEmail)
		r.With(d.limit("auth", "POST /api/v1/auth/invites/preview")).Post("/invites/preview", d.Invite.Preview)
		r.With(d.limit("auth", "POST /api/v1/auth/login")).Post("/login", authH.Login)
		r.With(d.limit("auth", "POST /api/v1/auth/google")).Post("/google", authH.GoogleLogin)
		r.With(d.limit("auth", "POST /api/v1/auth/github")).Post("/github", authH.GithubLogin)
		r.With(d.limit("auth", "POST /api/v1/auth/link/confirm")).Post("/link/confirm", authH.ConfirmLink)
		r.With(d.limit("auth", "POST /api/v1/auth/forgot-password")).Post("/forgot-password", authH.ForgotPassword)
		r.With(d.limit("auth", "POST /api/v1/auth/reset-password")).Post("/reset-password", authH.ResetPassword)

		// SSR 探活端点：只读校验当前 session，不续期、不写 cookie（命门不变量①）
		r.With(d.SessionAuthReadOnlyMW).
			Get("/session", authH.Session)

		r.Group(func(r chi.Router) {
			r.Use(d.SessionAuth)
			r.Post("/logout", authH.Logout)
			r.Get("/me", authH.GetMe)
			r.Patch("/profile", authH.UpdateProfile)
			r.Patch("/password", authH.ChangePassword)
			// 设置页「登录方式」管理（登录态）
			r.Post("/connections/{provider}", authH.BindConnection)
			r.Delete("/connections/{provider}", authH.UnbindConnection)
		})
	})
}

// registerPostPublicRoutes 注册 /posts 前台公开路由。
func registerPostPublicRoutes(v1 chi.Router, d *Deps) {
	postH := d.Post
	v1.Route("/posts", func(r chi.Router) {
		r.With(d.cachePublic()).Get("/", postH.ListPublished)
		r.With(d.cachePublic()).Get("/filters/tags", postH.FilterTags)
		r.With(d.cachePublic()).Get("/archive", postH.ArchiveYears)
		r.With(d.cachePublic()).Get("/archive/{year}", postH.ArchiveByYear)
		r.Get("/search", postH.SearchPublished)
		r.With(d.cachePublic()).Get("/{slug}", postH.GetBySlug)
		r.Post("/{id}/view", postH.IncrementView)
	})
}

// registerSeriesRoutes 注册 /series 前台公开路由（PRD-0021）。
// 章节上下文按文章 slug 反查（阅读器壳与文章页归属标注消费）。
func registerSeriesRoutes(v1 chi.Router, d *Deps) {
	seriesH := d.Series
	v1.Route("/series", func(r chi.Router) {
		r.With(d.cachePublic()).Get("/", seriesH.ListPublished)
		r.With(d.cachePublic()).Get("/context/{postSlug}", seriesH.GetChapterContext)
		r.With(d.cachePublic()).Get("/{slug}", seriesH.GetBySlug)
	})
}

func registerNotePublicRoutes(v1 chi.Router, d *Deps) {
	noteH := d.Note
	v1.Route("/notes", func(r chi.Router) {
		r.With(d.cachePublic()).Get("/", noteH.BrowsePublished)
		r.With(d.cachePublic()).Get("/sidebar", noteH.Sidebar)
		r.With(d.cachePublic()).Get("/books/{id}", noteH.GetPublicBook)
		r.With(d.cachePublic()).Get("/{id}", noteH.GetPublished)
	})
}

func registerDiaryPublicRoutes(v1 chi.Router, d *Deps) {
	if d.Diary == nil {
		return
	}
	v1.Route("/diaries", func(r chi.Router) {
		r.With(d.cachePublic()).Get("/", d.Diary.ListPublic)
		r.With(d.cachePublic()).Get("/{id}", d.Diary.GetPublic)
	})
}
func registerPersonaPublicRoute(v1 chi.Router, d *Deps) {
	v1.With(d.cachePublic()).Get("/persona", d.Persona.GetActive)
}

func registerGalleryPublicRoutes(v1 chi.Router, d *Deps) {
	galleryH := d.Gallery
	v1.With(d.cachePublic()).Get("/gallery-summary", galleryH.PublishedSummary)
	v1.Route("/galleries", func(r chi.Router) {
		r.With(d.cachePublic()).Get("/", galleryH.BrowsePublished)
		r.Get("/search", galleryH.SearchPublished)
		r.With(d.cachePublic()).Get("/{slug}", galleryH.GetPublished)
	})
}

func registerPublicationRoutes(v1 chi.Router, d *Deps) {
	if d.Publication == nil {
		return
	}
	v1.With(d.cachePublic()).Get("/publications", d.Publication.List)
}

func registerSiteIdentityRoutes(v1 chi.Router, d *Deps) {
	if d.SiteIdentity == nil {
		return
	}
	v1.With(d.cachePublic()).Get("/site-identity", d.SiteIdentity.Get)
}

func registerSiteImpressionRoutes(v1 chi.Router, d *Deps) {
	if d.SiteImpression == nil || d.SiteImpressionIdentity == nil {
		return
	}
	v1.Get("/site-impressions", d.SiteImpression.Get)
	v1.With(d.limit("site-impressions", "POST /api/v1/site-impressions")).Post("/site-impressions", d.SiteImpression.Post)
}

// registerTagRoutes 注册 /tags 路由（公开 List + 登录管理员写操作）。
func registerTagRoutes(v1 chi.Router, d *Deps) {
	perm := d.PermissionChecker
	tagH := d.Tag

	v1.Route("/tags", func(r chi.Router) {
		r.With(d.cachePublic()).Get("/", tagH.List) // 公开

		r.Group(func(r chi.Router) {
			r.Use(d.SessionAuth)
			r.Use(middleware.AdminRequired(perm))
			r.With(middleware.RequirePermission(perm, "tag:create")).Post("/", tagH.Create)
			r.With(middleware.RequirePermission(perm, "tag:update")).Patch("/{id}", tagH.Update)
			r.With(middleware.RequirePermission(perm, "tag:delete")).Delete("/{id}", tagH.Delete)
		})
	})
}

// registerCommentRoutes 注册评论前台路由。
// 评论方法散在多个前缀：/posts/{postId}/comments、/comments/{id}、/comments/{commentId}/replies 等。
// admin 审核列表走 NewAdminRouter 内 /admin/comments。
func registerCommentRoutes(v1 chi.Router, d *Deps) {
	perm := d.PermissionChecker
	commentH := d.Comment
	// /posts/{postId}/comments（列表 OptionalAuth；创建 OptionalAuth + 限流；发码独立限流）
	v1.Route("/posts/{postId}/comments", func(r chi.Router) {
		r.With(d.OptionalAuth).
			Get("/", commentH.ListByPost)
		r.With(
			d.OptionalAuth,
			d.limit("comment", "POST /api/v1/posts/{postId}/comments"),
		).Post("/", commentH.Create)
		r.With(d.limit("comment_code", "POST /api/v1/posts/{postId}/comments/code")).Post("/code", commentH.SendCode)
	})

	// 评论回复列表（公开 + OptionalAuth）
	v1.With(d.OptionalAuth).
		Get("/comments/{commentId}/replies", commentH.ListReplies)

	// 全站最新已审核评论（公开橱窗，首页「尺素」区块；静态段 latest 优先于 {id} 匹配）
	v1.With(d.cachePublic()).Get("/comments/latest", commentH.ListLatest)

	// 批注按块聚合统计
	v1.With(d.OptionalAuth).
		Get("/posts/{postId}/annotations/summary", commentH.AnnotationSummary)

	// 评论反应（DDD commentReactionContainer）
	crH := d.CommentReaction
	v1.Route("/comments/{comment_id}/reactions", func(r chi.Router) {
		r.With(d.OptionalAuth).
			Get("/", crH.GetCommentReactions)
		r.With(d.SessionAuth).
			With(d.limit("comment", "POST /api/v1/comments/{comment_id}/reactions")).
			Post("/", crH.AddReaction)
		r.With(d.SessionAuth). // 删除反应需认证，防匿名删除他人反应
					Delete("/{emoji_id}", crH.RemoveReaction)
	})
	v1.With(d.OptionalAuth).
		Post("/comments/reactions/batch", crH.GetReactionsBatch)

	// 评论审核/删除（admin 权限，但路径在 /comments/{id} 不在 /admin 下）
	v1.Route("/comments/{id}", func(r chi.Router) {
		r.Group(func(r chi.Router) {
			r.Use(d.SessionAuth)
			r.Use(middleware.AdminRequired(perm))
			r.Patch("/approve", commentH.Approve)
			r.Patch("/spam", commentH.MarkSpam)
			r.Delete("/", commentH.Delete)
		})
	})
}

// registerMediaRoutes 注册媒体相关路由（公开获取 + 登录上传 + 音乐/表情公开查询）。
func registerMediaRoutes(v1 chi.Router, d *Deps) {
	mediaH := d.Media

	// 媒体（公开获取详情 + 登录列表/删除/批量删除）
	v1.Route("/media", func(r chi.Router) {
		r.Get("/{id}", mediaH.GetMedia)
		r.Group(func(r chi.Router) {
			r.Use(d.SessionAuth)
			r.Get("/", mediaH.ListFiles)
			r.Delete("/{id}", mediaH.DeleteOwnFile)
			r.Post("/batch-delete", mediaH.BatchDeleteOwnMedia)
		})
	})

	// 上传写入共用额度，分片请求多、单独计数；取消、状态与策略读取不占写配额。
	v1.Route("/uploads", func(r chi.Router) {
		r.Use(d.SessionAuth)
		if d.RuntimeSettings != nil {
			r.Get("/policy", d.RuntimeSettings.GetUploadQueuePolicy)
		}
		r.With(d.limit("upload", "POST /api/v1/uploads")).Post("/", mediaH.InitUploadSession)
		r.With(d.limit("upload-chunk", "PUT /api/v1/uploads/{uploadId}/chunks/{index}")).Put("/{uploadId}/chunks/{index}", mediaH.SaveUploadChunk)
		r.With(d.limit("upload", "POST /api/v1/uploads/{uploadId}/complete")).Post("/{uploadId}/complete", mediaH.CompleteUpload)
		r.Delete("/{uploadId}", mediaH.CancelUpload)
		r.Get("/{uploadId}", mediaH.GetUploadStatus)
		r.With(d.limit("upload", "POST /api/v1/uploads/thumbnail")).Post("/thumbnail", mediaH.UploadThumbnail)
		r.With(d.limit("upload", "POST /api/v1/uploads/replace")).Post("/replace", mediaH.ReplaceMediaFile)
		r.With(d.limit("upload", "POST /api/v1/uploads/emoji")).Post("/emoji", mediaH.UploadEmoji)
		r.Get("/instant", mediaH.CheckInstantUpload)
	})

	// 表情（公开）
	v1.Route("/emojis", func(r chi.Router) {
		r.Get("/", mediaH.GetAllEmojis)
		r.Get("/catalog", mediaH.GetEmojiRenderCatalog)
		r.Get("/groups/{name}", mediaH.GetEmojiGroupByName)
	})
}

// registerTweetRoutes 注册推文路由（PRD-0013）。
// 时间线/详情/用户列表/评论列表公开；发布登录 + 发布限流；
// 评论发/删登录（作者或 tweet:delete-any 的双重判定在 application 层，路由仅卡登录）。
func registerTweetRoutes(v1 chi.Router, d *Deps) {
	tweetH := d.Tweet

	v1.Route("/tweets", func(r chi.Router) {
		r.Use(func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Cache-Control", "no-store")
				next.ServeHTTP(w, r)
			})
		})
		r.With(d.SessionAuth, d.limits([]string{"x-preview-minute", "x-preview-day"}, "POST /api/v1/tweets/external/preview")).Post("/external/preview", tweetH.PreviewExternal)
		r.With(d.SessionAuth, d.limit("x-resolve", "GET /api/v1/tweets/external/resolve")).Get("/external/resolve", tweetH.ResolveExternal)
		r.With(d.SessionAuth).Delete("/external/{externalId}", tweetH.WithdrawExternal)
		r.With(d.SessionAuth, d.limit("x-refresh", "POST /api/v1/tweets/external/{externalId}/refresh")).Post("/external/{externalId}/refresh", tweetH.RefreshExternal)
		// 拖动进度会产生连续 Range 请求，限额按单 IP 放宽。
		r.With(d.limit("x-video", "GET /api/v1/tweets/external/{externalId}/media/{index}/video")).Get("/external/{externalId}/media/{index}/video", tweetH.ExternalVideo)
		r.With(d.OptionalAuth).Get("/", tweetH.ListTimeline)
		r.Get("/sidebar", tweetH.Sidebar)
		r.With(d.OptionalAuth).Get("/search", tweetH.Search)
		// 置顶卡片也要带当前访客的点赞状态，与时间线一致。
		r.With(d.OptionalAuth).Get("/pinned", tweetH.Pinned)
		r.With(d.OptionalAuth).Get("/{id}", tweetH.Get)
		r.Get("/{id}/context", tweetH.DetailContext)
		r.With(d.limit("tweet-views", "POST /api/v1/tweets/{id}/views")).Post("/{id}/views", tweetH.RecordView)
		r.With(d.OptionalAuth).Get("/topics/{tag}", tweetH.ListByTopic)
		r.With(d.SessionAuth, d.limit("tweet", "POST /api/v1/tweets")).Post("/", tweetH.Create)
		r.With(d.SessionAuth).Delete("/{id}", tweetH.Delete)
		r.With(d.SessionAuth).Post("/{id}/like", tweetH.Like)
		r.With(d.SessionAuth).Delete("/{id}/like", tweetH.Unlike)
		// 评论：列表公开；发/删登录（作者或 tweet:delete-any 在 application 层）
		r.With(d.OptionalAuth).Get("/{id}/comments", tweetH.ListComments)
		r.With(d.SessionAuth).Post("/{id}/comments", tweetH.CreateComment)
		r.With(d.SessionAuth).Delete("/{id}/comments/{commentId}", tweetH.DeleteComment)
		r.With(d.OptionalAuth).Get("/{id}/comments/{commentId}/replies", tweetH.ListReplies)
		reactions := d.TweetCommentReaction
		r.With(d.OptionalAuth).Get("/{id}/comments/{commentId}/reactions", reactions.List)
		r.With(d.OptionalAuth).Post("/{id}/comments/reactions/batch", reactions.Batch)
		r.With(d.SessionAuth, d.limit("comment", "POST /api/v1/tweets/{id}/comments/{commentId}/reactions")).
			Post("/{id}/comments/{commentId}/reactions", reactions.Add)
		r.With(d.SessionAuth).Delete("/{id}/comments/{commentId}/reactions/{emojiId}", reactions.Remove)
	})

	// 用户主页公开资料与推文列表（公开，支持 OptionalAuth 获取 is_liked）
	if d.PublicProfile != nil {
		v1.With(d.OptionalAuth).Get("/users/{username}", d.PublicProfile.Get)
		v1.With(d.OptionalAuth).Get("/users/{username}/activity", d.PublicProfile.List)
	}
	v1.With(d.OptionalAuth).Get("/users/{username}/tweets", tweetH.ListByUser)
}

// registerCodeRunnerRoutes 注册 /code-runner 路由（登录可执行，SSE 用 GET）。
func registerCodeRunnerRoutes(v1 chi.Router, d *Deps) {
	codeRunnerH := d.CodeRunner
	v1.Get("/code-runner/policy", codeRunnerH.Policy)

	v1.Route("/code-runner", func(r chi.Router) {
		r.Use(d.SessionAuth)
		r.With(d.limit("code_runner", "POST /api/v1/code-runner/run")).Post("/run", codeRunnerH.Run)
		r.Get("/tasks/{id}", codeRunnerH.GetTask)
		r.With(d.limit("code_runner", "POST /api/v1/code-runner/run/stream")).Post("/run/stream", codeRunnerH.RunStream)
		r.Get("/stream", codeRunnerH.Stream)
	})
}

// registerMCPRoutes 注册 MCP 端点（顶层 r，独立限流维度）。
// /api/v1/mcp 为统一 PAT 主入口（按 scope 与可选 ?domains= 动态过滤，对抓取类 tools/call 叠加 mcp-scraper 限流）；
// /api/v1/mcp/reader 为匿名公开只读通道；其余子路径保留作兼容按域入口。
// 绕过 v1 的 CSRF（MCP 是 JSON-RPC、无 X-CSRF-Token）与 SessionAuth（用 PAT）。
func registerMCPRoutes(r chi.Router, d *Deps) {
	mcp := d.MCP
	invalidateMCP := d.invalidatePublicCache()
	scraperLimit := d.limit("mcp-scraper", "* /api/v1/mcp (scraper tools)", "* /api/v1/mcp/scraper")

	primary := mcp.Unified
	if primary == nil {
		primary = mcp.Post
	}
	r.With(d.limit("mcp", "* /api/v1/mcp"), limitMCPScraperCalls(scraperLimit), invalidateMCP).
		Handle("/api/v1/mcp", primary)
	r.With(scraperLimit, invalidateMCP).
		Handle("/api/v1/mcp/scraper", mcp.Scraper)
	r.With(d.limit("mcp-notes", "* /api/v1/mcp/notes"), invalidateMCP).
		Handle("/api/v1/mcp/notes", mcp.Notes)
	r.With(d.limit("mcp-roadmap", "* /api/v1/mcp/roadmap"), invalidateMCP).
		Handle("/api/v1/mcp/roadmap", mcp.Roadmap)
	r.With(d.limit("mcp-reader", "* /api/v1/mcp/reader")).
		Handle("/api/v1/mcp/reader", mcp.Public)
	r.With(d.limit("mcp-comments", "* /api/v1/mcp/comments"), invalidateMCP).
		Handle("/api/v1/mcp/comments", mcp.Comments)
	if mcp.Resumes != nil {
		r.With(d.limit("mcp-resumes", "* /api/v1/mcp/resumes"), invalidateMCP).
			Handle("/api/v1/mcp/resumes", mcp.Resumes)
	}
}

// registerFriendLinkRoutes 注册友链前台公开路由。
//
// 公开端点：
//   - GET /friend-links：仅 approved 列表（前台首页展示）
//   - POST /friend-links：申请友链（OptionalAuth + 申请限流；登录跳验证码）
//   - POST /friend-links/code：匿名申请第一步，发送邮箱验证码（独立限流）
//
// 审核/写操作在 admin sub-router 内（friendlink:view/manage 权限码细分）。
// 与评论域同构：OptionalAuth 让登录态享受简化流程，匿名走邮箱验证码两步流。
func registerFriendLinkRoutes(v1 chi.Router, d *Deps) {
	friendLinkH := d.FriendLink

	v1.Route("/friend-links", func(r chi.Router) {
		r.With(d.cachePublic()).Get("/", friendLinkH.ListPublic)
		r.With(
			d.OptionalAuth,
			d.limit("friendlink", "POST /api/v1/friend-links"),
		).Post("/", friendLinkH.Apply)
		r.With(d.limit("friendlink_code", "POST /api/v1/friend-links/code")).
			Post("/code", friendLinkH.SendCode)
	})
}

// registerLinkCardRoutes 公开批量预览，平台专用查询仅限已登录用户。
//
// POST /link-cards/lookup：批量取 OG 卡片（IP 限流防滥用——该端点可驱动
// 服务端外站抓取）。卡片 miss/过期由服务端后台异步补抓，下次请求生效。
func registerLinkCardRoutes(v1 chi.Router, d *Deps) {
	v1.Route("/link-cards", func(r chi.Router) {
		r.With(d.limit("link_cards", "POST /api/v1/link-cards/lookup")).
			Post("/lookup", d.LinkPreview.Lookup)
		r.With(d.SessionAuth, d.limit("link_cards", "GET /api/v1/link-cards/bilibili")).
			Get("/bilibili", d.LinkPreview.Bilibili)
		r.With(d.SessionAuth, d.limit("link_cards", "GET /api/v1/link-cards/bilibili/related")).
			Get("/bilibili/related", d.LinkPreview.BilibiliRelated)
	})
}

// registerNotificationRoutes 注册通知路由（全部登录鉴权）。
func registerNotificationRoutes(v1 chi.Router, d *Deps) {
	notifH := d.Notification

	v1.Route("/notifications", func(r chi.Router) {
		r.With(d.SessionAuth).Group(func(r chi.Router) {
			r.Get("/", notifH.List)
			r.Get("/unread-count", notifH.UnreadCount)
			r.Get("/stream", d.NotificationStream.Stream)
			r.Post("/read-all", notifH.MarkAllRead)
			r.Post("/{id}/read", notifH.MarkRead)
			r.Get("/push/config", notifH.PushConfig)
			r.Post("/push/subscription", notifH.SavePushSubscription)
			r.Delete("/push/subscription", notifH.DeletePushSubscription)
		})
	})
}

// registerChatRoutes 注册集中式聊天路由（全部登录鉴权）。
func registerChatRoutes(v1 chi.Router, d *Deps) {
	h := d.Chat
	v1.Route("/chat", func(r chi.Router) {
		h.RegisterFederationControls(r, d.SessionAuth)
		r.With(d.SessionAuth).Get("/appearance", h.GetAppearance)
		r.With(d.SessionAuth).Get("/appearances", h.ListAppearances)
		r.With(d.SessionAuth).Get("/badges", h.GetMyBadges)
		r.With(d.SessionAuth, d.limit("chat-appearance", "PUT /api/v1/chat/appearance")).Put("/appearance", h.UpdateAppearance)
		r.With(d.SessionAuth).Get("/contacts", h.ListContacts)
		r.With(d.SessionAuth).Get("/users/{username}", h.FindUserByUsername)
		r.With(d.SessionAuth).Get("/unread-count", h.UnreadCount)
		r.With(d.SessionAuth).Get("/events", d.ChatStream.Stream)
		r.With(d.SessionAuth).Get("/push/config", h.PushConfig)
		r.With(d.SessionAuth).Post("/push/subscription", h.SavePushSubscription)
		r.With(d.SessionAuth).Delete("/push/subscription", h.DeletePushSubscription)

		r.With(d.SessionAuth).Get("/channels", h.ListChannels)
		r.With(d.SessionAuth).Get("/channels/{channelId}", h.GetChannel)
		r.With(d.SessionAuth).Get("/channels/{channelId}/messages", h.PreviewChannelMessages)
		r.With(d.SessionAuth).Post("/channels/{channelId}/join", h.JoinChannel)

		r.With(d.SessionAuth).Get("/conversations", h.ListConversations)
		r.With(d.SessionAuth).Post("/conversations", h.CreateConversation)
		r.With(d.SessionAuth).Get("/conversations/{conversationId}", h.GetConversation)
		r.With(d.SessionAuth).Patch("/conversations/{conversationId}", h.RenameConversation)
		r.With(d.SessionAuth).Get("/conversations/{conversationId}/members", h.ListMembers)
		r.With(d.SessionAuth).Get("/conversations/{conversationId}/commands", h.ListBotCommands)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/members", h.InviteMember)
		r.With(d.SessionAuth).Delete("/conversations/{conversationId}/members/me", h.LeaveConversation)
		r.With(d.SessionAuth).Delete("/conversations/{conversationId}/members/{userId}", h.RemoveMember)
		r.With(d.SessionAuth).Patch("/conversations/{conversationId}/members/{userId}/speaking", h.SetBotSpeaking)
		r.With(d.SessionAuth).Patch("/conversations/{conversationId}/members/{userId}/silence", h.SetMemberSilenced)
		r.With(d.SessionAuth).Patch("/conversations/{conversationId}/members/{userId}/role", h.SetMemberRole)
		r.With(d.SessionAuth).Get("/conversations/{conversationId}/management", h.GetManagement)
		r.With(d.SessionAuth).Patch("/conversations/{conversationId}/rules", h.SetRoomRules)
		r.With(d.SessionAuth).Put("/conversations/{conversationId}/owner", h.TransferOwner)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/join-requests/{userId}", h.DecideJoinRequest)
		r.With(d.SessionAuth).Delete("/conversations/{conversationId}/bans/{userId}", h.UnbanMember)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/messages/{messageId}/report", h.ReportMessage)
		r.With(d.SessionAuth).Delete("/conversations/{conversationId}/messages/{messageId}/report", h.ResolveReports)
		r.With(d.SessionAuth).Get("/conversations/{conversationId}/messages", h.ListMessages)
		r.With(d.SessionAuth).Get("/conversations/{conversationId}/messages/{messageId}/reactions", h.ListMessageReactions)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/messages/{messageId}/reactions", h.AddMessageReaction)
		r.With(d.SessionAuth).Delete("/conversations/{conversationId}/messages/{messageId}/reactions/{emojiId}", h.RemoveMessageReaction)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/messages", h.SendMessage)
		r.With(d.SessionAuth).Patch("/conversations/{conversationId}/messages/{messageId}", h.EditMessage)
		r.With(d.SessionAuth).Get("/conversations/{conversationId}/messages/{messageId}/readers", h.MessageReaders)
		r.With(d.SessionAuth).Get("/conversations/{conversationId}/messages/{messageId}/files/{fileId}", h.DownloadFile)
		r.With(d.SessionAuth).Put("/conversations/{conversationId}/messages/{messageId}/videos/{quality}", h.AttachVideoQuality)
		r.With(d.SessionAuth).Delete("/conversations/{conversationId}/messages/{messageId}/videos/{quality}", h.DropVideoQuality)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/read", h.MarkRead)
		r.With(d.SessionAuth).Get("/conversations/{conversationId}/read-positions", h.ListReadPositions)
		r.With(d.SessionAuth, d.limit("chat_typing", "POST /api/v1/chat/conversations/{conversationId}/typing")).Post("/conversations/{conversationId}/typing", h.SetTyping)
		r.With(d.SessionAuth).Patch("/conversations/{conversationId}/mute", h.SetMuted)
		r.With(d.SessionAuth).Get("/settings", h.GetSettings)
		r.With(d.SessionAuth).Patch("/settings", h.UpdateSettings)
		// 发送者撤回自己的，chat:manage 能删任何人的，由应用层判定。
		r.With(d.SessionAuth).Delete("/conversations/{conversationId}/messages/{messageId}", h.DeleteMessage)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/messages/{messageId}/forward", h.ForwardMessage)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/messages/{messageId}/collect", h.CollectMessage)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/messages/{messageId}/stop", h.StopBotReply)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/messages/{messageId}/answer-next", h.AnswerNext)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/messages/{messageId}/picks/{index}/collect", h.CollectBotPick)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/messages/{messageId}/approvals/{approvalId}", h.DecideBotApproval)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/polls", h.CreatePoll)
		r.With(d.SessionAuth).Put("/conversations/{conversationId}/messages/{messageId}/vote", h.VotePoll)
		r.With(d.SessionAuth).Post("/conversations/{conversationId}/messages/{messageId}/close-poll", h.ClosePoll)
		r.With(d.SessionAuth).Get("/conversations/{conversationId}/pins", h.ListPins)
		r.With(d.SessionAuth).Delete("/conversations/{conversationId}/pins", h.UnpinMessage)
		r.With(d.SessionAuth).Put("/conversations/{conversationId}/pins/{messageId}", h.PinMessage)
		r.With(d.SessionAuth).Delete("/conversations/{conversationId}/pins/{messageId}", h.UnpinMessage)
		r.With(d.SessionAuth).Patch("/conversations/{conversationId}/pin", h.SetPinned)
	})
}

// registerCustomEmojiRoutes 注册自定义表情路由（全部登录鉴权）。
// DELETE 的「owner 本人或 customemoji:manage」双重判定在 application 层完成
// （与 tweet:delete-any 同构，路由仅卡登录）。
func registerCustomEmojiRoutes(v1 chi.Router, d *Deps) {
	h := d.CustomEmoji
	v1.Route("/custom-emojis", func(r chi.Router) {
		r.With(d.SessionAuth).Post("/", h.Create)
		r.With(d.SessionAuth).Get("/mine", h.ListMine)
		r.With(d.SessionAuth).Delete("/{id}", h.Delete)
		r.With(d.SessionAuth).Post("/{id}/favorite", h.Favorite)
		r.With(d.SessionAuth).Delete("/{id}/favorite", h.Unfavorite)
	})
}

func (d *Deps) cachePublic() func(http.Handler) http.Handler {
	if d.PublicCache == nil {
		return func(next http.Handler) http.Handler { return next }
	}
	return d.PublicCache.Middleware
}

func (d *Deps) invalidatePublicCache() func(http.Handler) http.Handler {
	if d.PublicCache == nil {
		return func(next http.Handler) http.Handler { return next }
	}
	return d.PublicCache.InvalidateOnMutation(nil)
}

// isPublicCacheInvalidatingRequest 过滤高频访客遥测、鉴权与私聊写请求，仅在可能影响公开读视图的写操作成功后失效缓存。
func isPublicCacheInvalidatingRequest(r *http.Request) bool {
	p := r.URL.Path
	switch {
	case strings.HasPrefix(p, "/api/v1/posts/") && strings.HasSuffix(p, "/view"):
		return false
	case strings.HasPrefix(p, "/api/v1/tweets/") && strings.HasSuffix(p, "/views"):
		return false
	case strings.HasPrefix(p, "/api/v1/auth/"),
		strings.HasPrefix(p, "/api/v1/chat/"),
		strings.HasPrefix(p, "/api/v1/notifications/"),
		strings.HasPrefix(p, "/api/v1/presence/"),
		strings.HasPrefix(p, "/api/v1/code-runner/"),
		strings.HasPrefix(p, "/api/v1/link-cards/"),
		strings.HasPrefix(p, "/api/v1/omp-usage/"),
		strings.HasPrefix(p, "/api/v1/custom-emojis/"),
		strings.HasPrefix(p, "/api/v1/mofubot/"),
		p == "/api/v1/draw-presets",
		p == "/api/v1/site-impressions":
		return false
	default:
		return true
	}
}
