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

/** 统一 MCP 入口下的业务权限模块，用于令牌表单分组与令牌列表能力标签。 */
export interface MCPModuleSpec {
	key: string;
	label: string;
	description: string;
	scopes: PATScope[];
}

export const MCP_MODULES: MCPModuleSpec[] = [
	{
		key: "posts",
		label: "文章",
		description: "文章读写、检索、标签、配图与系列书",
		scopes: ["posts:read", "posts:write", "posts:publish"],
	},
	{
		key: "scraper",
		label: "抓取",
		description: "外站抓取 scrape_url 与 RSS 订阅管理",
		scopes: ["posts:scrape", "subscriptions:read", "subscriptions:write"],
	},
	{
		key: "comments",
		label: "评论",
		description: "评论/批注检索与发表（自由评论、划线批注、段评）",
		scopes: ["comments:read", "comments:write"],
	},
	{
		key: "notes",
		label: "笔记",
		description: "AI 会话沉淀笔记读写（create/update/list/get/delete）",
		scopes: ["notes:read", "notes:write", "notes:publish"],
	},
	{
		key: "roadmap",
		label: "路线图",
		description: "项目路线图读写（条目、阶段、关系；写入还需项目更新权限）",
		scopes: ["roadmap:read", "roadmap:write"],
	},
	{
		key: "resumes",
		label: "简历",
		description: "个人简历工作稿读写、历史快照与 JD 润色（绝不直发）",
		scopes: ["resumes:read", "resumes:write"],
	},
];

/** MCP server 接入端点规格。 */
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
	/** 匿名可读：配置不带 Authorization，任何 scope 上下文均可见 */
	anonymous?: boolean;
}

export const MCP_SERVERS: MCPServerSpec[] = [
	{
		key: "violet",
		label: "Violet",
		endpoint: "/api/v1/mcp",
		description: "统一入口，按令牌权限自动开放对应模块工具与公开文章阅读",
		scopes: MCP_MODULES.flatMap((m) => m.scopes),
	},
	{
		key: "violet-reader",
		label: "公开阅读",
		endpoint: "/api/v1/mcp/reader",
		description: "已发布文章 Resources + 写作风格 Prompts，匿名只读",
		scopes: [],
		anonymous: true,
	},
];

/**
 * 按令牌权限推导该令牌解锁的业务模块，用于表格标签与接入说明。
 */
export function modulesForScopes(scopes: readonly string[]): MCPModuleSpec[] {
	const set = new Set(scopes);
	return MCP_MODULES.filter((m) => m.scopes.some((sc) => set.has(sc)));
}

/**
 * 按 PAT scope 推导可选 MCP 端点：有任意 MCP scope 时提供统一入口，匿名公开通道始终可选。
 */
export function serversForScopes(scopes: readonly string[]): MCPServerSpec[] {
	const set = new Set(scopes);
	return MCP_SERVERS.filter((s) => s.anonymous || s.scopes.some((sc) => set.has(sc)));
}

/**
 * 接入面板默认勾选的端点集合：统一入口已包含公开阅读资源，有鉴权入口时默认只选统一入口（一条配置）。
 */
export function defaultEnabledServerKeys(available: readonly MCPServerSpec[]): Set<string> {
	const authed = available.filter((s) => !s.anonymous);
	return new Set((authed.length > 0 ? authed : available).map((s) => s.key));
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
