import { expect, type Page, test } from "@playwright/test";
import { CONTRACT_IMAGE_PNG, loadClient } from "./client";
import { collectDiagnostics, openClientPage } from "./support";
import { appearanceContext, CONTRACT_ORIGIN } from "./theme-harness";

const VIEWPORTS = [
	{ width: 390, height: 844 },
	{ width: 1440, height: 900 },
];

const fits = (page: Page) =>
	page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const viewport of VIEWPORTS) {
	for (const appearance of ["light", "dark"] as const) {
		test(`首页首帧内容齐全、不横向溢出：${appearance} @ ${viewport.width}`, async ({
			browser,
		}) => {
			const context = await appearanceContext(browser, appearance, { blockScripts: true });
			const page = await context.newPage();
			await page.setViewportSize(viewport);
			await page.goto("/", { waitUntil: "load" });
			await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${appearance}\\b`));
			await expect(page.getByRole("heading", { level: 1 })).toHaveText("壳层契约文章 1");
			const recent = page.getByRole("region", { name: "最近写的" });
			await expect(recent.getByRole("listitem")).toHaveCount(7);
			await expect(recent.getByRole("link", { name: "全部 26 篇" })).toBeVisible();
			await expect(page.getByRole("region", { name: "随口说的" })).toContainText(
				"一条有长图和评论的推文",
			);
			await expect(page.getByRole("region", { name: "缓存接管系列" })).toBeAttached();
			await expect(page.getByRole("region", { name: "图集" })).toContainText("沉浸契约图集");
			await expect(
				page.getByRole("navigation", { name: "页脚" }).getByRole("link", { name: "友链" }),
			).toHaveAttribute("href", "/friends");
			expect(await fits(page)).toBe(true);
			await context.close();
		});
	}
}

test("首页接管后滚到底没有报错，页脚的文章有键盘能走的链接", async ({ page, context }) => {
	await loadClient(context);
	// 契约环境没有外部头像服务
	await context.route("https://ui-avatars.com/**", (route) =>
		route.fulfill({ contentType: "image/png", body: CONTRACT_IMAGE_PNG }),
	);
	const diagnostics = collectDiagnostics(page);
	await page.setViewportSize({ width: 1440, height: 900 });
	await openClientPage(page, "/");
	await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
	await expect(
		page
			.getByRole("navigation", { name: "水里的文章" })
			.getByRole("link", { name: "契约样例文章 1" }),
	).toHaveAttribute("href", "/blog/contract-post-1");
	expect(await fits(page)).toBe(true);
	expect(diagnostics).toEqual([]);
});

test("首页顶栏搜索：⌘K 打开，上下键选，Esc 收起并把焦点还给按钮", async ({ page, context }) => {
	await loadClient(context);
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.emulateMedia({ reducedMotion: "reduce" });
	await openClientPage(page, "/");
	const bar = page.locator("header").first();
	const input = bar.getByRole("textbox", { name: "搜索文章、推文和图集" });
	const opener = bar.getByRole("button", { name: "搜索", exact: true });

	const suggested = page.waitForRequest((request) => {
		const url = new URL(request.url());
		// 首页自己取的是 12 篇，这里只认搜索框的 5 篇
		return url.pathname === "/api/v1/posts" && url.search === "?limit=5&sort=latest";
	});
	await expect(async () => {
		await page.keyboard.press("ControlOrMeta+k");
		await expect(input).toBeFocused({ timeout: 1_000 });
	}).toPass();
	await expect(page.getByRole("dialog")).toHaveCount(0);
	const results = page.getByRole("region", { name: "搜索结果" });
	await expect(results.getByRole("heading", { name: "最近的文章" })).toBeVisible();
	await suggested;
	await input.fill("契约");
	await expect(results.getByRole("heading", { name: "文章", exact: true })).toBeVisible();
	await expect(results.getByRole("link", { name: "沉浸契约图集" })).toBeVisible();
	await input.fill("没有这个词");
	await expect(results.getByRole("status")).toContainText("没找到“没有这个词”");

	await page.keyboard.press("Escape");
	await expect(opener).toBeFocused();
	await expect(results).toHaveCount(0);

	await opener.click();
	await input.fill("分页契约文章 9");
	const found = results.getByRole("link", { name: /^分页契约文章 9/ });
	await expect(found).toHaveCount(1);
	await page.keyboard.press("ArrowDown");
	await expect(found).toBeFocused();
	await page.keyboard.press("ArrowUp");
	await expect(input).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/\/blog\/contract-post-9$/);
});

test("首页顶栏：游客看得到登录，登录后有自己的面板和消息", async ({ page, context }) => {
	await loadClient(context);
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.emulateMedia({ reducedMotion: "reduce" });
	await openClientPage(page, "/");
	const bar = page.locator("header").first();
	await expect(bar.getByRole("link", { name: "登录", exact: true })).toBeVisible();
	await expect(bar.getByRole("button", { name: /^我的/ })).toHaveCount(0);

	await context.addCookies([{ name: "contract_admin", value: "1", url: CONTRACT_ORIGIN }]);
	await page.route("**/api/v1/notifications/unread-count", (route) =>
		route.fulfill({ json: { data: { unread_count: 3 } } }),
	);
	await page.route("**/api/v1/chat/unread-count", (route) =>
		route.fulfill({ json: { data: { unread_count: 0, unread_mention_count: 0 } } }),
	);
	await openClientPage(page, "/");
	const mine = bar.getByRole("button", { name: "我的，3 条未读" });
	await mine.click();
	const panel = page.getByRole("region", { name: "我的" });
	await expect(panel.getByRole("link", { name: "个人中心" })).toHaveAttribute(
		"href",
		"/settings",
	);
	await expect(panel.getByRole("link", { name: "后台管理" })).toHaveAttribute("href", "/admin");
	await panel.getByRole("button", { name: /^消息/ }).click();
	await expect(page.getByRole("region", { name: "消息" }).getByRole("tab")).toHaveCount(2);
	await page.mouse.click(300, 800);
	await expect(mine).toHaveAttribute("aria-expanded", "false");
});

test("首页窄屏菜单收齐主导航、账号和更多，点一项就收起", async ({ page, context }) => {
	await loadClient(context);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.emulateMedia({ reducedMotion: "reduce" });
	await openClientPage(page, "/");
	const menu = page.locator("header").first().getByRole("button", { name: "菜单" });
	await menu.click();
	const panel = page.getByRole("region", { name: "更多页面" });
	await expect(panel.getByRole("link", { name: "登录" })).toBeVisible();
	for (const name of ["文章", "聊天", "友链", "关于"]) {
		await expect(panel.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
	}
	expect(await fits(page)).toBe(true);
	await panel.getByRole("button", { name: /^API 文档/ }).click();
	await expect(menu).toHaveAttribute("aria-expanded", "false");
	await expect(page.getByRole("dialog")).toBeVisible();
});

test("首页切换深浅后保持，首屏左右键换一篇", async ({ page, context }) => {
	await loadClient(context);
	await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
	await page.setViewportSize({ width: 1440, height: 900 });
	await openClientPage(page, "/");
	await expect(async () => {
		await page.keyboard.press("ArrowRight");
		await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("壳层契约文章 1", {
			timeout: 1_000,
		});
	}).toPass();
	await page.getByRole("button", { name: "切换深浅色" }).click();
	await expect(page.locator("html")).toHaveClass(/\bdark\b/);
	await expect
		.poll(
			async () =>
				(await context.cookies()).find((cookie) => cookie.name === "appearance")?.value,
		)
		.toBe("dark");
	await page.reload({ waitUntil: "load" });
	await expect(page.locator("html")).toHaveClass(/\bdark\b/);
});

test("首页按 Tab 走一遍，聚焦环四边都没有被裁掉", async ({ page, context }) => {
	await loadClient(context);
	await context.addCookies([{ name: "contract_admin", value: "1", url: CONTRACT_ORIGIN }]);
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.emulateMedia({ reducedMotion: "reduce" });
	await openClientPage(page, "/");
	const clipped: string[] = [];
	let stops = 0;
	for (; stops < 80; stops++) {
		await page.keyboard.press("Tab");
		const state = await page.evaluate(() => {
			const focused = document.activeElement;
			if (!(focused instanceof HTMLElement) || focused === document.body) return null;
			const style = getComputedStyle(focused);
			const spread = Math.max(
				0,
				Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset),
			);
			const box = focused.getBoundingClientRect();
			let cut = box.left - spread < 0 || box.right + spread > window.innerWidth;
			for (let node = focused.parentElement; node && node !== document.body; ) {
				if (/hidden|clip|auto|scroll/.test(getComputedStyle(node).overflow)) {
					const clip = node.getBoundingClientRect();
					cut ||=
						box.left - spread < clip.left - 0.5 ||
						box.right + spread > clip.right + 0.5 ||
						box.top - spread < clip.top - 0.5 ||
						box.bottom + spread > clip.bottom + 0.5;
				}
				node = node.parentElement;
			}
			return {
				name: (focused.getAttribute("aria-label") ?? focused.textContent ?? "").slice(
					0,
					30,
				),
				cut,
				ring: style.outlineStyle !== "none" || style.boxShadow !== "none",
			};
		});
		if (!state) break;
		if (state.cut || !state.ring) clipped.push(state.name);
	}
	expect(stops).toBeGreaterThan(30);
	expect(clipped).toEqual([]);
});
