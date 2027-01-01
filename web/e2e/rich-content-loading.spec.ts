import { expect, test } from "@playwright/test";
import { loadClient } from "./client";
import {
	ARTICLE_START,
	blockAsset,
	collectUnexpectedDiagnostics,
	expectArticlePreserved,
	openWithArticleSnapshot,
} from "./rich-content-harness";

const DIAGRAM_SOURCE = "flowchart LR\n  A[开始阅读] --> B[完整图表]";

test("图表用正文字体排版，字体只向本站请求", async ({ page, context }) => {
	await loadClient(context);
	const fonts: string[] = [];
	page.on("request", (request) => {
		if (request.resourceType() === "font") fonts.push(request.url());
	});
	await page.goto("/blog/contract-rich-diagram");
	await page
		.locator("[data-article-content] [data-content-preparation]")
		.first()
		.scrollIntoViewIfNeeded();
	const svg = page.locator('[data-type="diagram-block"] [role="img"] > svg');
	await expect(svg).toContainText("开始阅读");
	await expect(svg.locator("text").first()).toHaveCSS("font-family", /^"Figtree Variable"/);
	expect(fonts).toContainEqual(expect.stringMatching(/\/assets\/figtree-latin-wght-normal/));
	expect(fonts.filter((url) => !url.startsWith("http://127.0.0.1:4173/"))).toEqual([]);
});

test("手机上横向流程图改成竖着排，字不缩小也不用横着拖", async ({ page, context }) => {
	await loadClient(context);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/blog/contract-rich-diagram");
	await page
		.locator("[data-article-content] [data-content-preparation]")
		.first()
		.scrollIntoViewIfNeeded();
	const svg = page.locator('[data-type="diagram-block"] [role="img"] > svg');
	const [first, second] = [svg.getByText("开始阅读"), svg.getByText("完整图表")];
	await expect(second).toBeVisible();
	const [above, below] = [await first.boundingBox(), await second.boundingBox()];
	expect(below?.y).toBeGreaterThan((above?.y ?? 0) + (above?.height ?? 0));
	const scroller = page.getByRole("application", { name: "图表缩放区" });
	expect(await scroller.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
});

for (const chunk of ["DiagramBlock", "mermaid.core"]) {
	test(`${chunk} 下载失败仅降级图表，重新载入页面后恢复完整 SVG`, async ({ page, context }) => {
		await loadClient(context);
		await page.emulateMedia({ reducedMotion: "reduce" });
		const pattern = new RegExp(`/assets/${chunk.replaceAll(".", "\\.")}-[^/]+\\.js$`);
		const asset = await blockAsset(context, page, pattern);
		const diagnostics = collectUnexpectedDiagnostics(page, asset.blockedUrls);
		const snapshot = await openWithArticleSnapshot(
			context,
			page,
			"/blog/contract-rich-diagram",
		);
		await page
			.locator("[data-article-content] [data-content-preparation]")
			.first()
			.scrollIntoViewIfNeeded();
		await expect.poll(() => asset.blockedUrls.size).toBeGreaterThan(0);
		const failure = page.getByRole("alert").filter({ hasText: /图表.*失败/ });
		await expect(failure).toBeVisible();
		await expect(page.locator("[data-article-content] pre")).toContainText(DIAGRAM_SOURCE);
		await expect(
			failure.getByRole("button", { name: "重新载入页面", exact: true }),
		).toBeVisible();
		expect(asset.successfulUrls).toEqual([]);
		await expectArticlePreserved(page, snapshot);
		expect(asset.documents).toHaveLength(1);

		asset.release();
		await Promise.all([
			page.waitForEvent("load"),
			failure.getByRole("button", { name: "重新载入页面", exact: true }).click(),
		]);
		await page.locator("[data-article-content]").scrollIntoViewIfNeeded();
		const svg = page.locator('[data-type="diagram-block"] [role="img"] > svg');
		await expect(svg).toBeVisible();
		await expect(svg).toContainText("开始阅读");
		await expect(svg).toContainText("完整图表");
		await expect(svg.locator("path").first()).toBeAttached();
		await expect(svg.locator("..")).toHaveCSS("animation-name", "none");
		await expect(failure).toHaveCount(0);
		expect(asset.successfulUrls.some((url) => asset.blockedUrls.has(url))).toBe(true);
		expect(asset.documents).toHaveLength(2);
		await expect(page.locator("[data-article-content]")).toContainText(ARTICLE_START);
		expect(await diagnostics()).toEqual([]);
	});
}
