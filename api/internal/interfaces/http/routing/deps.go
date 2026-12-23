// Package routing 负责注册全部业务 HTTP 路由（chi）。
//
// 路由按 chi 官方模式组织（见 chi/_examples/rest）：
//   - 公开路由在 RegisterRoutes 内按资源域 r.Route 注册；
//   - 管理后台用独立 sub-router（NewAdminRouter），经 v1.Mount("/admin", ...) 挂载；
//   - MCP 端点在顶层独立挂载，绕过 v1 组的 CSRF/SessionAuth。
//
// 本包只依赖 interfaces/http/handler/*、middleware、config、openapi，
// 不依赖 internal/app（装配层），以打破循环依赖：
// 调用方（main.go）负责从各 container 拆出 handler 指针填入 Deps。
package routing

import (
	"net/http"

	"github.com/redis/go-redis/v9"

	"violet-api/config"
	apitokenhttp "violet-api/internal/interfaces/http/handler/api_token"
	audithttp "violet-api/internal/interfaces/http/handler/audit"
	authhttp "violet-api/internal/interfaces/http/handler/auth"
	chathttp "violet-api/internal/interfaces/http/handler/chat"
	codehttp "violet-api/internal/interfaces/http/handler/coderunner"
	commenthttp "violet-api/internal/interfaces/http/handler/comment"
	crhttp "violet-api/internal/interfaces/http/handler/commentreaction"
	contenthttp "violet-api/internal/interfaces/http/handler/content"
	customemojihttp "violet-api/internal/interfaces/http/handler/customemoji"
	drawpresethttp "violet-api/internal/interfaces/http/handler/drawpreset"
	friendlinkhttp "violet-api/internal/interfaces/http/handler/friendlink"
	galleryhttp "violet-api/internal/interfaces/http/handler/gallery"
	githubhttp "violet-api/internal/interfaces/http/handler/github"
	imagehttp "violet-api/internal/interfaces/http/handler/image"
	invitehttp "violet-api/internal/interfaces/http/handler/invite"
	journalhttp "violet-api/internal/interfaces/http/handler/journal"
	linkpreviewhttp "violet-api/internal/interfaces/http/handler/linkpreview"
	mediahttp "violet-api/internal/interfaces/http/handler/media"
	moderationhttp "violet-api/internal/interfaces/http/handler/moderation"
	mofubothttp "violet-api/internal/interfaces/http/handler/mofubot"
	musichttp "violet-api/internal/interfaces/http/handler/music"
	notehttp "violet-api/internal/interfaces/http/handler/note"
	notificationhttp "violet-api/internal/interfaces/http/handler/notification"
	ompusagehttp "violet-api/internal/interfaces/http/handler/omp_usage"
	personahttp "violet-api/internal/interfaces/http/handler/persona"
	posthttp "violet-api/internal/interfaces/http/handler/post"
	presencehttp "violet-api/internal/interfaces/http/handler/presence"
	publicationhttp "violet-api/internal/interfaces/http/handler/publication"
	profilehttp "violet-api/internal/interfaces/http/handler/publicprofile"
	releaseshttp "violet-api/internal/interfaces/http/handler/releases"
	resumehttp "violet-api/internal/interfaces/http/handler/resume"
	roadmaphttp "violet-api/internal/interfaces/http/handler/roadmap"
	rolehttp "violet-api/internal/interfaces/http/handler/role"
	serieshttp "violet-api/internal/interfaces/http/handler/series"
	settingshttp "violet-api/internal/interfaces/http/handler/settings"
	siteidentityhttp "violet-api/internal/interfaces/http/handler/siteidentity"
	siteimpressionhttp "violet-api/internal/interfaces/http/handler/siteimpression"
	statshttp "violet-api/internal/interfaces/http/handler/stats"
	subscriptionhttp "violet-api/internal/interfaces/http/handler/subscription"
	systemhttp "violet-api/internal/interfaces/http/handler/system"
	taghttp "violet-api/internal/interfaces/http/handler/tag"
	tweethttp "violet-api/internal/interfaces/http/handler/tweet"
	tweetreactionhttp "violet-api/internal/interfaces/http/handler/tweetcommentreaction"
	useradminhttp "violet-api/internal/interfaces/http/handler/useradmin"

	"violet-api/internal/middleware"
)

// MCPHandlers 聚合 MCP JSON-RPC 端点 handler（顶层挂载，PAT 鉴权在内层完成）。
// Unified 为推荐的统一 PAT 入口（/api/v1/mcp）；未传入时回退到 Post 以兼容旧测试夹具。
type MCPHandlers struct {
	Unified  http.Handler // /api/v1/mcp（统一 PAT 入口，按 scope 与可选 ?domains= 动态裁剪）
	Post     http.Handler // 兼容测试回退与单域文章 server
	Scraper  http.Handler // /api/v1/mcp/scraper（兼容旧子入口：抓取 + 订阅）
	Public   http.Handler // /api/v1/mcp/reader（匿名只读）
	Comments http.Handler // /api/v1/mcp/comments（兼容旧子入口：评论检索与发表）
	Notes    http.Handler // /api/v1/mcp/notes（兼容旧子入口：笔记写入）
	Roadmap  http.Handler // /api/v1/mcp/roadmap（兼容旧子入口：项目路线图读写）
	Resumes  http.Handler // /api/v1/mcp/resumes（兼容旧子入口：个人简历工作稿读写与润色）
}

// Deps 聚合路由注册所需的全部依赖：配置、基础设施中间件依赖与各模块 handler。
//
// 与旧 app.Deps 不同，本结构持有各 *handler 指针（而非 app 包的 *Container），
// 由 main.go 从各 container 拆出 handler 填入，使 routing 不依赖 internal/app。
type Deps struct {
	Cfg               *config.Config
	Redis             *redis.Client
	RateLimits        *middleware.RateLimiter
	PublicCache       *middleware.PublicResponseCache
	PermissionChecker middleware.PermissionChecker

	// 预构造的 session 中间件（在 main.go 一次性构造，省去各注册函数重复传
	// sessionLookup/cfg.Cookie/IdleTTL 三参）。
	SessionAuth           func(http.Handler) http.Handler
	OptionalAuth          func(http.Handler) http.Handler
	SessionAuthReadOnlyMW func(http.Handler) http.Handler

	Role                   *rolehttp.Handler
	Settings               *settingshttp.Handler
	RuntimeSettings        *settingshttp.RuntimeHandler
	SiteIdentity           *siteidentityhttp.Handler
	SiteImpression         *siteimpressionhttp.Handler
	SiteImpressionIdentity func(*http.Request) string
	Stats                  *statshttp.Handler
	GitHub                 *githubhttp.Handler
	Releases               *releaseshttp.Handler
	Auth                   *authhttp.Handler
	Invite                 *invitehttp.Handler
	Content                *contenthttp.Handler
	Roadmap                *roadmaphttp.Handler
	Music                  *musichttp.Handler
	Presence               *presencehttp.Handler
	PresenceIngest         *presencehttp.IngestHandler
	Moderation             *moderationhttp.Handler
	MofuBot                *mofubothttp.Handler
	MofuBotAdmin           *mofubothttp.AdminHandler
	DrawPreset             *drawpresethttp.Handler
	RoadmapRelations       *roadmaphttp.RelationHandler
	Comment                *commenthttp.Handler
	CommentReaction        *crhttp.Handler
	TweetCommentReaction   *tweetreactionhttp.Handler
	Media                  *mediahttp.Handler
	Post                   *posthttp.Handler
	Tag                    *taghttp.Handler
	Audit                  *audithttp.Handler
	UserAdmin              *useradminhttp.Handler
	APIToken               *apitokenhttp.Handler
	OMPUsage               *ompusagehttp.Handler
	OMPUsageAuth           func(http.Handler) http.Handler
	Subscription           *subscriptionhttp.Handler
	CodeRunner             *codehttp.Handler
	System                 *systemhttp.Handler
	Image                  *imagehttp.Handler
	Tweet                  *tweethttp.Handler
	PublicProfile          *profilehttp.Handler
	// TweetBot 外部 bot 的推文写入面（与 ChatBot 一样挂根 router 绕开 CSRF）。
	TweetBot           *tweethttp.BotHandler
	FriendLink         *friendlinkhttp.Handler
	LinkPreview        *linkpreviewhttp.Handler
	Series             *serieshttp.Handler
	Gallery            *galleryhttp.Handler
	Note               *notehttp.Handler
	Journal            *journalhttp.Handler
	Publication        *publicationhttp.Handler
	Persona            *personahttp.Handler
	Resume             *resumehttp.Handler
	Notification       *notificationhttp.Handler
	NotificationStream *notificationhttp.StreamHandler
	Chat               *chathttp.Handler
	ChatStream         *chathttp.StreamHandler
	// Bot API（外部程序以 Bearer bot token 收发消息）与其后台管理。
	BotAuth      func(http.Handler) http.Handler
	ChatBot      *chathttp.BotHandler
	ChatBotAdmin *chathttp.BotAdminHandler
	CustomEmoji  *customemojihttp.Handler
	MCP          MCPHandlers
}
