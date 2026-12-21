/** 设置分类：一类一页，左侧按组列出。 */
export interface SettingsCategory {
	id: string;
	label: string;
	/** 所属的组，左侧分类列按组加小标题。 */
	group: SettingsGroupId;
	/** 进入分类所需的权限，满足其一即可。 */
	permissions: readonly string[];
	to: SettingsPath;
	/** 并进这一类的旧地址，打开时会跳到 `to`；左侧高亮也认它们。 */
	aliases?: readonly SettingsPath[];
	/** 搜索设置项时也认的词：这一类里各项的名字 */
	keywords: readonly string[];
}

export type SettingsGroupId = "site" | "access" | "runtime";

export const SETTINGS_GROUPS: readonly { id: SettingsGroupId; label: string }[] = [
	{ id: "site", label: "站点" },
	{ id: "access", label: "账号与接入" },
	{ id: "runtime", label: "运行参数" },
];

export type SettingsPath =
	| "/admin/settings/general"
	| "/admin/settings/content"
	| "/admin/settings/window"
	| "/admin/settings/profile"
	| "/admin/settings/about"
	| "/admin/settings/auth"
	| "/admin/settings/github"
	| "/admin/settings/llm"
	| "/admin/settings/image"
	| "/admin/settings/upload-queue"
	| "/admin/settings/code-runner"
	| "/admin/settings/rate-limit"
	| "/admin/presence"
	| "/admin/mcp";

const SETTINGS = ["settings:view"] as const;

/**
 * 设置的三组十二类，按「Violet · 后台设置与系统 重设计」画板：一类一页，分类里不再分页签。
 * 站长此刻（原「实时状态」）与 MCP 接入沿用各自页面和权限，只在这里多一个入口。
 * 「窗」只管全站背景那扇窗；季节装饰是读者本机偏好，不在这里设成全站策略。
 */
export const SETTINGS_CATEGORIES: readonly SettingsCategory[] = [
	{
		id: "site",
		label: "站点信息",
		group: "site",
		permissions: SETTINGS,
		to: "/admin/settings/general",
		keywords: ["站点名称", "站点", "URL", "页脚", "备案", "ICP", "公安"],
	},
	{
		id: "content",
		label: "内容与评论",
		group: "site",
		permissions: SETTINGS,
		to: "/admin/settings/content",
		keywords: ["文章列表", "每页", "足迹", "评论", "审核", "表情", "浏览量", "概览"],
	},
	{
		id: "window",
		label: "窗",
		group: "site",
		permissions: SETTINGS,
		to: "/admin/settings/window",
		keywords: ["城市", "天气", "窗外", "照片", "背景"],
	},
	{
		id: "about",
		label: "关于页",
		group: "site",
		permissions: SETTINGS,
		to: "/admin/settings/profile",
		keywords: [
			"博主",
			"资料",
			"头像",
			"标语",
			"简介",
			"所在地",
			"接活",
			"擅长",
			"在学",
			"兴趣",
			"联系方式",
			"区块",
			"顺序",
		],
		aliases: ["/admin/settings/about"],
	},
	{
		id: "auth",
		label: "登录与注册",
		group: "access",
		permissions: SETTINGS,
		to: "/admin/settings/auth",
		keywords: ["注册", "邀请", "第三方登录", "OAuth", "Google", "GitHub", "回调"],
	},
	{
		id: "github",
		label: "GitHub 同步",
		group: "access",
		permissions: SETTINGS,
		to: "/admin/settings/github",
		keywords: ["用户名", "Token", "更新日志", "仓库", "进展"],
	},
	{
		id: "ai",
		label: "AI 模型",
		group: "access",
		permissions: SETTINGS,
		to: "/admin/settings/llm",
		keywords: ["模型", "API", "Key", "Base", "URL", "协议", "OpenAI", "Anthropic"],
	},
	{
		id: "presence",
		label: "站长此刻",
		group: "access",
		permissions: ["presence:view"],
		to: "/admin/presence",
		keywords: ["Nowbeam", "上报", "设备", "凭证", "在听", "在用"],
	},
	{
		id: "mcp",
		label: "MCP 接入",
		group: "access",
		permissions: ["mcp:manage-tokens"],
		to: "/admin/mcp",
		keywords: ["令牌", "token", "客户端", "Claude", "Code", "Cursor", "接入"],
	},
	{
		id: "media",
		label: "图片与上传",
		group: "runtime",
		permissions: SETTINGS,
		to: "/admin/settings/image",
		keywords: ["缩略图", "WebP", "质量", "缓存", "编码", "上传队列", "并发"],
		aliases: ["/admin/settings/upload-queue"],
	},
	{
		id: "runner",
		label: "代码运行",
		group: "runtime",
		permissions: SETTINGS,
		to: "/admin/settings/code-runner",
		keywords: ["沙箱", "联网", "语言", "CPU", "内存", "超时", "并发"],
	},
	{
		id: "rate",
		label: "请求限流",
		group: "runtime",
		permissions: SETTINGS,
		to: "/admin/settings/rate-limit",
		keywords: ["限流", "窗口", "突发", "配额", "Redis"],
	},
];

/** 按路径找所属分类；路径带尾斜杠、旧地址都能识别。 */
export function findSettingsCategory(pathname: string): SettingsCategory | undefined {
	const path = pathname.replace(/\/+$/, "");
	return SETTINGS_CATEGORIES.find(
		(category) => category.to === path || category.aliases?.includes(path as SettingsPath),
	);
}

/** 搜索设置项：分类名或其中各项的名字包含查询词（不分大小写）即算命中；空查询全部命中。 */
export function matchesSettingsQuery(category: SettingsCategory, query: string): boolean {
	const q = query.trim().toLowerCase();
	if (!q) return true;
	return [category.label, ...category.keywords].some((word) => word.toLowerCase().includes(q));
}
