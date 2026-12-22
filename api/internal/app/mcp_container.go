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

// MCPContainer MCP 服务器容器（统一 PAT 主入口 + 匿名公开通道 + 兼容旧单域端点）。
//
// UnifiedHandler 挂 /api/v1/mcp（统一 PAT 主入口，按 PAT scope 与可选 ?domains= 动态裁剪全部业务域工具与公开资源），
// PublicHandler 挂 /api/v1/mcp/reader（匿名只读已发布文章，不套 PAT 鉴权），
// ScraperHandler / CommentsHandler / NotesHandler / RoadmapHandler / ResumesHandler 保留为兼容旧配置的按域子入口。
type MCPContainer struct {
	UnifiedHandler  http.Handler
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

	postTools := appmcp.NewPostTools(postSvc)
	searchTools := appmcp.NewSearchTools(postSvc)
	promptTools := appmcp.NewPromptTools(postSvc)
	tagTools := appmcp.NewTagTools(tagSvc)
	seriesTools := appmcp.NewSeriesTools(seriesSvc)
	imageTools := appmcp.NewImageTools(uploadSvc)
	scraperTools := appmcp.NewScraperTools(postSvc, robots, subSvc)
	publicTools := appmcp.NewPublicTools(postSvc, seriesSvc)
	commentTools := appmcp.NewCommentTools(commentSvc, commentSvc, postSvc)
	noteTools := appmcp.NewNoteTools(noteSvc, tagSvc)
	roadmapTools := appmcp.NewRoadmapTools(roadmapSvc, relationSvc, projectSvc, operators)
	resumeTools := appmcp.NewResumeTools(resumeSvc, operators, permChecker)

	// 统一鉴权 server（/api/v1/mcp）：合并全部 PAT 业务域 + 公开资源，按 PAT scope 动态过滤
	unifiedServer := appmcp.NewUnifiedServer(appmcp.UnifiedDependencies{
		Posts:    postTools,
		Search:   searchTools,
		Prompts:  promptTools,
		Tags:     tagTools,
		Series:   seriesTools,
		Images:   imageTools,
		Scraper:  scraperTools,
		Public:   publicTools,
		Comments: commentTools,
		Notes:    noteTools,
		Roadmap:  roadmapTools,
		Resumes:  resumeTools,
	})
	// 公开只读 server（/api/v1/mcp/reader，匿名，仅已发布文章与写作风格 prompt）
	publicServer := appmcp.NewPublicServer(publicTools, promptTools)
	// 兼容旧单域 server
	postServer := appmcp.NewPostServer(postTools, searchTools, promptTools, tagTools, seriesTools, imageTools)
	scraperServer := appmcp.NewScraperServer(scraperTools)
	commentsServer := appmcp.NewCommentsServer(commentTools)
	notesServer := appmcp.NewNotesServer(noteTools)
	roadmapServer := appmcp.NewRoadmapServer(roadmapTools)
	resumesServer := appmcp.NewResumesServer(resumeTools)

	auth := mcpauth.RequireBearerToken(verifier.Verify, nil)
	return &MCPContainer{
		UnifiedHandler: auth(appmcp.UnifiedStreamableHandler(unifiedServer)),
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
