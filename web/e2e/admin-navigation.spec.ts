import { type BrowserContext, expect, test } from "@playwright/test";
import { loadClient } from "./client";
import { authenticated, openClientPage } from "./support";

async function operator(context: BrowserContext, permissions: string[]) {
	await loadClient(context);
	await authenticated(context, permissions);
}

test("桌面分区预览不换页，进入写作临时让出空间，后退恢复原书签与焦点", async ({
	context,
	page,
}) => {
	await operator(context, ["*"]);
	await openClientPage(page, "/admin/logs?scope=old#events");
	const rail = page.getByRole("navigation", { name: "后台分区" });
	const original = page.url();
	await expect(page.getByRole("heading", { level: 1, name: "操作日志" })).toBeVisible();
	await rail.getByRole("button", { name: "概览" }).click();
	await expect(page.getByRole("heading", { name: "今天" })).toBeVisible();
	await expect(page).toHaveURL(original);
	await rail.getByRole("button", { name: "内容" }).click();
	const content = page.getByRole("region", { name: "内容分区", exact: true });
	await content.locator("summary").filter({ hasText: "文章" }).click();
	await content.getByRole("link", { name: "新建文章" }).click();
	await expect(page.getByRole("heading", { level: 1, name: "新建文章" })).toBeFocused();
	await expect(content).toHaveCount(0);
	await rail.getByRole("button", { name: "展开侧边栏" }).click();
	await expect(content).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(original);
	await expect(page.getByRole("heading", { level: 1, name: "操作日志" })).toBeFocused();
	await expect(page.getByRole("region", { name: "管理分区", exact: true })).toBeVisible();
	await expect(rail.getByRole("button", { name: "管理" })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
});

test("收起态悬停预览、点击钉住、键盘进入链接，关闭后不展开侧栏", async ({ context, page }) => {
	await operator(context, ["*"]);
	await openClientPage(page, "/admin/logs");
	await page.getByRole("button", { name: "收起侧边栏" }).click();
	const section = page.getByRole("button", { name: "互动", exact: true });
	const flyout = page.getByRole("dialog", { name: "互动分区" });
	await section.hover();
	await expect(flyout).toBeVisible();
	await flyout.getByRole("link", { name: /^评论/ }).hover();
	await expect(flyout).toBeVisible();
	await section.click();
	await page.getByRole("heading", { level: 1 }).hover();
	await expect(section).toHaveAttribute("aria-expanded", "true");
	await page.getByRole("heading", { level: 1 }).click();
	await expect(flyout).not.toBeVisible();
	await section.focus();
	await page.keyboard.press("Enter");
	await page.keyboard.press("Tab");
	await expect(flyout.getByRole("link", { name: /^评论/ })).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(section).toBeFocused();
	await expect(flyout).not.toBeVisible();
	await expect(page.getByRole("button", { name: "展开侧边栏" })).toBeVisible();
});

test("展开侧栏后立即以键盘打开账户，不让延后的回焦关闭菜单", async ({ context, page }) => {
	await operator(context, ["admin:access", "log:view"]);
	await openClientPage(page, "/admin/logs");
	await page.getByRole("button", { name: "收起侧边栏" }).click();
	const expand = page.getByRole("button", { name: "展开侧边栏" });
	await expect(expand).toBeFocused();
	const now = new Date();
	await page.clock.install({ time: now });
	await page.clock.pauseAt(new Date(now.getTime() + 1_000));
	await expand.press("Enter");
	const account = page.getByRole("button", { name: /账户菜单/ });
	await account.press("Enter");
	await page.clock.runFor(500);
	const profile = page
		.getByRole("dialog", { name: "账户菜单" })
		.getByRole("link", { name: "个人资料" });
	await expect(profile).toBeFocused();
	await page.keyboard.press("Escape");
	await page.clock.runFor(500);
	await expect(account).toBeFocused();
});

for (const width of [1280, 390]) {
	test(`只读角色 ${width}px：独立审计入口可由键盘打开，不查询无权资源`, async ({
		page,
		context,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await operator(context, ["admin:access", "log:view", "comment:view"]);
		const forbidden: string[] = [];
		page.on("request", (request) => {
			const path = new URL(request.url()).pathname;
			if (/\/api\/v1\/admin\/(posts|roles|mcp|users|settings|system)(\/|$)/.test(path))
				forbidden.push(path);
		});
		await openClientPage(page, "/admin/comments");
		const rail = page.getByRole("navigation", { name: "后台分区" });
		await expect(rail.getByRole("button", { name: "内容" })).toHaveCount(0);
		await expect(rail.getByRole("button", { name: "资源" })).toHaveCount(0);
		await rail.getByRole("button", { name: "管理" }).focus();
		await page.keyboard.press("Enter");
		const panel = page.getByRole(width < 768 ? "dialog" : "region", {
			name: "管理分区",
			exact: true,
		});
		await expect(panel).toBeVisible();
		await expect(panel.getByText("成员与权限")).toHaveCount(0);
		const system = panel.locator("summary").filter({ hasText: "系统" });
		await system.focus();
		await page.keyboard.press("Enter");
		await page.keyboard.press("Tab");
		const log = panel.getByRole("link", { name: /^操作日志/ });
		await expect(log).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(page.getByRole("heading", { level: 1, name: "操作日志" })).toBeFocused();
		await expect(page.getByRole("button", { name: /^消息/ })).toBeVisible();
		await page.goto("/admin/posts/new");
		await expect(page).toHaveURL(/\/admin\/?$/);
		expect(forbidden).toEqual([]);
	});
}

test("匿名打开旧书签，登录页保留查询串与片段且可正常输入", async ({ page, context }) => {
	await loadClient(context);
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto("/admin/logs?scope=old#events");
	await expect(page.getByRole("button", { name: "登录", exact: true })).toBeVisible();
	expect(new URL(page.url()).searchParams.get("redirect")).toBe("/admin/logs?scope=old#events");
	await page.locator('input[name="identifier"]').fill("reader");
	expect(errors).toEqual([]);
});
