package mcp

import (
	"net/http"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"violet-api/internal/brand"
)

// ServerMeta 服务器实现元信息（MCP initialize 响应里的 name/version）。
var ServerMeta = &mcp.Implementation{
	Name:    brand.MCPServerName,
	Version: "1.0.0",
}

// ScraperServerMeta 抓取 server 元信息（与文章 server 区分，便于客户端识别）。
var ScraperServerMeta = &mcp.Implementation{
	Name:    brand.MCPScraperServerName,
	Version: "1.0.0",
}

// ReaderServerMeta 公开只读 server 元信息（匿名，仅已发布文章）。
var ReaderServerMeta = &mcp.Implementation{
	Name:    brand.MCPReaderServerName,
	Title:   "Violet 公开阅读",
	Version: "1.0.0",
}

// readerInstructions 进 initialize 响应、入 agent context（PRD-0007 边界表达层次 2）。
// server 选型层（比 tool/resource 描述高一层）即告知公开只读定位。
const readerInstructions = `本 server 是博客的公开只读通道：匿名访问，仅暴露已发布文章（Resources）与写作风格指南（Prompts）。不含草稿、公告、评论。草稿访问与写操作请用 violet server（需 PAT）。`

// CommentsServerMeta 评论检索 server 元信息（评论独立 bounded context，PAT）。
var CommentsServerMeta = &mcp.Implementation{
	Name:    brand.MCPCommentsServerName,
	Version: "1.0.0",
}

// commentsInstructions 进 initialize 响应、入 agent context。
// server 选型层告知评论检索定位，与文章域区分。
const commentsInstructions = `本 server 负责读者评论/批注的检索与发表。评论检索仅返回已审核（approved），需 comments:read。list_annotation_blocks 可凭 comments:read 或 comments:write 读取已发布文章的规范块文本与 UTF-16 长度，供批注定位。create_comment / create_annotation / create_block_comment 需 comments:write，接受 ai_name 自署名并标记 is_ai；未署名显示未知模型，自署名不代表已验证身份。文章本身用 violet-posts。`

// NotesServerMeta 笔记域 MCP server 元信息（PAT，AI 会话沉淀运输层）。
var NotesServerMeta = &mcp.Implementation{
	Name:    brand.MCPNotesServerName,
	Title:   "Violet 笔记",
	Version: "1.0.0",
}

// notesInstructions 进 initialize 响应、入 agent context。
// 告知本 server 只管笔记；文章毛坯走 violet-posts 的 create_post（只建草稿）。
const notesInstructions = `本 server 是知识笔记的写入通道（AI 会话沉淀与手工记录共用）。安全约束：status=published 需要额外的 notes:publish scope——仅在用户明确选择直接发布时使用，默认一律 draft。文章级内容（完整功能毛坯）请用 violet-posts 的 create_post（只建草稿）。沉淀前先 list_notes 查重，同主题用 update_note 补充。`

// RoadmapServerMeta 路线图域 MCP server 元信息（PAT，项目开发计划的读写）。
var RoadmapServerMeta = &mcp.Implementation{
	Name:    brand.MCPRoadmapServerName,
	Title:   "Violet 项目路线图",
	Version: "1.0.0",
}

// ResumesServerMeta 简历域 MCP server 元信息（PAT，个人工作稿读取与 AI 润色写回）。
var ResumesServerMeta = &mcp.Implementation{
	Name:    brand.MCPResumesServerName,
	Title:   "Violet 简历",
	Version: "1.0.0",
}

// resumesInstructions 进 initialize 响应、入 agent context：声明只操作本人工作稿、乐观锁与绝不直发边界。
const resumesInstructions = `本 server 管理 PAT 持有人本人的简历工作稿与历史发布快照，严禁跨用户访问。

核心约束：
1. 读取需 resumes:read（list_resumes / get_resume / list_resume_revisions / tailor_resume_for_jd），创建与更新工作稿需 resumes:write（create_resume / update_resume_draft）。
2. 新建工作稿用 create_resume（受单用户配额约束；可省略 draft_doc 创建空白草稿，也可直接传入完整 Schema v1 draft_doc）；更新已有工作稿前必须先调用 get_resume 获取最新 version，并在 update_resume_draft 中传入 expected_version；过期版本或非法 Schema v1 / 含原始 HTML 的 Markdown 都会被拒绝。
3. 本 server 仅读写工作稿（draft_doc），不提供发布、公开主简历切换或私密短链管理——修改完成后请提醒用户在站内预览确认并手动发布。`

// roadmapInstructions 进 initialize 响应、入 agent context：交代路线图的模型与写入约定，
// 让一个对这个站点一无所知的 agent 也能为自己的项目生成合理的路线图。
const roadmapInstructions = `本 server 读写站点上项目的开发路线图。项目用 slug 定位（list_projects 查看），条目用项目内编号（#N 的 N，get_roadmap 里的 number）定位。

模型：每个条目只属于一个阶段——planned（计划中）、in_progress（进行中）、completed（已完成）；阶段由你手动设置，关系不会推导阶段。条目有标题（必填，一句话说清做什么）、纯文本简介、标签（自由文本，项目内）、关联链接、子项清单（checklist：条目内按顺序的待办步骤，每项文字加是否完成，最多 100 项，只展示推进细节，不改变阶段也不计入进度；步骤放这里，别塞进简介；能单独交付的功能点另建条目）；已完成条目另有完成日期（YYYY-MM-DD，默认今天）与交付版本。新条目追加到所在阶段末尾，所以按优先级从高到低依次创建；已完成阶段按完成日期倒序，不接受手动位置。

关系带类型，读作「来源 类型 目标」：extends（来源扩展目标，来源是目标的衍生）、fixes（来源修复目标）、blocks（来源阻塞目标：目标要等来源完成）。同一项目内、不能指向自己、不能重复、同一类型内不能成环。只在确有依赖时建关系，别把关系当分组用。

约定：写入前先 get_roadmap 查重，同一件事用 update_item 补充而不是再建一个；生成整份路线图用 create_items 一次提交；写入需要 roadmap:write，并且 PAT 持有人自己有项目更新权限，两者缺一都会被拒绝；读取需要 roadmap:read。`

// NewPostServer 构造文章 MCP 服务器（单域视图），注册 15 个文章/检索/标签/书籍/配图 tool + 1 个编排 prompt。
// 低风险域：只写自己的草稿/发布自己的文章，无 SSRF。检索为私有视角（PAT 持有人全部文章）。
// tools 提供具体 handler；AddTool 从参数结构体推导 JSON Schema。
// prompts 提供 polish_draft 编排 prompt（PAT posts:read）。
func NewPostServer(tools *PostTools, search *SearchTools, prompts *PromptTools, tagTools *TagTools, seriesTools *SeriesTools, imageTools *ImageTools) *mcp.Server {
	s := mcp.NewServer(ServerMeta, nil)
	registerPostPrimitives(s, tools, search, prompts, tagTools, seriesTools, imageTools)
	return s
}

func registerPostPrimitives(s *mcp.Server, tools *PostTools, search *SearchTools, prompts *PromptTools, tagTools *TagTools, seriesTools *SeriesTools, imageTools *ImageTools) {
	if tools != nil {
		mcp.AddTool(s, &mcp.Tool{
			Name:        "create_post",
			Description: "为当前用户创建一篇草稿文章。需 posts:write 权限。",
		}, tools.CreatePost)

		mcp.AddTool(s, &mcp.Tool{
			Name:        "update_post",
			Description: "更新已有文章的内容。仅能改自己名下的文章。需 posts:write 权限。",
		}, tools.UpdatePost)

		mcp.AddTool(s, &mcp.Tool{
			Name:        "publish_post",
			Description: "将一篇草稿文章发布。需 posts:publish 权限（与 write 独立）。",
		}, tools.PublishPost)

		mcp.AddTool(s, &mcp.Tool{
			Name:        "get_post",
			Description: "按 ID 读取一篇文章（含正文）。需 posts:read 权限。",
		}, tools.GetPost)

		mcp.AddTool(s, &mcp.Tool{
			Name:        "list_drafts",
			Description: "列出草稿状态的文章（分页）。需 posts:read 权限。",
		}, tools.ListDrafts)
	}

	if tagTools != nil {
		mcp.AddTool(s, &mcp.Tool{
			Name:        "create_tag",
			Description: "为当前用户创建标签（幂等：同名已存在则返回已存在）。需 posts:write 权限。抓取带标签文章时先用此 tool 建标签，再 create_post 带 tags。",
		}, tagTools.CreateTag)

		mcp.AddTool(s, &mcp.Tool{
			Name:        "list_tags",
			Description: "列出所有标签。需 posts:read 权限。create_post 前可先查现有标签。",
		}, tagTools.ListTags)
	}

	if imageTools != nil {
		mcp.AddTool(s, &mcp.Tool{
			Name: "upload_image",
			Description: "上传文章配图（png/jpeg/gif/webp，≤4MiB，base64 传入），返回站内 url/width/height。" +
				"把 url 写进 content_md 的 ![alt](url) 或 cover_image。需 posts:write 权限。" +
				"大图先本地压缩（如转 webp）再传，base64 会占用上下文。",
		}, imageTools.UploadImage)
	}

	if search != nil {
		mcp.AddTool(s, &mcp.Tool{
			Name: "search_posts",
			Description: "全文检索自己的文章（含草稿），返回标题与命中上下文片段而非全文。" +
				"写作前查重、找可引用旧文时使用；需要全文时再用 get_post。需 posts:read 权限。",
		}, search.SearchPosts)

		mcp.AddTool(s, &mcp.Tool{
			Name: "search_formulas",
			Description: "按 LaTeX 源码片段检索自己文章中的数学/化学公式，返回公式所在文章、源码与展示模式。" +
				"找「哪篇文章用过某表达式」时使用。需 posts:read 权限。",
		}, search.SearchFormulas)

		mcp.AddTool(s, &mcp.Tool{
			Name: "search_code_blocks",
			Description: "按语言/内容检索自己文章中的代码块，可只看可运行块（runnable）。" +
				"写作时复用旧代码使用。需 posts:read 权限。",
		}, search.SearchCodeBlocks)
	}

	// 书籍管理（#272）：书是文章的组织形态，挂本 server；owner=PAT 持有人
	if seriesTools != nil {
		mcp.AddTool(s, &mcp.Tool{
			Name:        "list_series",
			Description: "列出自己的系列书（含草稿）。需 posts:read 权限。",
		}, seriesTools.ListSeries)

		mcp.AddTool(s, &mcp.Tool{
			Name: "get_series",
			Description: "按 slug 读取自己的一本书：两层目录（卷/部/章），各章含文章 ID 与 slug——" +
				"attach_chapters 的协作入口。需 posts:read 权限。",
		}, seriesTools.GetSeries)

		mcp.AddTool(s, &mcp.Tool{
			Name:        "create_series",
			Description: "创建一本书（draft 起步）。需 posts:write 权限。连载文章发完后把同主题系列挂成书。",
		}, seriesTools.CreateSeries)

		mcp.AddTool(s, &mcp.Tool{
			Name: "attach_chapters",
			Description: "把文章批量挂入自己的书。post_ids 来自 list_drafts / search_posts 的结果；" +
				"已挂其他书的文章按 PAT 交互偏好处理（默认返回候选由你转述用户决策）。需 posts:write 权限。",
		}, seriesTools.AttachChapters)
	}

	if prompts != nil {
		// polish_draft 编排 prompt：读草稿 + 注入风格 + 触发润色（PAT posts:read）
		s.AddPrompt(&mcp.Prompt{
			Name:        "polish_draft",
			Title:       "润色草稿",
			Description: "按本博客风格润色指定草稿。注入草稿全文+风格指南；仅可润色自己的草稿。需 posts:read 权限。",
			Arguments: []*mcp.PromptArgument{{
				Name:        "slug",
				Description: "要润色的草稿 slug",
				Required:    true,
			}},
		}, prompts.PolishDraft)
	}
}

// NewScraperServer 构造抓取 MCP 服务器（/api/v1/mcp/scraper），注册 8 个抓取 tool。
// 高风险域：scrape_url 任意 URL 抓取（SSRF）+ 订阅抓取外部 feed。
// 与文章 server 分离以便独立限流/监控/回收（ADR-0007）。
func NewScraperServer(tools *ScraperTools) *mcp.Server {
	s := mcp.NewServer(ScraperServerMeta, nil)
	registerScraperTools(s, tools)
	return s
}

func registerScraperTools(s *mcp.Server, tools *ScraperTools) {
	if tools == nil {
		return
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "scrape_url",
		Description: "抓取外站文章并返回结构化数据（标题/正文 Markdown+HTML/excerpt/canonical_url/cover/SEO）。需 posts:scrape 权限。返回数据供审阅后再调 create_post 建草稿。",
	}, tools.ScrapeURL)

	mcp.AddTool(s, &mcp.Tool{
		Name:        "create_subscription",
		Description: "创建 RSS 订阅源（feed URL + 抓取频率 + 转载标记）。需 subscriptions:write 权限。",
	}, tools.CreateSubscription)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "list_subscriptions",
		Description: "列出当前用户的订阅源（含状态/失败计数/最近抓取）。需 subscriptions:read 权限。",
	}, tools.ListSubscriptions)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "get_subscription",
		Description: "查单个订阅详情。需 subscriptions:read 权限。",
	}, tools.GetSubscription)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "update_subscription",
		Description: "更新订阅配置（feed URL/频率/转载标记/标签）。需 subscriptions:write 权限。",
	}, tools.UpdateSubscription)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "pause_subscription",
		Description: "手动暂停订阅（停止定时抓取）。需 subscriptions:write 权限。",
	}, tools.PauseSubscription)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "resume_subscription",
		Description: "手动恢复订阅，清零失败计数回 active。需 subscriptions:write 权限。",
	}, tools.ResumeSubscription)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "delete_subscription",
		Description: "删除订阅（连带其抓取记录）。需 subscriptions:write 权限。",
	}, tools.DeleteSubscription)
}

// NewPublicServer 构造公开只读 MCP 服务器（/api/v1/mcp/reader），注册公开 Resource 与写作风格 Prompt。
// 匿名访问：不套 auth.RequireBearerToken（由 mcp_container 装配保证），
// 仅暴露已发布文章；草稿/公告/评论均不在此域。信任域与 PAT server 物理隔离
// （PRD-0007 / ADR-0008：匿名 vs 鉴权是新形态的信任域边界）。
//
// resources/list 不自动展开 ResourceTemplate 实例，故目录用独立静态 Resource。
func NewPublicServer(tools *PublicTools, prompts *PromptTools) *mcp.Server {
	s := mcp.NewServer(ReaderServerMeta, &mcp.ServerOptions{
		Instructions: readerInstructions,
	})
	registerPublicPrimitives(s, tools, prompts)
	return s
}

func registerPublicPrimitives(s *mcp.Server, tools *PublicTools, prompts *PromptTools) {
	if prompts != nil {
		// writing_style 写作风格指南（匿名静态，无参数）
		s.AddPrompt(&mcp.Prompt{
			Name:        "writing_style",
			Title:       "写作风格指南",
			Description: "本博客品牌写作风格指南（匿名可读）。写作前注入以保持文风一致。",
		}, prompts.WritingStyle)
	}

	if tools == nil {
		return
	}

	// 单篇已发布文章：blog://posts/{slug}
	s.AddResourceTemplate(&mcp.ResourceTemplate{
		Name:        "post",
		Title:       "已发布文章",
		Description: "按 slug 读取已发布文章的完整 Markdown 源码（含公式 LaTeX 与代码块）。仅已发布；读草稿用 get_post（需 PAT）。",
		MIMEType:    "text/markdown",
		URITemplate: "blog://posts/{slug}",
	}, tools.ReadPost)

	// 已发布文章目录：blog://posts（slug + 标题列表，供发现）
	s.AddResource(&mcp.Resource{
		URI:         "blog://posts",
		Name:        "posts-index",
		Title:       "已发布文章目录",
		Description: "已发布文章目录（slug + 标题列表），用于发现可读文章。无需令牌。",
		MIMEType:    "text/markdown",
	}, tools.ListPosts)

	// 单本已发布书：blog://series/{slug}（完整目录树，各章链向 posts Resource）
	s.AddResourceTemplate(&mcp.ResourceTemplate{
		Name:        "series",
		Title:       "已发布系列书",
		Description: "按 slug 读取书的完整目录树（卷/部/章），各章带 slug 可经 blog://posts/{slug} 读正文。仅已发布的书。",
		MIMEType:    "text/markdown",
		URITemplate: "blog://series/{slug}",
	}, tools.ReadSeries)

	// 已发布书目录：blog://series（与 posts-index 同构，供发现）
	s.AddResource(&mcp.Resource{
		URI:         "blog://series",
		Name:        "series-index",
		Title:       "已发布系列书目录",
		Description: "已发布系列书目录（slug + 书名 + 章数），用于发现可读的书。无需令牌。",
		MIMEType:    "text/markdown",
	}, tools.ListSeries)
}

// NewCommentsServer 构造评论 MCP 服务器（/api/v1/mcp/comments）。
// 评论检索需 comments:read；AI 自署名写入需 comments:write，PAT 持有人为审计 actor。
func NewCommentsServer(tools *CommentTools) *mcp.Server {
	s := mcp.NewServer(CommentsServerMeta, &mcp.ServerOptions{
		Instructions: commentsInstructions,
	})
	registerCommentsTools(s, tools)
	return s
}

func registerCommentsTools(s *mcp.Server, tools *CommentTools) {
	if tools == nil {
		return
	}

	mcp.AddTool(s, &mcp.Tool{
		Name: "search_comments",
		Description: "按关键词检索已审核评论/批注，返回正文 + 所属文章。" +
			"批注带锚点选区原文（读者划中的文字）。找「读者提过某类反馈」时使用。需 comments:read 权限。",
	}, tools.SearchComments)

	mcp.AddTool(s, &mcp.Tool{
		Name: "list_recent_comments",
		Description: "按时间倒序浏览最新已审核评论/批注（无关键词，看最近反馈动态）。" +
			"了解「最近读者有什么反馈」时使用。需 comments:read 权限。",
	}, tools.ListRecentComments)

	mcp.AddTool(s, &mcp.Tool{
		Name: "comment_stats",
		Description: "按文章聚合评论/批注统计，返回全局汇总 + 每篇文章批注密度。" +
			"判断「哪些文章反馈最密集、最该先改进」时使用。需 comments:read 权限。",
	}, tools.CommentStats)

	mcp.AddTool(s, &mcp.Tool{
		Name: "list_annotation_blocks",
		Description: "分页读取已发布文章可批注块的规范文本、块 ID、文本 hash 与 UTF-16 长度。" +
			"只列可创建新锚点的文本块（p/h1–h6/li/blockquote，行内可含代码/链接/行内公式）；" +
			"表格、图片、图注、块公式、图块、代码与可运行块、嵌入卡、折叠摘要不在其中。" +
			"写批注前使用，避免手拼 DOM。传 post_id 或 slug；需 comments:read 或 comments:write 权限。",
	}, tools.ListAnnotationBlocks)

	mcp.AddTool(s, &mcp.Tool{
		Name: "create_comment",
		Description: "在文章底部发表自由评论（无锚点），可用 ai_name 自署名，标记 is_ai=true。" +
			"传 post_id 或 slug。需 comments:write 权限。",
	}, tools.CreateComment)

	mcp.AddTool(s, &mcp.Tool{
		Name: "create_annotation",
		Description: "发表划线批注（选区锚点五元组），可用 ai_name 自署名。" +
			"可传 block_text 自动补齐 block_id/block_text_hash。锚点按当前正文验收：仅指向" +
			"list_annotation_blocks 列出的文本块；表格/图片/公式块/图块/代码块/嵌入卡/折叠摘要" +
			"与同名重复块都会被拒。回复批注传 parent_id 即可继承锚点，不需选区参数。需 comments:write 权限。",
	}, tools.CreateAnnotation)

	mcp.AddTool(s, &mcp.Tool{
		Name: "create_block_comment",
		Description: "发表段评（整块锚点：覆盖段落全文）。传入段落纯文本 block_text，" +
			"服务端生成全块锚点，可用 ai_name 自署名。需 comments:write 权限。",
	}, tools.CreateBlockComment)
}

// NewResumesServer 构造简历域 MCP 服务器（/api/v1/mcp/resumes），注册 5 个工作稿工具与 1 个 JD 润色 Prompt。
// 仅读写 PAT 持有人本人的工作稿，不暴露发布、公开开关或私密短链接口。
func NewResumesServer(tools *ResumeTools) *mcp.Server {
	s := mcp.NewServer(ResumesServerMeta, &mcp.ServerOptions{
		Instructions: resumesInstructions,
	})
	RegisterResumesTools(s, tools)
	return s
}

// StreamableHandler 构造 streamable-HTTP handler，挂到 chi 路由上。
//
// 单实例 server 服务所有请求（PAT 鉴权由外层 auth.RequireBearerToken 中间件 +
// handler 内部的 scope 门禁共同完成，不依赖 per-request server）。
func StreamableHandler(s *mcp.Server) http.Handler {
	return mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return s }, nil)
}
