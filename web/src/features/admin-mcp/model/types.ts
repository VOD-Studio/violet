/** PAT 可选 scope */
export const PAT_SCOPES = [
	"posts:read",
	"posts:write",
	"posts:publish",
	"posts:scrape",
	"subscriptions:read",
	"subscriptions:write",
	"comments:read",
	"comments:write",
	"notes:read",
	"notes:write",
	"notes:publish",
	"roadmap:read",
	"roadmap:write",
	"resumes:read",
	"resumes:write",
	"usage:write",
] as const;
export type PATScope = (typeof PAT_SCOPES)[number];

/** PAT 过期：YYYY-MM-DD 或 "never"；仅创建时空串表示默认 90 天。 */
export type PATExpiry = string;

/** MCP server 规格，新增 server 在此追加即可 */
export interface MCPServerSpec {
	/** mcpServers 配置里的 key */
	key: string;
	/** 显示名 */
	label: string;
	/** 后端端点路径 */
	endpoint: string;
	/** 能力描述 */
	description: string;
	/** 该 server 涉及的 scope；匿名 server 为 [] */
	scopes: string[];
	/** 匿名可读：不进 PAT 对话框、配置不带 Authorization、任何 scope 上下文均可见 */
	anonymous?: boolean;
}

export const MCP_SERVERS: MCPServerSpec[] = [
	{
		key: "violet-posts",
		label: "文章",
		endpoint: "/api/v1/mcp",
		description: "文章读写 + 检索 tool",
		scopes: ["posts:read", "posts:write", "posts:publish"],
	},
	{
		key: "violet-scraper",
		label: "抓取",
		endpoint: "/api/v1/mcp/scraper",
		description: "scrape_url + 7 个订阅 tool",
		scopes: ["posts:scrape", "subscriptions:read", "subscriptions:write"],
	},
	{
		key: "violet-reader",
		label: "公开阅读",
		endpoint: "/api/v1/mcp/reader",
		description: "已发布文章 Resources + 写作风格 Prompts，匿名只读",
		scopes: [],
		anonymous: true,
	},
	{
		key: "violet-comments",
		label: "评论",
		endpoint: "/api/v1/mcp/comments",
		description: "评论/批注检索与发表（自由评论、划线批注、段评）",
		scopes: ["comments:read", "comments:write"],
	},
	{
		key: "violet-notes",
		label: "笔记",
		endpoint: "/api/v1/mcp/notes",
		description: "AI 会话沉淀笔记写入 tool（create/update/list/get/delete）",
		scopes: ["notes:read", "notes:write", "notes:publish"],
	},
	{
		key: "violet-roadmap",
		label: "路线图",
		endpoint: "/api/v1/mcp/roadmap",
		description:
			"项目路线图读写 tool（条目、阶段、关系，可批量创建；写入还需账号有项目更新权限）",
		scopes: ["roadmap:read", "roadmap:write"],
	},
	{
		key: "violet-resumes",
		label: "简历",
		endpoint: "/api/v1/mcp/resumes",
		description:
			"个人简历工作稿读取、新建、历史快照查询、JD 润色 Prompt 与乐观锁写回（绝不直发）",
		scopes: ["resumes:read", "resumes:write"],
	},
];

/** serversForScopes - 按 PAT scope 推导可见的 MCP server：匿名 server 恒可见，
 * scope 命中任一即包含。匿名 reader 恒并入是为了让用户主路径（创建 PAT → 复制配置）
 * 也能看到公开通道，否则 reader 只在初始占位态出现，推广落空。 */
export function serversForScopes(scopes: readonly string[]): MCPServerSpec[] {
	const set = new Set(scopes);
	return MCP_SERVERS.filter((s) => s.anonymous || s.scopes.some((sc) => set.has(sc)));
}

/** PAT 读模型 */
export interface PATDTO {
	id: string;
	name: string;
	scopes: PATScope[];
	/** RFC3339，空表示永不过期 */
	expires_at?: string;
	/** RFC3339，空表示从未使用 */
	last_used_at?: string;
	created_at: string;
	/** 未返回或为 null 时沿用开启交互的默认行为。 */
	interactive?: boolean | null;
	/** 明文 token，仅创建与查看凭据响应返回 */
	token?: string;
	/** 当前能否在后台按需回看明文；false 表示历史未加密令牌、未配 API_TOKEN_KEY 或密钥已变更 */
	token_viewable: boolean;
}

/** 创建 PAT 请求 */
export interface CreatePATRequest {
	name: string;
	scopes: PATScope[];
	expires_at: string;
	/** MCP 交互偏好：true/省略=冲突返回候选由 agent 转述；false=一路到底按推荐项自动决策 */
	interactive?: boolean;
}

/** 仅发送需要修改的字段；省略有效期时精确保留原过期时间。 */
export interface UpdatePATRequest {
	name?: string;
	scopes?: PATScope[];
	expires_at?: string;
	interactive?: boolean;
}
