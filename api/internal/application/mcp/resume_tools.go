package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	appresume "violet-api/internal/application/resume"
	domainapitoken "violet-api/internal/domain/api_token"
	"violet-api/internal/domain/permission"
	domainresume "violet-api/internal/domain/resume"
)

// ResumePermissionChecker 校验 PAT 持有人当前角色是否拥有指定 RBAC 权限码。
type ResumePermissionChecker interface {
	HasPermission(role string, isRoot bool, codes ...string) bool
}

// ResumeMCPService 简历 MCP 工具与 Prompt 依赖的应用层端口。
//
// 仅暴露本人工作区只读、新建草稿与草稿保存能力，刻意不包含发布、公开主简历切换、删除或私密短链管理，
// 从类型边界杜绝 MCP 通道绕过用户在站内确认直接改动线上公开版本。
type ResumeMCPService interface {
	ListMine(ctx context.Context, ownerID string) ([]appresume.SummaryDTO, error)
	GetMine(ctx context.Context, ownerID, resumeID string) (appresume.DetailDTO, error)
	ListRevisions(ctx context.Context, ownerID, resumeID string) ([]appresume.RevisionDTO, error)
	Create(ctx context.Context, input appresume.CreateInput) (appresume.DetailDTO, error)
	Save(ctx context.Context, input appresume.SaveInput) (appresume.DetailDTO, error)
}

// ResumeTools 简历域 MCP 工具与 Prompt 集合，挂在 violet-resumes server（/api/v1/mcp/resumes）。
//
// 所有读写一律以 PAT 持有人作为 ownerID，且每次调用实时校验账号启用态与 `resume:self` 权限，
// 防止管理员在 RBAC 收回工作区权限后旧 PAT 仍可绕过限制。
type ResumeTools struct {
	resumes   ResumeMCPService
	operators OperatorResolver
	perms     ResumePermissionChecker
}

// NewResumeTools 构造简历 MCP 工具集合。
func NewResumeTools(resumes ResumeMCPService, operators OperatorResolver, perms ResumePermissionChecker) *ResumeTools {
	return &ResumeTools{
		resumes:   resumes,
		operators: operators,
		perms:     perms,
	}
}

// authorizeOperator 校验 PAT 持有人账号处于活跃态且实时具备 resume:self 工作区权限（fail-closed）。
func (t *ResumeTools) authorizeOperator(ctx context.Context, userID string) (string, error) {
	uid := strings.TrimSpace(userID)
	if uid == "" {
		return "", fmt.Errorf("未认证：缺少访问令牌")
	}
	if t.operators == nil || t.perms == nil {
		return "", fmt.Errorf("权限校验器未初始化，拒绝访问简历工作区")
	}
	operator, err := t.operators.Resolve(ctx, uid)
	if err != nil {
		return "", fmt.Errorf("读取令牌持有人失败: %w", err)
	}
	if !operator.Active {
		return "", fmt.Errorf("令牌持有人的账号已停用")
	}
	if !t.perms.HasPermission(operator.Role, operator.IsRoot, permission.ResumeSelf.String()) {
		return "", fmt.Errorf("权限不足：当前账号缺少 %s 工作区权限", permission.ResumeSelf.String())
	}
	return uid, nil
}

// --- Tool 参数与精简输出结构 ---

type listResumesArgs struct{}

type getResumeArgs struct {
	ResumeID         string `json:"resume_id" jsonschema:"要读取的简历 UUID（先从 list_resumes 获取）"`
	IncludePublished bool   `json:"include_published,omitempty" jsonschema:"为 true 时一并返回当前线上已发布快照 published_doc，便于对照工作稿差异；默认 false"`
}

type listResumeRevisionsArgs struct {
	ResumeID         string `json:"resume_id" jsonschema:"简历 UUID"`
	IncludeSnapshots bool   `json:"include_snapshots,omitempty" jsonschema:"为 true 时一并返回每个历史版本的完整 doc_snapshot；默认 false 仅返回元数据以节省上下文"`
}

type createResumeArgs struct {
	Title       string                    `json:"title,omitempty" jsonschema:"可选简历管理标题（≤120 字符）；省略或空串默认「未命名简历」"`
	Locale      string                    `json:"locale,omitempty" jsonschema:"可选语言代码（如 zh-CN / en-US）；省略则使用默认语言 zh-CN"`
	TemplateID  string                    `json:"template_id,omitempty" jsonschema:"可选排版模板标识；省略则使用默认模板"`
	ThemeConfig *domainresume.ThemeConfig `json:"theme_config,omitempty" jsonschema:"可选主题配置；省略则使用默认主题"`
	DraftDoc    *domainresume.Document    `json:"draft_doc,omitempty" jsonschema:"可选初始结构化简历工作稿（Schema v1，经服务端安全 Markdown 与结构校验）；省略时创建预填个人资料的空白草稿"`
}

type updateResumeDraftArgs struct {
	ResumeID        string                    `json:"resume_id" jsonschema:"要更新工作稿的简历 UUID"`
	ExpectedVersion int64                     `json:"expected_version" jsonschema:"必填乐观锁版本号（来自 get_resume 返回的 version）；过期版本将被拒绝，防止覆盖用户在站内的最新修改"`
	Title           string                    `json:"title,omitempty" jsonschema:"可选新标题；省略或空串则保留原标题"`
	Locale          string                    `json:"locale,omitempty" jsonschema:"可选语言代码（如 zh-CN / en-US）；省略则保留原语言"`
	TemplateID      string                    `json:"template_id,omitempty" jsonschema:"可选排版模板标识；省略则保留原模板"`
	ThemeConfig     *domainresume.ThemeConfig `json:"theme_config,omitempty" jsonschema:"可选主题配置；省略则保留原配置"`
	DraftDoc        *domainresume.Document    `json:"draft_doc" jsonschema:"必填完整结构化简历工作稿（Schema v1，经服务端安全 Markdown 与结构校验；仅更新 draft_doc，不影响线上发布版）"`
}

type resumeListItem struct {
	ID                    string    `json:"id"`
	Title                 string    `json:"title"`
	Locale                string    `json:"locale"`
	TemplateID            string    `json:"template_id"`
	Version               int64     `json:"version"`
	IsPublished           bool      `json:"is_published"`
	IsPrimaryPublic       bool      `json:"is_primary_public"`
	HasUnpublishedChanges bool      `json:"has_unpublished_changes"`
	PublishedAt           *string   `json:"published_at"`
	UpdatedAt             time.Time `json:"updated_at"`
}

type resumeDetailOutput struct {
	ID                    string                   `json:"id"`
	Title                 string                   `json:"title"`
	Locale                string                   `json:"locale"`
	TemplateID            string                   `json:"template_id"`
	ThemeConfig           domainresume.ThemeConfig `json:"theme_config"`
	Version               int64                    `json:"version"`
	IsPublished           bool                     `json:"is_published"`
	IsPrimaryPublic       bool                     `json:"is_primary_public"`
	HasUnpublishedChanges bool                     `json:"has_unpublished_changes"`
	PublishedAt           *string                  `json:"published_at"`
	UpdatedAt             time.Time                `json:"updated_at"`
	DraftDoc              domainresume.Document    `json:"draft_doc"`
	PublishedDoc          *domainresume.Document   `json:"published_doc,omitempty"`
}

type resumeRevisionItem struct {
	ID          string                 `json:"id"`
	RevisionNo  int                    `json:"revision_no"`
	Note        string                 `json:"note"`
	TemplateID  string                 `json:"template_id"`
	ContentHash string                 `json:"content_hash"`
	CreatedAt   time.Time              `json:"created_at"`
	DocSnapshot *domainresume.Document `json:"doc_snapshot,omitempty"`
}

// ListResumes 列出 PAT 持有人名下的全部简历元数据与发布状态（需 resumes:read 与 resume:self）。
func (t *ResumeTools) ListResumes(ctx context.Context, req *mcp.CallToolRequest, _ listResumesArgs) (*mcp.CallToolResult, any, error) {
	if err := requireScope(req, domainapitoken.ScopeResumesRead); err != nil {
		return errResult(err), nil, nil
	}
	ownerID, err := t.authorizeOperator(ctx, operatorUserID(req))
	if err != nil {
		return errResult(err), nil, nil
	}
	list, err := t.resumes.ListMine(ctx, ownerID)
	if err != nil {
		return errResult(err), nil, nil
	}
	items := make([]resumeListItem, 0, len(list))
	for _, r := range list {
		items = append(items, resumeListItem{
			ID:                    r.ID,
			Title:                 r.Title,
			Locale:                r.Locale,
			TemplateID:            r.TemplateID,
			Version:               r.Version,
			IsPublished:           r.IsPublished,
			IsPrimaryPublic:       r.IsPrimaryPublic,
			HasUnpublishedChanges: r.HasUnpublishedChanges,
			PublishedAt:           r.PublishedAt,
			UpdatedAt:             r.UpdatedAt,
		})
	}
	return okResult(map[string]any{
		"count":   len(items),
		"resumes": items,
	}), nil, nil
}

// GetResume 读取 PAT 持有人指定简历的完整工作稿与乐观锁版本号（需 resumes:read 与 resume:self）。
func (t *ResumeTools) GetResume(ctx context.Context, req *mcp.CallToolRequest, args getResumeArgs) (*mcp.CallToolResult, any, error) {
	if err := requireScope(req, domainapitoken.ScopeResumesRead); err != nil {
		return errResult(err), nil, nil
	}
	ownerID, err := t.authorizeOperator(ctx, operatorUserID(req))
	if err != nil {
		return errResult(err), nil, nil
	}
	resumeID := strings.TrimSpace(args.ResumeID)
	if resumeID == "" {
		return errResult(fmt.Errorf("缺少必填参数 resume_id")), nil, nil
	}
	detail, err := t.resumes.GetMine(ctx, ownerID, resumeID)
	if err != nil {
		return errResult(err), nil, nil
	}
	out := resumeDetailOutput{
		ID:                    detail.ID,
		Title:                 detail.Title,
		Locale:                detail.Locale,
		TemplateID:            detail.TemplateID,
		ThemeConfig:           detail.ThemeConfig,
		Version:               detail.Version,
		IsPublished:           detail.IsPublished,
		IsPrimaryPublic:       detail.IsPrimaryPublic,
		HasUnpublishedChanges: detail.HasUnpublishedChanges,
		PublishedAt:           detail.PublishedAt,
		UpdatedAt:             detail.UpdatedAt,
		DraftDoc:              detail.DraftDoc,
	}
	if args.IncludePublished {
		out.PublishedDoc = detail.PublishedDoc
	}
	return okResult(out), nil, nil
}

// ListResumeRevisions 列出 PAT 持有人指定简历的历史发布快照列表（需 resumes:read 与 resume:self）。
func (t *ResumeTools) ListResumeRevisions(ctx context.Context, req *mcp.CallToolRequest, args listResumeRevisionsArgs) (*mcp.CallToolResult, any, error) {
	if err := requireScope(req, domainapitoken.ScopeResumesRead); err != nil {
		return errResult(err), nil, nil
	}
	ownerID, err := t.authorizeOperator(ctx, operatorUserID(req))
	if err != nil {
		return errResult(err), nil, nil
	}
	resumeID := strings.TrimSpace(args.ResumeID)
	if resumeID == "" {
		return errResult(fmt.Errorf("缺少必填参数 resume_id")), nil, nil
	}
	revs, err := t.resumes.ListRevisions(ctx, ownerID, resumeID)
	if err != nil {
		return errResult(err), nil, nil
	}
	items := make([]resumeRevisionItem, 0, len(revs))
	for _, rv := range revs {
		item := resumeRevisionItem{
			ID:          rv.ID,
			RevisionNo:  rv.RevisionNo,
			Note:        rv.Note,
			TemplateID:  rv.TemplateID,
			ContentHash: rv.ContentHash,
			CreatedAt:   rv.CreatedAt,
		}
		if args.IncludeSnapshots {
			snap := rv.DocSnapshot
			item.DocSnapshot = &snap
		}
		items = append(items, item)
	}
	return okResult(map[string]any{
		"resume_id": resumeID,
		"count":     len(items),
		"revisions": items,
	}), nil, nil
}

// CreateResume 为 PAT 持有人创建一份新的简历工作稿（需 resumes:write 与 resume:self，受单用户配额约束）。
//
// 安全约束：仅创建未发布的工作稿 draft_doc，不直接发布、不设公开主简历、不创建短链。
func (t *ResumeTools) CreateResume(ctx context.Context, req *mcp.CallToolRequest, args createResumeArgs) (*mcp.CallToolResult, any, error) {
	if err := requireScope(req, domainapitoken.ScopeResumesWrite); err != nil {
		return errResult(err), nil, nil
	}
	ownerID, err := t.authorizeOperator(ctx, operatorUserID(req))
	if err != nil {
		return errResult(err), nil, nil
	}
	created, err := t.resumes.Create(ctx, appresume.CreateInput{
		OwnerID:    ownerID,
		Title:      args.Title,
		Locale:     args.Locale,
		TemplateID: args.TemplateID,
		Theme:      args.ThemeConfig,
		Document:   args.DraftDoc,
	})
	if err != nil {
		return errResult(err), nil, nil
	}
	return okResult(map[string]any{
		"id":                      created.ID,
		"title":                   created.Title,
		"locale":                  created.Locale,
		"template_id":             created.TemplateID,
		"theme_config":            created.ThemeConfig,
		"version":                 created.Version,
		"is_published":            created.IsPublished,
		"has_unpublished_changes": created.HasUnpublishedChanges,
		"created_at":              created.CreatedAt,
		"updated_at":              created.UpdatedAt,
		"draft_doc":               created.DraftDoc,
		"notice":                  "已创建未发布的简历工作稿 draft_doc；请提醒用户在站内预览并手动发布。",
	}), nil, nil
}

// UpdateResumeDraft 携带乐观锁版本号更新 PAT 持有人的简历工作稿（需 resumes:write）。
//
// 安全约束：仅更新 draft_doc 及可选排版元数据，绝不直接发布、切换公开主简历或修改短链；
// 未传入的标题/语言/模板/主题自动继承当前值，避免局部润色时意外清空配置。
func (t *ResumeTools) UpdateResumeDraft(ctx context.Context, req *mcp.CallToolRequest, args updateResumeDraftArgs) (*mcp.CallToolResult, any, error) {
	if err := requireScope(req, domainapitoken.ScopeResumesWrite); err != nil {
		return errResult(err), nil, nil
	}
	ownerID, err := t.authorizeOperator(ctx, operatorUserID(req))
	if err != nil {
		return errResult(err), nil, nil
	}
	resumeID := strings.TrimSpace(args.ResumeID)
	if resumeID == "" {
		return errResult(fmt.Errorf("缺少必填参数 resume_id")), nil, nil
	}
	if args.ExpectedVersion <= 0 {
		return errResult(fmt.Errorf("缺少有效的乐观锁版本号 expected_version（须大于 0，请先调用 get_resume 获取最新 version）")), nil, nil
	}
	if args.DraftDoc == nil {
		return errResult(fmt.Errorf("缺少必填参数 draft_doc")), nil, nil
	}

	current, err := t.resumes.GetMine(ctx, ownerID, resumeID)
	if err != nil {
		return errResult(err), nil, nil
	}

	title := strings.TrimSpace(args.Title)
	if title == "" {
		title = current.Title
	}
	locale := strings.TrimSpace(args.Locale)
	if locale == "" {
		locale = current.Locale
	}
	templateID := strings.TrimSpace(args.TemplateID)
	if templateID == "" {
		templateID = current.TemplateID
	}
	theme := current.ThemeConfig
	if args.ThemeConfig != nil {
		theme = *args.ThemeConfig
	}

	updated, err := t.resumes.Save(ctx, appresume.SaveInput{
		OwnerID:         ownerID,
		ResumeID:        resumeID,
		ExpectedVersion: args.ExpectedVersion,
		Title:           title,
		Locale:          locale,
		TemplateID:      templateID,
		ThemeConfig:     theme,
		DraftDoc:        *args.DraftDoc,
	})
	if err != nil {
		return errResult(err), nil, nil
	}

	return okResult(map[string]any{
		"id":                      updated.ID,
		"title":                   updated.Title,
		"locale":                  updated.Locale,
		"template_id":             updated.TemplateID,
		"version":                 updated.Version,
		"has_unpublished_changes": updated.HasUnpublishedChanges,
		"updated_at":              updated.UpdatedAt,
		"notice":                  "仅更新了工作稿 draft_doc，线上发布版未变更；请提醒用户在站内预览并手动发布。",
	}), nil, nil
}

// TailorResumeForJD 处理 tailor_resume_for_jd 编排 Prompt（需 resumes:read）。
//
// 一次 prompts/get 完成：校验所有权 → 注入当前工作稿 JSON 资源（含最新 version）→ 附带目标 JD 与防编造润色规范。
func (t *ResumeTools) TailorResumeForJD(ctx context.Context, req *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
	if err := requirePromptScope(req, domainapitoken.ScopeResumesRead); err != nil {
		return nil, err
	}
	ownerID, err := t.authorizeOperator(ctx, promptOperatorUserID(req))
	if err != nil {
		return nil, err
	}
	resumeID := strings.TrimSpace(req.Params.Arguments["resume_id"])
	if resumeID == "" {
		return nil, fmt.Errorf("缺少必填参数 resume_id：要润色的简历 UUID")
	}
	jd := strings.TrimSpace(req.Params.Arguments["jd"])
	if jd == "" {
		return nil, fmt.Errorf("缺少必填参数 jd：目标岗位描述")
	}
	focus := strings.TrimSpace(req.Params.Arguments["focus"])

	detail, err := t.resumes.GetMine(ctx, ownerID, resumeID)
	if err != nil {
		return nil, fmt.Errorf("读取简历失败（resume_id=%s，可能不存在或无权访问）: %w", resumeID, err)
	}

	draftJSON, err := json.MarshalIndent(detail.DraftDoc, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("序列化简历工作稿失败: %w", err)
	}

	focusLine := ""
	if focus != "" {
		focusLine = fmt.Sprintf("\n\n本次额外侧重点：%s", focus)
	}

	guideText := fmt.Sprintf(`你是资深技术招聘面试官与简历润色顾问。请结合下方「目标岗位 JD」审阅并优化这份简历工作稿「%s」（resume_id=%s，当前乐观锁 version=%d）。%s

严格遵守以下约束：
1. **忠于事实，严禁编造**：不得虚构雇主、在职时间、学历、项目或虚假指标；缺少量化数据时改用具体技术动作与范围描述，并在总结中提示用户补充可核验的数据。
2. **对齐 JD 与突出成果**：调整个人简介、技术栈关键词顺序和工作/项目要点的表达力度，优先突出与 JD 高度匹配的架构、性能、稳定性或业务成果；合理运用要点类型（bg/do/hard/sol/res）。
3. **保持 Schema v1 与安全 Markdown 规范**：保留现有 section/item/role/bullet 的稳定 id 与合法结构；Markdown 字段仅使用段落、粗体/斜体、行内代码、列表与安全链接（http/https/mailto），禁止 raw HTML、外链图片或表格。
4. **写回边界**：给出改动说明与建议；若用户要求直接写回且当前 PAT 具备 resumes:write，调用 update_resume_draft 时必须携带 expected_version=%d，且只更新工作稿 draft_doc——提醒用户最终需在站内预览确认后手动发布。`,
		detail.Title, detail.ID, detail.Version, focusLine, detail.Version)

	return &mcp.GetPromptResult{
		Description: fmt.Sprintf("结合目标 JD 审阅并润色简历「%s」", detail.Title),
		Messages: []*mcp.PromptMessage{
			{
				Role:    "user",
				Content: &mcp.TextContent{Text: guideText},
			},
			{
				Role: "user",
				Content: &mcp.EmbeddedResource{
					Resource: &mcp.ResourceContents{
						URI:      fmt.Sprintf("violet://resumes/%s/draft", detail.ID),
						MIMEType: "application/json",
						Text:     string(draftJSON),
					},
				},
			},
			{
				Role:    "user",
				Content: &mcp.TextContent{Text: "目标岗位 JD：\n\n" + jd},
			},
		},
	}, nil
}

// RegisterResumesTools 将简历域 5 个 tool 与 1 个编排 prompt 注册到独立 violet-resumes server。
func RegisterResumesTools(s *mcp.Server, tools *ResumeTools) {
	mcp.AddTool(s, &mcp.Tool{
		Name:        "list_resumes",
		Description: "列出 PAT 持有人名下的全部简历元数据、模板、乐观锁 version 与发布状态（不含正文）。需 resumes:read 权限。",
	}, tools.ListResumes)

	mcp.AddTool(s, &mcp.Tool{
		Name:        "get_resume",
		Description: "读取 PAT 持有人指定简历的完整工作稿 draft_doc、主题配置与最新乐观锁 version（可选一并返回 published_doc）。写回工作稿前必先调用。需 resumes:read 权限。",
	}, tools.GetResume)

	mcp.AddTool(s, &mcp.Tool{
		Name:        "list_resume_revisions",
		Description: "列出 PAT 持有人指定简历的历史发布快照记录（默认仅元数据，传 include_snapshots=true 返回完整快照）。需 resumes:read 权限。",
	}, tools.ListResumeRevisions)

	mcp.AddTool(s, &mcp.Tool{
		Name: "create_resume",
		Description: "为 PAT 持有人创建一份新的简历工作稿（受单用户配额约束，经服务端 Schema v1 与安全 Markdown 校验）。" +
			"可省略 draft_doc 创建预填个人资料的空白草稿，也可直接传入完整 draft_doc；仅建未发布草稿，绝不直接发布或设为公开主简历。需 resumes:write 权限。",
	}, tools.CreateResume)

	mcp.AddTool(s, &mcp.Tool{
		Name: "update_resume_draft",
		Description: "携带乐观锁 expected_version 更新 PAT 持有人的简历工作稿 draft_doc（经服务端 Schema v1 与安全 Markdown 校验）。" +
			"仅改草稿，绝不直接发布或改动公开/短链配置。需 resumes:write 权限。",
	}, tools.UpdateResumeDraft)

	s.AddPrompt(&mcp.Prompt{
		Name:        "tailor_resume_for_jd",
		Title:       "结合岗位 JD 润色简历",
		Description: "读取当前用户的指定简历工作稿并结合目标岗位 JD 生成针对性润色建议与写回指导。需 resumes:read 权限。",
		Arguments: []*mcp.PromptArgument{
			{
				Name:        "resume_id",
				Description: "要润色的简历 UUID（可先通过 list_resumes 获取）",
				Required:    true,
			},
			{
				Name:        "jd",
				Description: "目标岗位完整 JD 文本",
				Required:    true,
			},
			{
				Name:        "focus",
				Description: "可选补充要求（如侧重高并发后端、压回一页纸、突出带队经历等）",
				Required:    false,
			},
		},
	}, tools.TailorResumeForJD)
}
