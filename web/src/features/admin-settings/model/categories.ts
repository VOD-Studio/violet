/** 设置分类里的一页；同一分类有多页时在表单上方用页签切换。 */
export interface SettingsCategoryPage {
	to: SettingsPath;
	label: string;
}

/** 左侧分类：一次只展示所选分类的表单。 */
export interface SettingsCategory {
	id: string;
	label: string;
	/** 进入分类所需的权限，满足其一即可。 */
	permissions: readonly string[];
	pages: readonly [SettingsCategoryPage, ...SettingsCategoryPage[]];
}

export type SettingsPath =
	| "/admin/settings/general"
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
 * 设置分类与现有子路由的对应；实时状态与 MCP 接入沿用各自页面和权限，只在这里多一个入口。
 * 季节装饰是读者本机偏好，不在这里设成全站策略；「季节与装饰」只管全站背景「窗」。
 */
export const SETTINGS_CATEGORIES: readonly SettingsCategory[] = [
	{
		id: "basic",
		label: "基础",
		permissions: SETTINGS,
		pages: [
			{ to: "/admin/settings/general", label: "站点" },
			{ to: "/admin/settings/window", label: "季节与装饰" },
		],
	},
	{
		id: "about",
		label: "关于页",
		permissions: SETTINGS,
		pages: [
			{ to: "/admin/settings/profile", label: "博主资料" },
			{ to: "/admin/settings/about", label: "页面区块" },
		],
	},
	{
		id: "auth",
		label: "登录与 GitHub",
		permissions: SETTINGS,
		pages: [
			{ to: "/admin/settings/auth", label: "登录与注册" },
			{ to: "/admin/settings/github", label: "GitHub" },
		],
	},
	{
		id: "ai",
		label: "AI 模型",
		permissions: SETTINGS,
		pages: [{ to: "/admin/settings/llm", label: "AI 模型" }],
	},
	{
		id: "media",
		label: "图片与上传",
		permissions: SETTINGS,
		pages: [
			{ to: "/admin/settings/image", label: "图片与缓存" },
			{ to: "/admin/settings/upload-queue", label: "上传队列" },
		],
	},
	{
		id: "runtime",
		label: "代码运行与限流",
		permissions: SETTINGS,
		pages: [
			{ to: "/admin/settings/code-runner", label: "代码运行器" },
			{ to: "/admin/settings/rate-limit", label: "请求限流" },
		],
	},
	{
		id: "presence",
		label: "实时状态",
		permissions: ["presence:view"],
		pages: [{ to: "/admin/presence", label: "实时状态" }],
	},
	{
		id: "mcp",
		label: "MCP 接入",
		permissions: ["mcp:manage-tokens"],
		pages: [{ to: "/admin/mcp", label: "MCP 接入" }],
	},
];

/** 按路径找所属分类；路径带尾斜杠也能识别。 */
export function findSettingsCategory(pathname: string): SettingsCategory | undefined {
	const path = pathname.replace(/\/+$/, "");
	return SETTINGS_CATEGORIES.find((category) => category.pages.some((page) => page.to === path));
}
