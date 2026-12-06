package mcp

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/auth"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	appresume "violet-api/internal/application/resume"
	appshared "violet-api/internal/application/shared"
	domainapitoken "violet-api/internal/domain/api_token"
	domainresume "violet-api/internal/domain/resume"
	domainsettings "violet-api/internal/domain/settings"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

type noopSettingsStore struct {
	domainsettings.SettingsStore
	values map[string]string
}

func (s noopSettingsStore) GetAll(context.Context) (map[string]string, error) {
	if s.values != nil {
		return s.values, nil
	}
	return map[string]string{}, nil
}

type noopEventBus struct{}

func (noopEventBus) Publish(context.Context, []shared.DomainEvent) error { return nil }
func (noopEventBus) Subscribe(string, appshared.EventHandler)             {}

type noopUserRepo struct {
	domainuser.UserRepository
}

func (noopUserRepo) FindByID(context.Context, shared.ID) (*domainuser.User, error) {
	return nil, domainuser.ErrNotFound
}

type dynamicTokenVerifier struct {
	mu     sync.RWMutex
	tokens map[string]*auth.TokenInfo
}

func (v *dynamicTokenVerifier) Verify(_ context.Context, raw string, _ *http.Request) (*auth.TokenInfo, error) {
	v.mu.RLock()
	defer v.mu.RUnlock()
	ti, ok := v.tokens[raw]
	if !ok {
		return nil, auth.ErrInvalidToken
	}
	copied := *ti
	copied.Scopes = append([]string(nil), ti.Scopes...)
	return &copied, nil
}

func (v *dynamicTokenVerifier) SetScopes(raw string, scopes ...string) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if ti, ok := v.tokens[raw]; ok {
		ti.Scopes = append([]string(nil), scopes...)
	}
}

type dynamicResumeOperators struct {
	mu    sync.RWMutex
	users map[string]Operator
}

func (o *dynamicResumeOperators) Resolve(_ context.Context, userID string) (Operator, error) {
	o.mu.RLock()
	defer o.mu.RUnlock()
	op, ok := o.users[userID]
	if !ok {
		return Operator{}, auth.ErrInvalidToken
	}
	return op, nil
}

func (o *dynamicResumeOperators) Set(userID string, op Operator) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.users[userID] = op
}

type dynamicResumePermChecker struct {
	mu    sync.RWMutex
	allow map[string]bool
}

func (p *dynamicResumePermChecker) HasPermission(role string, isRoot bool, codes ...string) bool {
	if isRoot {
		return true
	}
	p.mu.RLock()
	defer p.mu.RUnlock()
	for _, code := range codes {
		if p.allow[role+":"+code] {
			return true
		}
	}
	return false
}

func (p *dynamicResumePermChecker) Set(role, code string, granted bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.allow[role+":"+code] = granted
}

func setupResumeMCPTest(t *testing.T) (*appresume.Service, *dynamicTokenVerifier, *dynamicResumeOperators, *dynamicResumePermChecker, *httptest.Server, shared.ID, shared.ID) {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:mcp_resume_test?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	require.NoError(t, db.AutoMigrate(&model.Resume{}, &model.ResumeRevision{}))
	require.NoError(t, db.Exec("CREATE TABLE users (id TEXT PRIMARY KEY)").Error)

	repo := gormrepo.NewResumeRepository(db)
	revRepo := gormrepo.NewResumeRevisionRepository(db)
	uow := gormrepo.NewResumeUnitOfWork(db)
	svc := appresume.NewService(repo, revRepo, uow, noopUserRepo{}, noopSettingsStore{}, noopEventBus{})

	aliceID := shared.NewID()
	bobID := shared.NewID()
	require.NoError(t, db.Exec("INSERT INTO users (id) VALUES (?), (?)", aliceID.String(), bobID.String()).Error)

	verifier := &dynamicTokenVerifier{
		tokens: map[string]*auth.TokenInfo{
			"alice-token": {
				UserID:     aliceID.String(),
				Scopes:     []string{domainapitoken.ScopeResumesRead},
				Expiration: time.Now().Add(time.Hour),
			},
			"bob-token": {
				UserID:     bobID.String(),
				Scopes:     []string{domainapitoken.ScopeResumesRead, domainapitoken.ScopeResumesWrite},
				Expiration: time.Now().Add(time.Hour),
			},
		},
	}

	operators := &dynamicResumeOperators{
		users: map[string]Operator{
			aliceID.String(): {Role: "user", IsRoot: false, Active: true},
			bobID.String():   {Role: "user", IsRoot: false, Active: true},
		},
	}
	perms := &dynamicResumePermChecker{
		allow: map[string]bool{
			"user:resume:self": true,
		},
	}

	server := httptest.NewServer(auth.RequireBearerToken(verifier.Verify, nil)(StreamableHandler(NewResumesServer(NewResumeTools(svc, operators, perms)))))
	t.Cleanup(server.Close)
	return svc, verifier, operators, perms, server, aliceID, bobID
}

func connectResumeMCP(t *testing.T, url, token string) *mcp.ClientSession {
	t.Helper()
	client := mcp.NewClient(&mcp.Implementation{Name: "resume-mcp-test", Version: "1.0.0"}, nil)
	session, err := client.Connect(context.Background(), &mcp.StreamableClientTransport{
		Endpoint:             url,
		HTTPClient:           &http.Client{Transport: bearerTransport{token: token}},
		DisableStandaloneSSE: true,
	}, nil)
	require.NoError(t, err)
	t.Cleanup(func() { _ = session.Close() })
	return session
}

func TestResumesMCPServer_EndToEnd(t *testing.T) {
	svc, verifier, operators, perms, srv, aliceID, _ := setupResumeMCPTest(t)
	ctx := context.Background()

	// Alice 在站内创建、编辑并发布一份简历，生成第 1 版历史快照。
	created, err := svc.Create(ctx, appresume.CreateInput{
		OwnerID: aliceID.String(),
		Title:   "Go 后端工程师",
	})
	require.NoError(t, err)
	doc := created.DraftDoc
	doc.Basics.Name = "林间"
	doc.Basics.Headline = "后端工程师 · Go / PostgreSQL"
	doc.Basics.SummaryMD = "6 年高并发后端经验"
	saved, err := svc.Save(ctx, appresume.SaveInput{
		OwnerID:         aliceID.String(),
		ResumeID:        created.ID,
		ExpectedVersion: created.Version,
		Title:           "Go 后端工程师",
		Locale:          "zh-CN",
		TemplateID:      "classic-mono",
		ThemeConfig:     created.ThemeConfig,
		DraftDoc:        doc,
	})
	require.NoError(t, err)
	published, err := svc.Publish(ctx, appresume.PublishInput{
		OwnerID:         aliceID.String(),
		ResumeID:        created.ID,
		ExpectedVersion: saved.Version,
		Note:            "初始投递版",
	})
	require.NoError(t, err)

	aliceSession := connectResumeMCP(t, srv.URL, "alice-token")
	bobSession := connectResumeMCP(t, srv.URL, "bob-token")

	t.Run("仅暴露 5 个读写草稿工具与 1 个 JD 润色 Prompt，不含发布/公开/短链工具", func(t *testing.T) {
		toolsRes, err := aliceSession.ListTools(ctx, nil)
		require.NoError(t, err)
		toolNames := make([]string, 0, len(toolsRes.Tools))
		for _, tool := range toolsRes.Tools {
			toolNames = append(toolNames, tool.Name)
		}
		assert.ElementsMatch(t, []string{
			"list_resumes", "get_resume", "list_resume_revisions", "create_resume", "update_resume_draft",
		}, toolNames)

		promptsRes, err := aliceSession.ListPrompts(ctx, nil)
		require.NoError(t, err)
		require.Len(t, promptsRes.Prompts, 1)
		assert.Equal(t, "tailor_resume_for_jd", promptsRes.Prompts[0].Name)
		assert.Contains(t, aliceSession.InitializeResult().Instructions, "create_resume")
		assert.Contains(t, aliceSession.InitializeResult().Instructions, "expected_version")
	})

	t.Run("resumes:read 可读列表、详情、历史版本与 Prompt，但不可调用 update_resume_draft", func(t *testing.T) {
		listRes := call(t, aliceSession, "list_resumes", map[string]any{})
		require.False(t, listRes.IsError, textOf(t, listRes))
		assert.Contains(t, textOf(t, listRes), created.ID)

		getRes := call(t, aliceSession, "get_resume", map[string]any{
			"resume_id":         created.ID,
			"include_published": true,
		})
		require.False(t, getRes.IsError, textOf(t, getRes))
		var detailOut resumeDetailOutput
		require.NoError(t, json.Unmarshal([]byte(textOf(t, getRes)), &detailOut))
		assert.Equal(t, published.Version, detailOut.Version)
		assert.NotNil(t, detailOut.PublishedDoc)

		revRes := call(t, aliceSession, "list_resume_revisions", map[string]any{"resume_id": created.ID})
		require.False(t, revRes.IsError, textOf(t, revRes))
		assert.Contains(t, textOf(t, revRes), "初始投递版")

		promptRes, err := aliceSession.GetPrompt(ctx, &mcp.GetPromptParams{
			Name: "tailor_resume_for_jd",
			Arguments: map[string]string{
				"resume_id": created.ID,
				"jd":        "招聘 Go 分布式系统工程师，要求熟悉 PostgreSQL 与高并发。",
				"focus":     "突出性能调优成果",
			},
		})
		require.NoError(t, err)
		require.Len(t, promptRes.Messages, 3)
		assert.Contains(t, promptRes.Description, "Go 后端工程师")

		// 仅有 resumes:read 时调用写工具必须被拒。
		deniedCreate := call(t, aliceSession, "create_resume", map[string]any{
			"title": "未授权新建",
		})
		assert.True(t, deniedCreate.IsError)
		assert.Contains(t, textOf(t, deniedCreate), "resumes:write")

		denied := call(t, aliceSession, "update_resume_draft", map[string]any{
			"resume_id":        created.ID,
			"expected_version": published.Version,
			"draft_doc":        doc,
		})
		assert.True(t, denied.IsError)
		assert.Contains(t, textOf(t, denied), "resumes:write")
	})

	t.Run("跨用户严格隔离：Bob 无法读取或修改 Alice 的简历与 Prompt", func(t *testing.T) {
		bobList := call(t, bobSession, "list_resumes", map[string]any{})
		require.False(t, bobList.IsError)
		assert.NotContains(t, textOf(t, bobList), created.ID)

		bobGet := call(t, bobSession, "get_resume", map[string]any{"resume_id": created.ID})
		assert.True(t, bobGet.IsError)

		bobUpdate := call(t, bobSession, "update_resume_draft", map[string]any{
			"resume_id":        created.ID,
			"expected_version": published.Version,
			"draft_doc":        doc,
		})
		assert.True(t, bobUpdate.IsError)

		_, err := bobSession.GetPrompt(ctx, &mcp.GetPromptParams{
			Name:      "tailor_resume_for_jd",
			Arguments: map[string]string{"resume_id": created.ID, "jd": "Go 后端"},
		})
		assert.Error(t, err)
	})

	t.Run("create_resume 可创建空白或携带完整 Schema v1 的未发布草稿，且归属当前 PAT 持有人", func(t *testing.T) {
		// Bob 创建空白简历（省略标题与 draft_doc）。
		blankRes := call(t, bobSession, "create_resume", map[string]any{})
		require.False(t, blankRes.IsError, textOf(t, blankRes))
		var blankOut struct {
			ID                    string                `json:"id"`
			Title                 string                `json:"title"`
			Locale                string                `json:"locale"`
			Version               int64                 `json:"version"`
			IsPublished           bool                  `json:"is_published"`
			HasUnpublishedChanges bool                  `json:"has_unpublished_changes"`
			DraftDoc              domainresume.Document `json:"draft_doc"`
		}
		require.NoError(t, json.Unmarshal([]byte(textOf(t, blankRes)), &blankOut))
		assert.NotEmpty(t, blankOut.ID)
		assert.Equal(t, "未命名简历", blankOut.Title)
		assert.Equal(t, int64(1), blankOut.Version)
		assert.False(t, blankOut.IsPublished)
		assert.True(t, blankOut.HasUnpublishedChanges)
		assert.Equal(t, domainresume.CurrentSchemaVersion, blankOut.DraftDoc.SchemaVersion)

		// Bob 携带完整 draft_doc 创建简历。
		fullDoc := doc
		fullDoc.Basics.Name = "鲍勃"
		fullDoc.Basics.Headline = "前端工程师 · React / TypeScript"
		fullRes := call(t, bobSession, "create_resume", map[string]any{
			"title":       "前端开发工程师",
			"locale":      "zh-CN",
			"template_id": "classic-mono",
			"draft_doc":   fullDoc,
		})
		require.False(t, fullRes.IsError, textOf(t, fullRes))
		var fullOut struct {
			ID          string                `json:"id"`
			Title       string                `json:"title"`
			Version     int64                 `json:"version"`
			IsPublished bool                  `json:"is_published"`
			DraftDoc    domainresume.Document `json:"draft_doc"`
		}
		require.NoError(t, json.Unmarshal([]byte(textOf(t, fullRes)), &fullOut))
		assert.Equal(t, "前端开发工程师", fullOut.Title)
		assert.Equal(t, int64(1), fullOut.Version)
		assert.False(t, fullOut.IsPublished)
		assert.Equal(t, "鲍勃", fullOut.DraftDoc.Basics.Name)

		// 跨用户隔离：Alice 看不到 Bob 新建的简历。
		aliceList := call(t, aliceSession, "list_resumes", map[string]any{})
		require.False(t, aliceList.IsError)
		assert.NotContains(t, textOf(t, aliceList), fullOut.ID)

		// 非法 HTML Markdown 被拒绝。
		unsafeDoc := fullDoc
		unsafeDoc.Basics.SummaryMD = "<script>alert(1)</script>"
		unsafeCreate := call(t, bobSession, "create_resume", map[string]any{
			"title":     "含脚本",
			"draft_doc": unsafeDoc,
		})
		assert.True(t, unsafeCreate.IsError)
	})

	t.Run("在线编辑 PAT 权限即时生效，强制乐观锁与安全 Markdown，且绝不改动线上发布版", func(t *testing.T) {
		// 模拟用户在后台为原令牌追加 resumes:write（不重签 token，复用已有会话）。
		verifier.SetScopes("alice-token", domainapitoken.ScopeResumesRead, domainapitoken.ScopeResumesWrite)

		// 1. 过期版本号被拒。
		stale := call(t, aliceSession, "update_resume_draft", map[string]any{
			"resume_id":        created.ID,
			"expected_version": published.Version - 1,
			"draft_doc":        doc,
		})
		assert.True(t, stale.IsError)

		// 2. 非法 HTML Markdown 被领域校验拒绝。
		unsafeDoc := doc
		unsafeDoc.Basics.SummaryMD = "<script>alert(1)</script>"
		unsafeRes := call(t, aliceSession, "update_resume_draft", map[string]any{
			"resume_id":        created.ID,
			"expected_version": published.Version,
			"draft_doc":        unsafeDoc,
		})
		assert.True(t, unsafeRes.IsError)

		// 3. 携带正确版本号的合法润色更新成功，且线上 published_doc 原封不动。
		polishedDoc := doc
		polishedDoc.Basics.SummaryMD = "6 年高并发 Go 与 PostgreSQL 架构经验，主导核心支付对账链路性能优化。"
		okUpdate := call(t, aliceSession, "update_resume_draft", map[string]any{
			"resume_id":        created.ID,
			"expected_version": published.Version,
			"draft_doc":        polishedDoc,
		})
		require.False(t, okUpdate.IsError, textOf(t, okUpdate))

		after, err := svc.GetMine(ctx, aliceID.String(), created.ID)
		require.NoError(t, err)
		assert.Equal(t, published.Version+1, after.Version)
		assert.True(t, after.HasUnpublishedChanges)
		assert.Contains(t, after.DraftDoc.Basics.SummaryMD, "核心支付对账链路")
		require.NotNil(t, after.PublishedDoc)
		assert.Equal(t, "6 年高并发后端经验", after.PublishedDoc.Basics.SummaryMD, "MCP 绝不能直接修改线上发布版")
	})

	t.Run("收回 resume:self 权限或停用账号后，全部工具与 Prompt 立即被拒", func(t *testing.T) {
		verifier.SetScopes("alice-token", domainapitoken.ScopeResumesRead, domainapitoken.ScopeResumesWrite)
		perms.Set("user", "resume:self", false)
		t.Cleanup(func() { perms.Set("user", "resume:self", true) })

		listRes := call(t, aliceSession, "list_resumes", map[string]any{})
		assert.True(t, listRes.IsError)
		assert.Contains(t, textOf(t, listRes), "resume:self")

		getRes := call(t, aliceSession, "get_resume", map[string]any{"resume_id": created.ID})
		assert.True(t, getRes.IsError)
		assert.Contains(t, textOf(t, getRes), "resume:self")

		revRes := call(t, aliceSession, "list_resume_revisions", map[string]any{"resume_id": created.ID})
		assert.True(t, revRes.IsError)
		assert.Contains(t, textOf(t, revRes), "resume:self")

		createRes := call(t, aliceSession, "create_resume", map[string]any{
			"title": "无权限新建",
		})
		assert.True(t, createRes.IsError)
		assert.Contains(t, textOf(t, createRes), "resume:self")

		updRes := call(t, aliceSession, "update_resume_draft", map[string]any{
			"resume_id":        created.ID,
			"expected_version": published.Version + 1,
			"draft_doc":        doc,
		})
		assert.True(t, updRes.IsError)
		assert.Contains(t, textOf(t, updRes), "resume:self")

		_, err := aliceSession.GetPrompt(ctx, &mcp.GetPromptParams{
			Name:      "tailor_resume_for_jd",
			Arguments: map[string]string{"resume_id": created.ID, "jd": "Go 后端"},
		})
		require.Error(t, err)
		assert.Contains(t, err.Error(), "resume:self")

		// 恢复权限但停用账号同样被拒。
		perms.Set("user", "resume:self", true)
		operators.Set(aliceID.String(), Operator{Role: "user", IsRoot: false, Active: false})
		t.Cleanup(func() { operators.Set(aliceID.String(), Operator{Role: "user", IsRoot: false, Active: true}) })

		disabledRes := call(t, aliceSession, "list_resumes", map[string]any{})
		assert.True(t, disabledRes.IsError)
		assert.Contains(t, textOf(t, disabledRes), "已停用")

		disabledCreate := call(t, aliceSession, "create_resume", map[string]any{"title": "停用新建"})
		assert.True(t, disabledCreate.IsError)
		assert.Contains(t, textOf(t, disabledCreate), "已停用")
	})
}

func TestResumesMCPServer_CreateRespectsQuota(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	require.NoError(t, db.AutoMigrate(&model.Resume{}, &model.ResumeRevision{}))
	require.NoError(t, db.Exec("CREATE TABLE users (id TEXT PRIMARY KEY)").Error)

	ownerID := shared.NewID()
	require.NoError(t, db.Exec("INSERT INTO users (id) VALUES (?)", ownerID.String()).Error)

	svc := appresume.NewService(
		gormrepo.NewResumeRepository(db),
		gormrepo.NewResumeRevisionRepository(db),
		gormrepo.NewResumeUnitOfWork(db),
		noopUserRepo{},
		noopSettingsStore{values: map[string]string{domainresume.SettingKeyMaxPerUser: "1"}},
		noopEventBus{},
	)
	verifier := &dynamicTokenVerifier{
		tokens: map[string]*auth.TokenInfo{
			"owner-token": {
				UserID:     ownerID.String(),
				Scopes:     []string{domainapitoken.ScopeResumesRead, domainapitoken.ScopeResumesWrite},
				Expiration: time.Now().Add(time.Hour),
			},
		},
	}
	operators := &dynamicResumeOperators{users: map[string]Operator{ownerID.String(): {Role: "user", Active: true}}}
	perms := &dynamicResumePermChecker{allow: map[string]bool{"user:resume:self": true}}
	srv := httptest.NewServer(auth.RequireBearerToken(verifier.Verify, nil)(StreamableHandler(NewResumesServer(NewResumeTools(svc, operators, perms)))))
	t.Cleanup(srv.Close)

	session := connectResumeMCP(t, srv.URL, "owner-token")
	first := call(t, session, "create_resume", map[string]any{"title": "第一份"})
	require.False(t, first.IsError, textOf(t, first))

	second := call(t, session, "create_resume", map[string]any{"title": "超额第二份"})
	assert.True(t, second.IsError)
	assert.Contains(t, textOf(t, second), "上限")
}
