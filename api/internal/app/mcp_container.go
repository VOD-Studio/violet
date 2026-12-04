package app

import (
	"net/http"

	mcpauth "github.com/modelcontextprotocol/go-sdk/auth"

	appcomment "violet-api/internal/application/comment"
	appmcp "violet-api/internal/application/mcp"
	appmedia "violet-api/internal/application/media"
	appnote "violet-api/internal/application/note"
	apppost "violet-api/internal/application/post"
	appproject "violet-api/internal/application/project"
	appresume "violet-api/internal/application/resume"
	approadmap "violet-api/internal/application/roadmap"
	appseries "violet-api/internal/application/series"
	appsub "violet-api/internal/application/subscription"
	apptag "violet-api/internal/application/tag"
	domainapitoken "violet-api/internal/domain/api_token"
	inframcp "violet-api/internal/infrastructure/mcp"
)

// MCPContainer MCP 服务器容器（ADR-0007 + ADR-0008 + PRD-0008 + #879：七个独立 server）。
//
// PostHandler 挂 /api/v1/mcp（文章 CRUD + 检索，PAT 鉴权，低风险），
// ScraperHandler 挂 /api/v1/mcp/scraper（抓取 + 订阅，PAT 鉴权，高风险，可独立限流），
// PublicHandler 挂 /api/v1/mcp/reader（匿名只读已发布文章，不套 PAT 鉴权），
// CommentsHandler 挂 /api/v1/mcp/comments（评论检索+写入，PAT comments:read/write，评论独立 bounded context）。
// NotesHandler 挂 /api/v1/mcp/notes（笔记写入，PAT notes:read/write/publish，AI 会话沉淀运输层）。
// RoadmapHandler 挂 /api/v1/mcp/roadmap（项目路线图读写，PAT roadmap:read/write，写还需持有人有 project:update）。
// ResumesHandler 挂 /api/v1/mcp/resumes（个人简历工作稿读取与润色写回，PAT resumes:read/write，绝不直发）。
// 六个 PAT handler 用 auth.RequireBearerToken 包裹；PublicHandler 裸 handler（匿名）。
type MCPContainer struct {
	PostHandler     http.Handler
	ScraperHandler  http.Handler
	PublicHandler   http.Handler
	CommentsHandler http.Handler
	NotesHandler    http.Handler
	RoadmapHandler  http.Handler
	ResumesHandler  http.Handler
}

// NewMCPContainer 装配 MCP 服务器。
//
// tokenLookup 来自 PAT 模块（apiTokenContainer.TokenLookup），
// postSvc/tagSvc/subSvc/commentSvc/resumeSvc 来自各域模块；
// roadmapSvc/relationSvc/projectSvc/operators 供路线图 server 使用。
func NewMCPContainer(tokenLookup domainapitoken.TokenLookup, postSvc *apppost.Service, tagSvc *apptag.Service, subSvc *appsub.Service, commentSvc *appcomment.Service, seriesSvc *appseries.Service, noteSvc *appnote.Service, uploadSvc *appmedia.UploadService, roadmapSvc *approadmap.Service, relationSvc *approadmap.RelationService, projectSvc *appproject.Service, operators appmcp.OperatorResolver, resumeSvc *appresume.Service, permChecker appmcp.ResumePermissionChecker) *MCPContainer {
	verifier := inframcp.NewPATVerifier(tokenLookup)
	robots := inframcp.NewRobotsChecker()

	// 文章 server（5 个 post CRUD tool + 3 个检索 tool + 2 个标签 tool + 1 个编排 prompt）
	postTools := appmcp.NewPostTools(postSvc)
	searchTools := appmcp.NewSearchTools(postSvc)
	promptTools := appmcp.NewPromptTools(postSvc)
	tagTools := appmcp.NewTagTools(tagSvc)
	seriesTools := appmcp.NewSeriesTools(seriesSvc)
	postServer := appmcp.NewPostServer(postTools, searchTools, promptTools, tagTools, seriesTools, appmcp.NewImageTools(uploadSvc))
	// 抓取 server（scrape_url + 7 个 subscription tool）
	scraperTools := appmcp.NewScraperTools(postSvc, robots, subSvc)
	scraperServer := appmcp.NewScraperServer(scraperTools)
	// 公开只读 server（2 个 Resource + 1 个匿名 prompt，仅已发布文章）
	publicTools := appmcp.NewPublicTools(postSvc, seriesSvc)
	publicServer := appmcp.NewPublicServer(publicTools, promptTools)
	// 评论 server（3 读 + 3 写 tool；写操作用 postSvc 按 slug 解析已发布文章）
	commentTools := appmcp.NewCommentTools(commentSvc, commentSvc, postSvc)
	commentsServer := appmcp.NewCommentsServer(commentTools)
	// 笔记 server（5 个 tool，AI 会话沉淀运输层，标签放行自动创建）
	noteTools := appmcp.NewNoteTools(noteSvc, tagSvc)
	notesServer := appmcp.NewNotesServer(noteTools)
	// 路线图 server（10 个 tool；写入以 PAT 持有人身份走路线图服务，由其校验 project:update）
	roadmapServer := appmcp.NewRoadmapServer(appmcp.NewRoadmapTools(roadmapSvc, relationSvc, projectSvc, operators))
	// 简历 server（4 个草稿读写 tool + 1 个 JD 润色 prompt；仅操作 PAT 持有人工作稿，实时校验 resume:self 且绝不直发）
	resumesServer := appmcp.NewResumesServer(appmcp.NewResumeTools(resumeSvc, operators, permChecker))

	auth := mcpauth.RequireBearerToken(verifier.Verify, nil)
	return &MCPContainer{
		PostHandler:    auth(appmcp.StreamableHandler(postServer)),
		ScraperHandler: auth(appmcp.StreamableHandler(scraperServer)),
		// PublicHandler 不套 auth：匿名端点就是匿名，不伪装（PRD-0007 鉴权装配）。
		PublicHandler:   appmcp.StreamableHandler(publicServer),
		CommentsHandler: auth(appmcp.StreamableHandler(commentsServer)),
		NotesHandler:    auth(appmcp.StreamableHandler(notesServer)),
		RoadmapHandler:  auth(appmcp.StreamableHandler(roadmapServer)),
		ResumesHandler:  auth(appmcp.StreamableHandler(resumesServer)),
	}
}
