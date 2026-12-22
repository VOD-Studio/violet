package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/auth"
	"github.com/modelcontextprotocol/go-sdk/mcp"

	"violet-api/internal/brand"
	domainapitoken "violet-api/internal/domain/api_token"
)

// 统一 MCP 端点可按 ?domains=... 裁剪的模块标识。
const (
	DomainPosts    = "posts"
	DomainScraper  = "scraper"
	DomainComments = "comments"
	DomainNotes    = "notes"
	DomainRoadmap  = "roadmap"
	DomainResumes  = "resumes"
	DomainReader   = "reader"
)

var validDomains = map[string]struct{}{
	DomainPosts:    {},
	DomainScraper:  {},
	DomainComments: {},
	DomainNotes:    {},
	DomainRoadmap:  {},
	DomainResumes:  {},
	DomainReader:   {},
}

const validDomainsList = "posts, scraper, comments, notes, roadmap, resumes, reader"

// UnifiedServerMeta 统一鉴权 MCP server 元信息（/api/v1/mcp）。
var UnifiedServerMeta = &mcp.Implementation{
	Name:    brand.MCPUnifiedServerName,
	Title:   "Violet",
	Version: "1.0.0",
}

// UnifiedDependencies 装配统一 MCP server 所需的全部域工具集。
type UnifiedDependencies struct {
	Posts    *PostTools
	Search   *SearchTools
	Prompts  *PromptTools
	Tags     *TagTools
	Series   *SeriesTools
	Images   *ImageTools
	Scraper  *ScraperTools
	Public   *PublicTools
	Comments *CommentTools
	Notes    *NoteTools
	Roadmap  *RoadmapTools
	Resumes  *ResumeTools
}

type primitivePolicy struct {
	domain      string
	anyOfScopes []string // 空表示只需通过外层 PAT 鉴权（公开资源与写作风格）
}

// unifiedToolPolicies 是统一端点全部工具的唯一域与权限索引。
// 每次 tools/list 过滤与 scraper 工具级限流均以此表为权威来源，单测校验与已注册工具一一对应。
var unifiedToolPolicies = map[string]primitivePolicy{
	// 文章与系列书
	"create_post":        {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsWrite}},
	"update_post":        {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsWrite}},
	"publish_post":       {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsPublish}},
	"get_post":           {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsRead}},
	"list_drafts":        {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsRead}},
	"create_tag":         {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsWrite}},
	"list_tags":          {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsRead}},
	"upload_image":       {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsWrite}},
	"search_posts":       {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsRead}},
	"search_formulas":    {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsRead}},
	"search_code_blocks": {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsRead}},
	"list_series":        {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsRead}},
	"get_series":         {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsRead}},
	"create_series":      {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsWrite}},
	"attach_chapters":    {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsWrite}},
	// 外站抓取与订阅
	"scrape_url":          {domain: DomainScraper, anyOfScopes: []string{domainapitoken.ScopePostsScrape}},
	"create_subscription": {domain: DomainScraper, anyOfScopes: []string{domainapitoken.ScopeSubscriptionsWrite}},
	"list_subscriptions":  {domain: DomainScraper, anyOfScopes: []string{domainapitoken.ScopeSubscriptionsRead}},
	"get_subscription":    {domain: DomainScraper, anyOfScopes: []string{domainapitoken.ScopeSubscriptionsRead}},
	"update_subscription": {domain: DomainScraper, anyOfScopes: []string{domainapitoken.ScopeSubscriptionsWrite}},
	"pause_subscription":  {domain: DomainScraper, anyOfScopes: []string{domainapitoken.ScopeSubscriptionsWrite}},
	"resume_subscription": {domain: DomainScraper, anyOfScopes: []string{domainapitoken.ScopeSubscriptionsWrite}},
	"delete_subscription": {domain: DomainScraper, anyOfScopes: []string{domainapitoken.ScopeSubscriptionsWrite}},
	// 评论与批注
	"search_comments":        {domain: DomainComments, anyOfScopes: []string{domainapitoken.ScopeCommentsRead}},
	"list_recent_comments":   {domain: DomainComments, anyOfScopes: []string{domainapitoken.ScopeCommentsRead}},
	"comment_stats":          {domain: DomainComments, anyOfScopes: []string{domainapitoken.ScopeCommentsRead}},
	"list_annotation_blocks": {domain: DomainComments, anyOfScopes: []string{domainapitoken.ScopeCommentsRead, domainapitoken.ScopeCommentsWrite}},
	"create_comment":         {domain: DomainComments, anyOfScopes: []string{domainapitoken.ScopeCommentsWrite}},
	"create_annotation":      {domain: DomainComments, anyOfScopes: []string{domainapitoken.ScopeCommentsWrite}},
	"create_block_comment":   {domain: DomainComments, anyOfScopes: []string{domainapitoken.ScopeCommentsWrite}},
	// 知识笔记
	"create_note": {domain: DomainNotes, anyOfScopes: []string{domainapitoken.ScopeNotesWrite}},
	"update_note": {domain: DomainNotes, anyOfScopes: []string{domainapitoken.ScopeNotesWrite}},
	"delete_note": {domain: DomainNotes, anyOfScopes: []string{domainapitoken.ScopeNotesWrite}},
	"list_notes":  {domain: DomainNotes, anyOfScopes: []string{domainapitoken.ScopeNotesRead}},
	"get_note":    {domain: DomainNotes, anyOfScopes: []string{domainapitoken.ScopeNotesRead}},
	// 项目路线图
	"list_projects":   {domain: DomainRoadmap, anyOfScopes: []string{domainapitoken.ScopeRoadmapRead}},
	"get_roadmap":     {domain: DomainRoadmap, anyOfScopes: []string{domainapitoken.ScopeRoadmapRead}},
	"create_item":     {domain: DomainRoadmap, anyOfScopes: []string{domainapitoken.ScopeRoadmapWrite}},
	"create_items":    {domain: DomainRoadmap, anyOfScopes: []string{domainapitoken.ScopeRoadmapWrite}},
	"update_item":     {domain: DomainRoadmap, anyOfScopes: []string{domainapitoken.ScopeRoadmapWrite}},
	"move_item":       {domain: DomainRoadmap, anyOfScopes: []string{domainapitoken.ScopeRoadmapWrite}},
	"delete_item":     {domain: DomainRoadmap, anyOfScopes: []string{domainapitoken.ScopeRoadmapWrite}},
	"restore_item":    {domain: DomainRoadmap, anyOfScopes: []string{domainapitoken.ScopeRoadmapWrite}},
	"create_relation": {domain: DomainRoadmap, anyOfScopes: []string{domainapitoken.ScopeRoadmapWrite}},
	"delete_relation": {domain: DomainRoadmap, anyOfScopes: []string{domainapitoken.ScopeRoadmapWrite}},
	// 个人简历工作稿
	"list_resumes":          {domain: DomainResumes, anyOfScopes: []string{domainapitoken.ScopeResumesRead}},
	"get_resume":            {domain: DomainResumes, anyOfScopes: []string{domainapitoken.ScopeResumesRead}},
	"list_resume_revisions": {domain: DomainResumes, anyOfScopes: []string{domainapitoken.ScopeResumesRead}},
	"create_resume":         {domain: DomainResumes, anyOfScopes: []string{domainapitoken.ScopeResumesWrite}},
	"update_resume_draft":   {domain: DomainResumes, anyOfScopes: []string{domainapitoken.ScopeResumesWrite}},
}

var unifiedPromptPolicies = map[string]primitivePolicy{
	"writing_style":        {domain: DomainReader},
	"polish_draft":         {domain: DomainPosts, anyOfScopes: []string{domainapitoken.ScopePostsRead}},
	"tailor_resume_for_jd": {domain: DomainResumes, anyOfScopes: []string{domainapitoken.ScopeResumesRead}},
}

// IsScraperTool 判断工具名是否属于高风险抓取/订阅域，供 HTTP 路由层施加独立限流。
func IsScraperTool(name string) bool {
	p, ok := unifiedToolPolicies[name]
	return ok && p.domain == DomainScraper
}

// NewUnifiedServer 构造统一鉴权 MCP 服务器（/api/v1/mcp）。
// 注册全部业务域工具、Prompt 与公开只读 Resource，并通过 receiving middleware 按请求 PAT scope
// 及可选 ?domains= 查询参数动态过滤可见能力与 initialize 指令。
func NewUnifiedServer(deps UnifiedDependencies) *mcp.Server {
	s := mcp.NewServer(UnifiedServerMeta, nil)
	registerPostPrimitives(s, deps.Posts, deps.Search, deps.Prompts, deps.Tags, deps.Series, deps.Images)
	registerScraperTools(s, deps.Scraper)
	registerPublicPrimitives(s, deps.Public, deps.Prompts)
	registerCommentsTools(s, deps.Comments)
	registerNotesTools(s, deps.Notes)
	registerRoadmapTools(s, deps.Roadmap)
	if deps.Resumes != nil {
		RegisterResumesTools(s, deps.Resumes)
	}
	s.AddReceivingMiddleware(unifiedScopeFilterMiddleware)
	return s
}

type domainsContextKey struct{}

// UnifiedStreamableHandler 为统一端点解析可选 ?domains=a,b 查询参数并注入上下文。
// 未传 domains 时开放 PAT 全部已授权模块；传入未知模块名直接回 400 避免拼写静默失效。
func UnifiedStreamableHandler(s *mcp.Server) http.Handler {
	base := StreamableHandler(s)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Has("domains") {
			domains, err := parseDomainsParam(strings.TrimSpace(q.Get("domains")))
			if err != nil {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusBadRequest)
				_ = json.NewEncoder(w).Encode(map[string]string{
					"error":   "invalid_domains",
					"message": err.Error(),
				})
				return
			}
			r = r.WithContext(context.WithValue(r.Context(), domainsContextKey{}, domains))
		}
		base.ServeHTTP(w, r)
	})
}

func parseDomainsParam(raw string) (map[string]struct{}, error) {
	parts := strings.Split(raw, ",")
	domains := make(map[string]struct{}, len(parts))
	for _, part := range parts {
		d := strings.ToLower(strings.TrimSpace(part))
		if d == "" {
			continue
		}
		if _, ok := validDomains[d]; !ok {
			return nil, fmt.Errorf("未知的 MCP 模块 %q，可选值：%s", d, validDomainsList)
		}
		domains[d] = struct{}{}
	}
	if len(domains) == 0 {
		return nil, fmt.Errorf("domains 参数不能为空，可选值：%s", validDomainsList)
	}
	return domains, nil
}

func domainsFromContext(ctx context.Context) map[string]struct{} {
	domains, _ := ctx.Value(domainsContextKey{}).(map[string]struct{})
	return domains
}

func unifiedScopeFilterMiddleware(next mcp.MethodHandler) mcp.MethodHandler {
	return func(ctx context.Context, method string, req mcp.Request) (mcp.Result, error) {
		ti := tokenInfoFromAnyRequest(ctx, req)
		domains := domainsFromContext(ctx)

		switch method {
		case "tools/call":
			if params, ok := req.GetParams().(*mcp.CallToolParamsRaw); ok && domains != nil {
				if p, exists := unifiedToolPolicies[params.Name]; exists && !domainAllowed(domains, p.domain) {
					return errResult(fmt.Errorf("当前连接未启用 %s 模块（请检查 domains 参数）", p.domain)), nil
				}
			}
		case "prompts/get":
			if params, ok := req.GetParams().(*mcp.GetPromptParams); ok && domains != nil {
				if p, exists := unifiedPromptPolicies[params.Name]; exists && !domainAllowed(domains, p.domain) {
					return nil, fmt.Errorf("当前连接未启用 %s 模块（请检查 domains 参数）", p.domain)
				}
			}
		case "resources/read":
			if domains != nil && !domainAllowed(domains, DomainReader) {
				return nil, fmt.Errorf("当前连接未启用 %s 模块（请检查 domains 参数）", DomainReader)
			}
		}

		res, err := next(ctx, method, req)
		if err != nil || res == nil {
			return res, err
		}

		switch method {
		case "initialize":
			if initRes, ok := res.(*mcp.InitializeResult); ok {
				initRes.Instructions = buildUnifiedInstructions(ti, domains)
			}
		case "tools/list":
			if listRes, ok := res.(*mcp.ListToolsResult); ok {
				filtered := make([]*mcp.Tool, 0, len(listRes.Tools))
				for _, tool := range listRes.Tools {
					if policy, exists := unifiedToolPolicies[tool.Name]; exists && policyAllowed(policy, ti, domains) {
						filtered = append(filtered, tool)
					}
				}
				listRes.Tools = filtered
			}
		case "prompts/list":
			if listRes, ok := res.(*mcp.ListPromptsResult); ok {
				filtered := make([]*mcp.Prompt, 0, len(listRes.Prompts))
				for _, prompt := range listRes.Prompts {
					if policy, exists := unifiedPromptPolicies[prompt.Name]; exists && policyAllowed(policy, ti, domains) {
						filtered = append(filtered, prompt)
					}
				}
				listRes.Prompts = filtered
			}
		case "resources/list":
			if listRes, ok := res.(*mcp.ListResourcesResult); ok && domains != nil && !domainAllowed(domains, DomainReader) {
				listRes.Resources = []*mcp.Resource{}
			}
		case "resources/templates/list":
			if listRes, ok := res.(*mcp.ListResourceTemplatesResult); ok && domains != nil && !domainAllowed(domains, DomainReader) {
				listRes.ResourceTemplates = []*mcp.ResourceTemplate{}
			}
		}

		return res, nil
	}
}

func tokenInfoFromAnyRequest(ctx context.Context, req mcp.Request) *auth.TokenInfo {
	if req != nil {
		if extra := req.GetExtra(); extra != nil && extra.TokenInfo != nil {
			return extra.TokenInfo
		}
	}
	return auth.TokenInfoFromContext(ctx)
}

func domainAllowed(domains map[string]struct{}, domain string) bool {
	if domains == nil {
		return true
	}
	_, ok := domains[domain]
	return ok
}

func policyAllowed(policy primitivePolicy, ti *auth.TokenInfo, domains map[string]struct{}) bool {
	if !domainAllowed(domains, policy.domain) {
		return false
	}
	if len(policy.anyOfScopes) == 0 {
		return true
	}
	if ti == nil {
		return false
	}
	for _, want := range policy.anyOfScopes {
		for _, have := range ti.Scopes {
			if have == want {
				return true
			}
		}
	}
	return false
}

func hasAnyDomainScope(ti *auth.TokenInfo, scopes ...string) bool {
	if ti == nil {
		return false
	}
	for _, want := range scopes {
		for _, have := range ti.Scopes {
			if have == want {
				return true
			}
		}
	}
	return false
}

// buildUnifiedInstructions 仅拼接当前 PAT 权限与 domains 参数启用的模块说明，
// 避免低权限令牌把无关模块的上下文塞进模型窗口。
func buildUnifiedInstructions(ti *auth.TokenInfo, domains map[string]struct{}) string {
	sections := []string{
		"本 server 是 Violet 博客平台的统一 MCP 入口，已按当前访问令牌的权限范围自动裁剪可见工具与指令。",
	}
	if domainAllowed(domains, DomainReader) {
		sections = append(sections, "【公开阅读】Resources（blog://posts、blog://series）与 writing_style Prompt 仅返回已发布公开内容；读写草稿请使用对应工具。")
	}
	if domainAllowed(domains, DomainComments) && hasAnyDomainScope(ti, domainapitoken.ScopeCommentsRead, domainapitoken.ScopeCommentsWrite) {
		sections = append(sections, "【评论与批注】"+strings.ReplaceAll(commentsInstructions, "violet-posts", "文章模块工具"))
	}
	if domainAllowed(domains, DomainNotes) && hasAnyDomainScope(ti, domainapitoken.ScopeNotesRead, domainapitoken.ScopeNotesWrite, domainapitoken.ScopeNotesPublish) {
		sections = append(sections, "【知识笔记】"+strings.ReplaceAll(notesInstructions, "violet-posts 的 create_post", "文章模块的 create_post"))
	}
	if domainAllowed(domains, DomainRoadmap) && hasAnyDomainScope(ti, domainapitoken.ScopeRoadmapRead, domainapitoken.ScopeRoadmapWrite) {
		sections = append(sections, "【项目路线图】"+roadmapInstructions)
	}
	if domainAllowed(domains, DomainResumes) && hasAnyDomainScope(ti, domainapitoken.ScopeResumesRead, domainapitoken.ScopeResumesWrite) {
		sections = append(sections, "【个人简历】"+resumesInstructions)
	}
	return strings.Join(sections, "\n\n")
}
