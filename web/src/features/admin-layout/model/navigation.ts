import type { AdminSectionId } from "@entities/admin-stats/model/navigation";
import {
	Activity,
	BadgeCheck,
	BookOpenText,
	Bot,
	ContactRound,
	Droplets,
	Feather,
	FileText,
	FolderKanban,
	FolderOpen,
	GalleryHorizontalEnd,
	Hash,
	Images,
	LayoutDashboard,
	Link2,
	type LucideIcon,
	Megaphone,
	MessageCircle,
	MessageSquare,
	MessagesSquare,
	Music,
	NotebookPen,
	Rss,
	Settings2,
	Shield,
	ShieldAlert,
	SlidersHorizontal,
	Smile,
	Sparkles,
	Tag,
	Users,
} from "lucide-react";

/** 叶栏目链接到页面；组合栏目只包含当前用户有权访问的子项。 */
export interface AdminNavEntry {
	label: string;
	icon: LucideIcon;
	to?: string;
	/** 属于这个栏目的全部页面地址（不含详情），侧栏据此判断当前栏目。 */
	paths?: readonly string[];
	children?: readonly AdminNavEntry[];
}

/** 概览的专用面板不重复列出概览链接。 */
export interface AdminNavSection {
	id: AdminSectionId;
	label: string;
	icon: LucideIcon;
	entries: readonly AdminNavEntry[];
}

/** 页面入口所需的权限满足其一即可；写入、发布等操作仍由页面和 API 单独鉴权。 */
export interface AdminPage {
	section: AdminSectionId;
	title: string;
	/** 文章写作路由默认收起栏目面板。 */
	editor: boolean;
	permissions: readonly string[];
}

type PageSpec = Omit<AdminPage, "section"> & { path: string };
type CatalogEntry = Pick<AdminNavEntry, "label" | "icon"> &
	({ pages: readonly [PageSpec, ...PageSpec[]] } | { children: readonly CatalogEntry[] });
type CatalogSection = Omit<AdminNavSection, "entries"> & {
	entries: readonly CatalogEntry[];
	landing?: PageSpec;
};

function page(
	path: string,
	title: string,
	permission: string | string[],
	editor = false,
): PageSpec {
	return {
		path,
		title,
		permissions: typeof permission === "string" ? [permission] : permission,
		editor,
	};
}

// 第一项是栏目目的地；详情、旧书签随所属栏目登记，但不生成没有实体 ID 的链接。
function link(label: string, icon: LucideIcon, ...pages: [PageSpec, ...PageSpec[]]): CatalogEntry {
	return { label, icon, pages };
}

function group(label: string, icon: LucideIcon, ...children: CatalogEntry[]): CatalogEntry {
	return { label, icon, children };
}

const catalog: readonly CatalogSection[] = [
	{
		id: "overview",
		label: "概览",
		icon: LayoutDashboard,
		landing: page("/admin", "概览", "admin:access"),
		entries: [],
	},
	{
		id: "content",
		label: "内容",
		icon: BookOpenText,
		entries: [
			link(
				"文章",
				FileText,
				page("/admin/posts", "文章", "post:view"),
				page("/admin/posts/$id", "编辑文章", "post:view", true),
				page("/admin/posts/new", "新建文章", "post:create", true),
				page("/admin/series", "系列", "series:view"),
				page("/admin/series/$id", "系列详情", "series:view"),
			),
			link(
				"手记",
				NotebookPen,
				page("/admin/notes", "手记", "note:view"),
				page("/admin/notes/$id", "编辑笔记", "note:view"),
				page("/admin/notes/new", "新建笔记", "note:manage"),
			),
			link("推文", Feather, page("/admin/tweets", "推文", "tweet:view")),
			link(
				"图集",
				GalleryHorizontalEnd,
				page("/admin/galleries", "图集管理", "gallery:view"),
				page("/admin/galleries/$id", "图集工作稿", "gallery:view"),
			),
			link("项目", FolderKanban, page("/admin/projects", "项目管理", "project:view")),
			link("标签", Tag, page("/admin/tags", "标签管理", "tag:view")),
			link(
				"转载订阅",
				Rss,
				page("/admin/subscriptions", "RSS 订阅管理", "subscription:manage"),
			),
		],
	},
	{
		id: "interaction",
		label: "互动",
		icon: MessagesSquare,
		entries: [
			link("评论", MessageSquare, page("/admin/comments", "评论", "comment:view")),
			link("友链", Link2, page("/admin/friend-links", "友链管理", "friendlink:view")),
			link("公告", Megaphone, page("/admin/announcements", "公告管理", "announcement:view")),
			link("内容风控", ShieldAlert, page("/admin/moderation", "内容风控", "moderation:view")),
			link("抽签", Sparkles, page("/admin/draw", "抽签管理", "settings:view")),
		],
	},
	{
		id: "resources",
		label: "资源",
		icon: FolderOpen,
		entries: [
			link("素材", Images, page("/admin/media", "素材管理", "media:view")),
			link(
				"表情",
				Smile,
				page("/admin/emojis", "表情管理", ["emoji:view", "customemoji:manage"]),
			),
			link("音乐", Music, page("/admin/music", "音乐管理", "music:view")),
		],
	},
	{
		id: "management",
		label: "管理",
		icon: SlidersHorizontal,
		entries: [
			group(
				"人设与简历",
				ContactRound,
				link(
					"人设",
					ContactRound,
					page("/admin/personas", "人设", "persona:view"),
					page("/admin/personas/$id", "人设档案详情", "persona:view"),
				),
				link("简历治理", FileText, page("/admin/resumes", "简历治理", "resume:view")),
			),
			group(
				"聊天",
				MessageCircle,
				link("频道", Hash, page("/admin/chat-channels", "频道", "chat:channel-manage")),
				link(
					"跨站",
					Droplets,
					page("/admin/chat-federation", "跨站", "chat:federation-view"),
				),
				link("灵伴", Bot, page("/admin/mofubot", "灵伴", "settings:view")),
				link("徽章", BadgeCheck, page("/admin/chat-badges", "徽章", "chat:manage")),
			),
			group(
				"成员与权限",
				Users,
				// 用户清单与角色授权在同一页用页签切换；权限定义（新增、改名权限点）单独入口。
				link(
					"用户与角色",
					Users,
					page("/admin/users", "成员与权限", "user:view"),
					page("/admin/roles", "成员与权限", "role:view"),
				),
				link("权限定义", Shield, page("/admin/permissions", "权限定义", "role:view")),
			),
			// 设置只占一个入口，页内左侧按三组列出十一类；各子路由各自登记标题，并进来的旧地址也登记，打开时跳到新页。
			link(
				"设置",
				Settings2,
				page("/admin/settings", "设置", "settings:view"),
				page("/admin/settings/general", "设置 · 站点信息", "settings:view"),
				page("/admin/settings/content", "设置 · 内容与评论", "settings:view"),
				page("/admin/settings/profile", "设置 · 关于页", "settings:view"),
				page("/admin/settings/about", "设置 · 关于页", "settings:view"),
				page("/admin/settings/auth", "设置 · 登录与注册", "settings:view"),
				page("/admin/settings/github", "设置 · GitHub 同步", "settings:view"),
				page("/admin/settings/llm", "设置 · AI 模型", "settings:view"),
				page("/admin/settings/image", "设置 · 图片与上传", "settings:view"),
				page("/admin/settings/upload-queue", "设置 · 图片与上传", "settings:view"),
				page("/admin/settings/code-runner", "设置 · 代码运行", "settings:view"),
				page("/admin/settings/rate-limit", "设置 · 请求限流", "settings:view"),
				// 站长此刻与 MCP 接入是设置里的分类，各自沿用原权限；只有这些权限的账号也能从「设置」进去。
				page("/admin/presence", "设置 · 站长此刻", "presence:view"),
				page("/admin/mcp", "设置 · MCP 接入", "mcp:manage-tokens"),
			),
			// 系统只占一个入口：运行状态、数据库、维护、操作日志都是系统页里的页签。
			link(
				"系统",
				Activity,
				page("/admin/system", "系统", ["system:view", "system:manage", "log:view"]),
				page("/admin/logs", "系统 · 操作日志", "log:view"),
			),
		],
	},
];

function visibleEntries(
	entries: readonly CatalogEntry[],
	grants: ReadonlySet<string>,
): AdminNavEntry[] {
	const visible: AdminNavEntry[] = [];
	for (const entry of entries) {
		const { label, icon } = entry;
		if ("children" in entry) {
			const children = visibleEntries(entry.children, grants);
			if (children.length) visible.push({ label, icon, children });
		} else {
			const destination = entry.pages.find(
				(spec) =>
					!spec.path.includes("$") &&
					(grants.has("*") || spec.permissions.some((code) => grants.has(code))),
			);
			if (destination) {
				const paths = entry.pages
					.map((spec) => spec.path.replace(/\/\$id$/, ""))
					.filter((path) => !path.includes("$"));
				visible.push({ label, icon, to: destination.path, paths });
			}
		}
	}
	return visible;
}

/** 仅返回后台访问者有真实目的地的分区；栏目权限互不继承。 */
export function getAdminSections(permissions: readonly string[]): AdminNavSection[] {
	const grants = new Set(permissions);
	if (!grants.has("*") && !grants.has("admin:access")) return [];
	const sections: AdminNavSection[] = [];
	for (const { id, label, icon, entries, landing } of catalog) {
		const visible = visibleEntries(entries, grants);
		if (landing || visible.length) sections.push({ id, label, icon, entries: visible });
	}
	return sections;
}

const pages = new Map<string, AdminPage>();
function indexPage(section: AdminSectionId, { path, ...metadata }: PageSpec) {
	pages.set(path, { section, ...metadata });
}
function indexEntries(section: AdminSectionId, entries: readonly CatalogEntry[]) {
	for (const entry of entries) {
		if ("children" in entry) indexEntries(section, entry.children);
		else for (const spec of entry.pages) indexPage(section, spec);
	}
}
for (const { id, entries, landing } of catalog) {
	if (landing) indexPage(id, landing);
	indexEntries(id, entries);
}

/** 精确页面优先；详情只匹配完整的单段 ID，不吞同名前缀或额外路径。 */
export function resolveAdminPage(pathname: string): AdminPage | undefined {
	const path = pathname.replace(/\/$/, "");
	return pages.get(path) ?? pages.get(path.replace(/\/[^/]+$/, "/$id"));
}
