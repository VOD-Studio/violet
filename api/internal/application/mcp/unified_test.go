package mcp

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/auth"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	domainapitoken "violet-api/internal/domain/api_token"
)

func fullUnifiedDeps() UnifiedDependencies {
	return UnifiedDependencies{
		Posts:    NewPostTools(&fakePostService{}),
		Search:   NewSearchTools(nil),
		Prompts:  NewPromptTools(&fakePostService{}),
		Tags:     NewTagTools(nil),
		Series:   NewSeriesTools(nil),
		Images:   NewImageTools(nil),
		Scraper:  NewScraperTools(&fakePostService{}, nil, &fakeSubService{}),
		Public:   NewPublicTools(nil, nil),
		Comments: NewCommentTools(nil, nil, nil),
		Notes:    NewNoteTools(nil, nil),
		Roadmap:  NewRoadmapTools(nil, nil, nil, nil),
		Resumes:  NewResumeTools(nil, nil, nil),
	}
}

func connectUnified(t *testing.T, deps UnifiedDependencies, query string, scopesProvider func() []string) *mcp.ClientSession {
	t.Helper()
	verify := func(_ context.Context, token string, _ *http.Request) (*auth.TokenInfo, error) {
		if token != "good" {
			return nil, auth.ErrInvalidToken
		}
		return &auth.TokenInfo{
			UserID:     "u-1",
			Scopes:     scopesProvider(),
			Expiration: time.Now().Add(time.Hour),
		}, nil
	}
	handler := auth.RequireBearerToken(verify, nil)(UnifiedStreamableHandler(NewUnifiedServer(deps)))
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)

	endpoint := server.URL
	if query != "" {
		endpoint += "?" + query
	}
	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	session, err := client.Connect(context.Background(), &mcp.StreamableClientTransport{
		Endpoint:             endpoint,
		HTTPClient:           &http.Client{Transport: bearerTransport{token: "good"}},
		DisableStandaloneSSE: true,
	}, nil)
	require.NoError(t, err)
	t.Cleanup(func() { _ = session.Close() })
	return session
}

func toolNames(t *testing.T, session *mcp.ClientSession) []string {
	t.Helper()
	res, err := session.ListTools(context.Background(), nil)
	require.NoError(t, err)
	names := make([]string, 0, len(res.Tools))
	for _, tool := range res.Tools {
		names = append(names, tool.Name)
	}
	return names
}

func promptNames(t *testing.T, session *mcp.ClientSession) []string {
	t.Helper()
	res, err := session.ListPrompts(context.Background(), nil)
	require.NoError(t, err)
	names := make([]string, 0, len(res.Prompts))
	for _, p := range res.Prompts {
		names = append(names, p.Name)
	}
	return names
}

func TestUnifiedServer_PolicyTableCoversAllRegisteredPrimitives(t *testing.T) {
	// 构造不带过滤器（或全量 scope）连接，验证注册到统一 server 的每个 tool/prompt
	// 都在策略表里有登记，防止后续新增工具忘记补策略而被隐式隐藏。
	session := connectUnified(t, fullUnifiedDeps(), "", domainapitoken.AllScopes)

	tools := toolNames(t, session)
	policyTools := make([]string, 0, len(unifiedToolPolicies))
	for name := range unifiedToolPolicies {
		policyTools = append(policyTools, name)
	}
	assert.ElementsMatch(t, policyTools, tools, "全量 PAT 应看见策略表中的全部 50 个工具")
	assert.Len(t, tools, 50)

	prompts := promptNames(t, session)
	policyPrompts := make([]string, 0, len(unifiedPromptPolicies))
	for name := range unifiedPromptPolicies {
		policyPrompts = append(policyPrompts, name)
	}
	assert.ElementsMatch(t, policyPrompts, prompts)

	resources, err := session.ListResources(context.Background(), nil)
	require.NoError(t, err)
	assert.Len(t, resources.Resources, 2)

	templates, err := session.ListResourceTemplates(context.Background(), nil)
	require.NoError(t, err)
	assert.Len(t, templates.ResourceTemplates, 2)
}

func TestUnifiedServer_FiltersByPATScopesAndReactsToLiveScopeChanges(t *testing.T) {
	var mu sync.RWMutex
	scopes := []string{domainapitoken.ScopeResumesRead, domainapitoken.ScopeResumesWrite}
	currentScopes := func() []string {
		mu.RLock()
		defer mu.RUnlock()
		return append([]string(nil), scopes...)
	}

	session := connectUnified(t, fullUnifiedDeps(), "", currentScopes)

	// 1. 仅简历 scope：只看到 5 个简历工具 + tailor_resume_for_jd + 公开 writing_style
	assert.ElementsMatch(t, []string{
		"list_resumes", "get_resume", "list_resume_revisions", "create_resume", "update_resume_draft",
	}, toolNames(t, session))
	assert.ElementsMatch(t, []string{"writing_style", "tailor_resume_for_jd"}, promptNames(t, session))

	// initialize 指令只包含启用的模块（简历 + 公开阅读），不塞无关的路线图/笔记/评论规则
	inst := session.InitializeResult().Instructions
	assert.Contains(t, inst, "个人简历")
	assert.Contains(t, inst, "公开阅读")
	assert.NotContains(t, inst, "项目路线图")
	assert.NotContains(t, inst, "知识笔记")
	assert.NotContains(t, inst, "评论与批注")

	// 2. 后台在线编辑同一 PAT 权限：无需重连，下一次 tools/list 立即切换为评论写入集
	// （含 comments:read/write 均可用的 list_annotation_blocks）
	mu.Lock()
	scopes = []string{domainapitoken.ScopeCommentsWrite}
	mu.Unlock()

	assert.ElementsMatch(t, []string{
		"list_annotation_blocks", "create_comment", "create_annotation", "create_block_comment",
	}, toolNames(t, session))
	assert.ElementsMatch(t, []string{"writing_style"}, promptNames(t, session))
}

func TestUnifiedServer_DomainsQueryFilter(t *testing.T) {
	deps := fullUnifiedDeps()

	t.Run("合法 domains 进一步裁剪全量 PAT 的可见工具、Prompt 与 Resource 并拦截跨模块调用", func(t *testing.T) {
		session := connectUnified(t, deps, "domains=notes", domainapitoken.AllScopes)

		assert.ElementsMatch(t, []string{
			"create_note", "update_note", "delete_note", "list_notes", "get_note",
		}, toolNames(t, session))
		assert.Empty(t, promptNames(t, session))

		resources, err := session.ListResources(context.Background(), nil)
		require.NoError(t, err)
		assert.Empty(t, resources.Resources)

		templates, err := session.ListResourceTemplates(context.Background(), nil)
		require.NoError(t, err)
		assert.Empty(t, templates.ResourceTemplates)

		inst := session.InitializeResult().Instructions
		assert.Contains(t, inst, "知识笔记")
		assert.NotContains(t, inst, "violet-posts")
		assert.NotContains(t, inst, "公开阅读")
		assert.NotContains(t, inst, "项目路线图")

		// 调用未启用模块的工具应返回 tool error
		res := call(t, session, "list_drafts", nil)
		assert.True(t, res.IsError)
		assert.Contains(t, textOf(t, res), "未启用 posts 模块")
	})

	t.Run("传入未知或空 domains 参数返回 400 Bad Request", func(t *testing.T) {
		verify := func(_ context.Context, _ string, _ *http.Request) (*auth.TokenInfo, error) {
			return &auth.TokenInfo{UserID: "u-1", Scopes: domainapitoken.AllScopes(), Expiration: time.Now().Add(time.Hour)}, nil
		}
		handler := auth.RequireBearerToken(verify, nil)(UnifiedStreamableHandler(NewUnifiedServer(deps)))
		for _, path := range []string{"/api/v1/mcp?domains=post", "/api/v1/mcp?domains="} {
			req := httptest.NewRequest(http.MethodPost, path, nil)
			req.Header.Set("Authorization", "Bearer good")
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			assert.Equal(t, http.StatusBadRequest, rec.Code, path)
			assert.Contains(t, rec.Body.String(), "invalid_domains", path)
		}
	})
}

func TestUnifiedServer_ExecutesCrossDomainToolsInOneSession(t *testing.T) {
	roadmapFix := newRoadmapFixture()
	deps := fullUnifiedDeps()
	deps.Roadmap = roadmapFix.tools

	session := connectUnified(t, deps, "", func() []string {
		return []string{domainapitoken.ScopePostsRead, domainapitoken.ScopeRoadmapRead}
	})

	drafts := call(t, session, "list_drafts", nil)
	require.False(t, drafts.IsError, textOf(t, drafts))
	assert.Contains(t, textOf(t, drafts), "草稿")

	roadmap := call(t, session, "get_roadmap", map[string]any{"project": "violet"})
	require.False(t, roadmap.IsError, textOf(t, roadmap))
	assert.Contains(t, textOf(t, roadmap), "violet")
}

func TestIsScraperTool(t *testing.T) {
	assert.True(t, IsScraperTool("scrape_url"))
	assert.True(t, IsScraperTool("create_subscription"))
	assert.True(t, IsScraperTool("delete_subscription"))
	assert.False(t, IsScraperTool("create_post"))
	assert.False(t, IsScraperTool("list_notes"))
	assert.False(t, IsScraperTool("unknown"))
}
