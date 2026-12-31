import type { LucideIcon } from "lucide-react";
import {
	Archive,
	BookHeart,
	BookOpen,
	FileText,
	FolderKanban,
	House,
	Images,
	LayoutGrid,
	Library,
	MessageCircle,
	NotebookText,
	PenTool,
	Rss,
	Sparkles,
	SquareKanban,
	SquarePen,
	Users,
} from "lucide-react";

/** 可跳转的导航目标。 */
export interface NavLink {
	label: string;
	to: string;
	/** 仅精确路径命中；省略时前缀命中（`/blog` 同时命中 `/blog/$slug`）。 */
	exact?: boolean;
	icon: LucideIcon;
	description: string;
}

/**
 * 顶层导航项。
 *
 * 带 `to` 时本身可跳转；带 `children` 时悬停展开二级菜单；两者都缺省的项没有意义。
 * 无 `to` 仅有 `children` 的是纯分组，点击不跳转。
 */
export interface NavItem extends Omit<NavLink, "to"> {
	to?: string;
	children?: NavLink[];
	/** 仅登录后显示；可见性由 `getNavItems` 统一过滤，调用方不要自行判断。 */
	requiresAuth?: boolean;
}

/** 当前路径命中的导航位置：顶层项，及其下实际命中的目标（顶层项自身或某个二级项）。 */
export interface ActiveNav {
	item: NavItem;
	link: NavLink;
}

export const NAV_ITEMS: NavItem[] = [
	{
		label: "首页",
		to: "/",
		exact: true,
		icon: House,
		description: "返回站点首页",
	},
	{
		label: "博客",
		to: "/blog",
		icon: Rss,
		description: "阅读最新文章",
		children: [
			{
				label: "文章",
				to: "/blog",
				icon: FileText,
				description: "按发布时间阅读最新文章",
			},
			{
				label: "系列",
				to: "/blog/series",
				icon: Library,
				description: "按专题连续阅读",
			},
			{
				label: "归档",
				to: "/blog/archive",
				exact: true,
				icon: Archive,
				description: "按时间查找文章",
			},
		],
	},
	{
		label: "手记",
		to: "/notes",
		icon: NotebookText,
		description: "浏览个人笔记与莫芙日记",
		children: [
			{
				label: "笔记",
				to: "/notes",
				icon: NotebookText,
				description: "随记、主题笔记、踩坑与笔记本",
			},
			{
				label: "莫芙日记",
				to: "/diary",
				icon: BookHeart,
				description: "MofuBot 每日自动写下的公开日记",
			},
		],
	},
	{
		label: "推文",
		to: "/tweets",
		icon: Sparkles,
		description: "查看短内容动态",
	},
	{
		label: "聊天",
		to: "/chat",
		icon: MessageCircle,
		description: "进入站内聊天室",
		requiresAuth: true,
	},
	{
		label: "更多",
		icon: LayoutGrid,
		description: "项目、图集与其他页面",
		children: [
			{
				label: "项目",
				to: "/projects",
				icon: FolderKanban,
				description: "查看开源与实验项目",
			},
			{
				label: "图集",
				to: "/galleries",
				icon: Images,
				description: "浏览已经发布的视觉作品",
			},
			{
				label: "友链",
				to: "/friends",
				icon: Users,
				description: "访问朋友们的站点",
			},
			{
				label: "关于",
				to: "/about",
				icon: BookOpen,
				description: "了解作者与本站",
			},
			{
				label: "编辑器手册",
				to: "/projects/violet/docs/editor",
				icon: SquarePen,
				description: "查阅文章编辑器语法与功能手册",
			},
			{
				label: "看板",
				to: "/projects/kanban/docs",
				icon: SquareKanban,
				description: "试玩 @violetjs/kanban 并查阅安装与 API",
			},
			{
				label: "手绘",
				to: "/projects/inkline/docs",
				icon: PenTool,
				description: "试玩 @violetjs/inkline 并导出 GIF 与 WebM 动画",
			},
		],
	},
];

/**
 * 按登录态得到可见的导航项。
 *
 * `authenticated` 必须取 SSR 已知的登录态（根路由 context），而不是客户端才到达的用户数据，
 * 否则首帧与水合结果不一致。
 */
export function getNavItems({ authenticated }: { authenticated: boolean }): NavItem[] {
	return NAV_ITEMS.filter((item) => authenticated || !item.requiresAuth);
}

/**
 * 解析当前路径命中的导航位置。
 *
 * @param href - 当前站内地址，可包含查询参数与锚点
 * @remarks 优先最长目标，等长时二级项优先；筛选和分页参数不影响视图归属。
 */
export function resolveActiveNav(href: string, items: NavItem[] = NAV_ITEMS): ActiveNav | null {
	const pathname = new URL(href, "https://navigation.invalid").pathname;
	let best: ActiveNav | null = null;
	const consider = (item: NavItem, link: NavLink) => {
		if (pathname !== link.to && (link.exact || !pathname.startsWith(`${link.to}/`))) return;
		if (best === null || link.to.length >= best.link.to.length) best = { item, link };
	};
	for (const item of items) {
		// 顶层项先于其二级项登记，等长时由二级项覆盖
		if (item.to !== undefined) consider(item, item as NavLink);
		for (const child of item.children ?? []) consider(item, child);
	}
	return best;
}

/** 展开为可跳转目标的扁平列表（按 `to` 去重，保留首次出现的项）。 */
export function flattenNavLinks(items: NavItem[] = NAV_ITEMS): NavLink[] {
	const seen = new Set<string>();
	const links: NavLink[] = [];
	for (const item of items) {
		for (const link of [
			...(item.children ?? []),
			...(item.to !== undefined ? [item as NavLink] : []),
		]) {
			if (seen.has(link.to)) continue;
			seen.add(link.to);
			links.push(link);
		}
	}
	return links;
}
