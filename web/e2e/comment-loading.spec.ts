import { expect, test } from "@playwright/test";
import { loadClient } from "./client";
import {
	ARTICLE_START,
	blockAsset,
	collectUnexpectedDiagnostics,
	expectArticlePreserved,
	openWithArticleSnapshot,
} from "./rich-content-harness";

test("评论抽屉关闭时不请求模块，打开失败不替换正文且重新载入后可再次打开", async ({
	page,
	context,
}) => {
	await loadClient(context);
	const asset = await blockAsset(context, page, /\/assets\/CommentDrawer-[^/]+\.js$/);
	const diagnostics = collectUnexpectedDiagnostics(page, asset.blockedUrls);
	const snapshot = await openWithArticleSnapshot(context, page, "/blog/contract-rich-code");
	await expect(
		page.locator("[data-article-content] pre:has(.v-code-block__source > span[style])"),
	).toBeVisible();
	await page.waitForLoadState("networkidle");
	expect(asset.blockedUrls.size).toBe(0);
	expect(asset.successfulUrls).toEqual([]);
	await expect(page.getByRole("dialog", { name: "评论", exact: true })).toHaveCount(0);

	await page.getByRole("button", { name: "查看或发表评论", exact: true }).click();
	const failure = page.getByRole("alert").filter({ hasText: "评论面板加载失败" });
	await expect(failure).toBeVisible();
	await expect(failure.getByRole("button", { name: "重新载入页面", exact: true })).toBeVisible();
	expect(asset.blockedUrls.size).toBeGreaterThan(0);
	expect(asset.successfulUrls).toEqual([]);
	await expectArticlePreserved(page, snapshot);
	expect(asset.documents).toHaveLength(1);

	asset.release();
	await Promise.all([
		page.waitForEvent("load"),
		failure.getByRole("button", { name: "重新载入页面", exact: true }).click(),
	]);
	await expect(page.getByRole("dialog", { name: "评论", exact: true })).toHaveCount(0);
	await page.getByRole("button", { name: "查看或发表评论", exact: true }).click();
	const drawer = page.getByRole("dialog", { name: "评论", exact: true });
	await expect(drawer).toBeVisible();
	await expect(drawer.getByRole("button", { name: "关闭", exact: true })).toBeVisible();
	await expect(failure).toHaveCount(0);
	expect(asset.successfulUrls.some((url) => asset.blockedUrls.has(url))).toBe(true);
	expect(asset.documents).toHaveLength(2);
	await expect(page.locator("[data-article-content]")).toContainText(ARTICLE_START);
	await drawer.getByRole("button", { name: "关闭", exact: true }).click();
	await expect(drawer).toHaveCount(0);
	expect(await diagnostics()).toEqual([]);
});
test("批注工具下载期间和失败后，原生文字选区仍可见", async ({ page, context }) => {
	await loadClient(context);
	const download = Promise.withResolvers<void>();
	const blockedUrls = new Set<string>();
	const diagnostics = collectUnexpectedDiagnostics(page, blockedUrls);
	await context.route(/\/assets\/FloatingToolbar-[^/]+\.js$/, async (route) => {
		blockedUrls.add(route.request().url());
		await download.promise;
		await route.abort("failed");
	});
	try {
		await page.goto("/blog/contract-rich-code");
		await expect(
			page.locator("[data-article-content] pre:has(.v-code-block__source > span[style])"),
		).toBeVisible();
		const paragraph = page
			.locator("[data-article-content] p")
			.filter({ hasText: ARTICLE_START });
		// 鼠标只能在视口里拖，封面下面的正文要先滚出来
		await paragraph.scrollIntoViewIfNeeded();
		const points = await paragraph.evaluate((element) => {
			// 首段开头可能已被划线 mark 包住，取第一个非空文本节点
			const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
			let text = walker.nextNode();
			while (text && (text.textContent ?? "").length < 6) text = walker.nextNode();
			if (!text) throw new Error("正文缺少可选文本");
			const start = document.createRange();
			start.setStart(text, 0);
			start.setEnd(text, 1);
			const end = document.createRange();
			end.setStart(text, 5);
			end.setEnd(text, 6);
			const first = start.getBoundingClientRect();
			const last = end.getBoundingClientRect();
			return {
				x1: first.left + 1,
				y1: first.top + first.height / 2,
				x2: last.right - 1,
				y2: last.top + last.height / 2,
			};
		});
		await page.mouse.move(points.x1, points.y1);
		await page.mouse.down();
		await page.mouse.move(points.x2, points.y2, { steps: 8 });
		await page.mouse.up();
		await expect.poll(() => blockedUrls.size).toBeGreaterThan(0);
		await expect
			.poll(() => page.evaluate(() => window.getSelection()?.toString()))
			.toBe("增强加载失败");
		// 原生选区被替换为荧光笔笔触：画上笔触的块保持可见（不因工具条未加载而消失）
		const brushVisible = () =>
			paragraph.evaluate(
				(element) =>
					element.hasAttribute("data-selection-painted") &&
					getComputedStyle(element).backgroundImage.includes("url("),
			);
		expect(await brushVisible()).toBe(true);
		download.resolve();
		await expect(page.getByRole("alert").filter({ hasText: "批注工具加载失败" })).toBeVisible();
		expect(await brushVisible()).toBe(true);
		await expect(paragraph).toContainText(ARTICLE_START);
		expect(await diagnostics()).toEqual([]);
	} finally {
		download.resolve();
	}
});

test("段评下载期间可关闭，再次打开失败后仍可关闭", async ({ page, context }) => {
	await loadClient(context);
	const download = Promise.withResolvers<void>();
	const blockedUrls = new Set<string>();
	const diagnostics = collectUnexpectedDiagnostics(page, blockedUrls);
	await context.route(/\/assets\/BlockAnnotationComposer-[^/]+\.js$/, async (route) => {
		blockedUrls.add(route.request().url());
		await download.promise;
		await route.abort("failed");
	});
	try {
		await page.goto("/blog/contract-rich-code");
		await expect(
			page.locator("[data-article-content] pre:has(.v-code-block__source > span[style])"),
		).toBeVisible();
		// 首段带划线批注（页边角标负责），段评用未批注的结尾段
		const paragraph = page
			.locator("[data-article-content] p")
			.filter({ hasText: "增强恢复后，这段结尾仍是原来的节点。" });
		const panel = page.getByRole("dialog", { name: /^发表段评/ });
		// 入口和它的悬停监听一起挂上，早于它的悬停不会被看到
		await expect(page.getByRole("button", { name: /^发表段评/ })).toBeAttached();
		await paragraph.hover();
		await page.getByRole("button", { name: /^发表段评/ }).click();
		await expect(panel.getByRole("status")).toHaveText("正在准备段评…");
		await page.keyboard.press("Escape");
		await expect(panel).not.toBeVisible();
		await paragraph.hover();
		await page.getByRole("button", { name: /^发表段评/ }).click();
		await expect(panel).toBeVisible();
		download.resolve();
		await expect(panel.getByRole("alert")).toContainText("段评表单加载失败");
		await page.keyboard.press("Escape");
		await expect(panel).not.toBeVisible();
		await expect(paragraph).toContainText("增强恢复后，这段结尾仍是原来的节点。");
		expect(await diagnostics()).toEqual([]);
	} finally {
		download.resolve();
	}
});
