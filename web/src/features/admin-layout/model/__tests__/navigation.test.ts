// @vitest-environment node

import { describe, expect, it } from "vitest";
import { type AdminNavEntry, getAdminSections, resolveAdminPage } from "../navigation";

function destinations(entries: readonly AdminNavEntry[]): string[] {
	return entries.flatMap((entry) =>
		entry.children ? destinations(entry.children) : entry.to ? [entry.to] : [],
	);
}

describe("后台栏目权限", () => {
	it("仅后台访问权保留概览，没有后台访问权不发栏目", () => {
		expect(getAdminSections([])).toEqual([]);
		expect(getAdminSections(["media:view"])).toEqual([]);
		expect(getAdminSections(["admin:access"]).map(({ id }) => id)).toEqual(["overview"]);
	});

	it.each([
		["post:view", ["/admin/posts"]],
		["post:create", ["/admin/posts/new"]],
		["series:view", ["/admin/series"]],
		["user:view", ["/admin/users"]],
		["role:view", ["/admin/roles", "/admin/permissions"]],
		["user:update-role", []],
		["persona:view", ["/admin/personas"]],
		["log:view", ["/admin/system"]],
		["presence:view", ["/admin/presence"]],
		["mcp:manage-tokens", ["/admin/mcp"]],
		["system:view", ["/admin/system"]],
		["system:manage", ["/admin/system"]],
		["customemoji:manage", ["/admin/emojis"]],
		["emoji:view", ["/admin/emojis"]],
		["media:upload", []],
	] as const)("只持 %s 时不继承同组兄弟入口", (permission, paths) => {
		const sections = getAdminSections(["admin:access", permission]);
		expect(sections.flatMap(({ entries }) => destinations(entries))).toEqual(paths);
	});

	it("系统只占一个入口，只有日志权限也落在系统页", () => {
		const sections = getAdminSections(["admin:access", "log:view"]);
		expect(sections.map(({ id }) => id)).toEqual(["overview", "management"]);
		const [system] = sections[1].entries;
		expect(system.label).toBe("系统");
		expect(system.to).toBe("/admin/system");
		expect(system.children).toBeUndefined();
		expect(system.paths).toEqual(["/admin/system", "/admin/logs"]);
	});

	it("实时状态与 MCP 接入从「设置」进入，侧栏不再单列", () => {
		const management = getAdminSections(["*"]).find(({ id }) => id === "management");
		const labels = management?.entries.map((entry) => entry.label);
		expect(labels).toEqual(["人设与简历", "聊天", "成员与权限", "设置", "系统"]);
		const settings = management?.entries.find((entry) => entry.label === "设置");
		expect(settings?.paths).toEqual(expect.arrayContaining(["/admin/presence", "/admin/mcp"]));
		const presenceOnly = getAdminSections(["admin:access", "presence:view"]).find(
			({ id }) => id === "management",
		);
		expect(presenceOnly?.entries.map((entry) => [entry.label, entry.to])).toEqual([
			["设置", "/admin/presence"],
		]);
	});

	it("通配符保留五个分区及有权页面，推文管理在内容分区", () => {
		const sections = getAdminSections(["*"]);
		expect(sections.map(({ label }) => label)).toEqual([
			"概览",
			"内容",
			"互动",
			"资源",
			"管理",
		]);
		for (const section of sections) {
			for (const to of destinations(section.entries)) {
				expect(to).not.toContain("$");
				expect(resolveAdminPage(to)?.section).toBe(section.id);
			}
		}
		const content = sections.find(({ id }) => id === "content");
		expect(destinations(content?.entries ?? [])).toContain("/admin/tweets");
	});
});

describe("后台书签解析", () => {
	it.each([
		["/admin/", "overview", "概览", "admin:access", false],
		["/admin/posts/new", "content", "新建文章", "post:create", true],
		["/admin/posts/123/", "content", "编辑文章", "post:view", true],
		["/admin/posts", "content", "文章", "post:view", false],
		["/admin/series/123", "content", "系列详情", "series:view", false],
		["/admin/notes", "content", "手记", "note:view", false],
		["/admin/notes/new", "content", "新建笔记", "note:manage", false],
		["/admin/notes/123", "content", "编辑笔记", "note:view", false],
		["/admin/galleries/123", "content", "图集工作稿", "gallery:view", false],
		["/admin/tweets", "content", "推文", "tweet:view", false],
		["/admin/media", "resources", "素材管理", "media:view", false],
		["/admin/personas/123", "management", "人设档案详情", "persona:view", false],
		["/admin/roles", "management", "成员与权限", "role:view", false],
		["/admin/users", "management", "成员与权限", "user:view", false],
		["/admin/chat-channels", "management", "频道", "chat:channel-manage", false],
		["/admin/mofubot", "management", "灵伴", "settings:view", false],
		["/admin/chat-badges", "management", "徽章", "chat:manage", false],
		["/admin/permissions", "management", "权限定义", "role:view", false],
		["/admin/logs", "management", "系统 · 操作日志", "log:view", false],
		["/admin/draw", "interaction", "抽签管理", "settings:view", false],
	] as const)("%s 对应自己的标题、权限与编辑器布局", (path, section, title, permission, editor) => {
		expect(resolveAdminPage(path)).toEqual({
			section,
			title,
			permissions: [permission],
			editor,
		});
	});

	it("设置书签进入各自分类，标题带分类名", () => {
		for (const [slug, title] of Object.entries({
			general: "设置 · 站点信息",
			content: "设置 · 内容与评论",
			profile: "设置 · 关于页",
			about: "设置 · 关于页",
			auth: "设置 · 登录与注册",
			github: "设置 · GitHub 同步",
			llm: "设置 · AI 模型",
			image: "设置 · 图片与上传",
			"upload-queue": "设置 · 图片与上传",
			"code-runner": "设置 · 代码运行",
			"rate-limit": "设置 · 请求限流",
		})) {
			expect(resolveAdminPage(`/admin/settings/${slug}`)).toMatchObject({
				section: "management",
				title,
			});
		}
		expect(resolveAdminPage("/admin/presence")?.title).toBe("设置 · 站长此刻");
	});

	it("设置在侧栏只占一个入口", () => {
		const management = getAdminSections(["admin:access", "settings:view"]).find(
			({ id }) => id === "management",
		);
		expect(management?.entries.map((entry) => [entry.label, entry.to])).toEqual([
			["聊天", undefined],
			["设置", "/admin/settings"],
		]);
	});

	it.each([
		"/admin/posts-old",
		"/admin/posts/123/edit",
		"/admin/postscript/123",
		"/admin/media/123",
		"/admin/settings/image-cache",
		"/admin/settings/auth/future",
		"/admin/tweets/123",
		"/administrator",
	])("不把未知书签 %s 误判为已上线页面", (path) => {
		expect(resolveAdminPage(path)).toBeUndefined();
	});
});
