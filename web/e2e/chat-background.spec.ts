import { expect, type Page, test } from "@playwright/test";
import { prepareChat } from "./chat-harness";

const canvas = ".chat-lake-canvas";

async function choose(page: Page, name: string) {
	const panel = page.getByRole("complementary", { name: "聊天外观" });
	await page.getByRole("button", { name: "聊天外观", exact: true }).click();
	await expect(panel).toBeInViewport({ ratio: 0.99 });
	await panel.getByRole("radio", { name: "背景" }).check({ force: true });
	await panel.getByRole("radio", { name, exact: true }).check({ force: true });
	const save = panel.getByRole("button", { name: "保存" });
	if (await save.isEnabled()) await save.click();
	else await panel.getByRole("button", { name: "关闭" }).click();
	await expect(panel).toBeHidden();
}

/** 一秒里画布画了几次。 */
async function countDraws(page: Page) {
	return page.evaluate(async () => {
		const original = WebGLRenderingContext.prototype.clear;
		let draws = 0;
		WebGLRenderingContext.prototype.clear = function (mask) {
			draws++;
			original.call(this, mask);
		};
		await new Promise((resolve) => setTimeout(resolve, 1000));
		WebGLRenderingContext.prototype.clear = original;
		return draws;
	});
}

test.beforeEach(({ page }) => page.setViewportSize({ width: 1440, height: 900 }));

for (const name of ["湖面", "落墨", "水底的光", "水珠"]) {
	test(`${name}一直缓缓流动，平时不超过每秒 30 帧`, async ({ page }) => {
		await prepareChat(page, {});
		await choose(page, name);
		await expect(page.locator(canvas)).toBeVisible();
		const draws = await countDraws(page);
		expect(draws).toBeGreaterThan(1);
		expect(draws).toBeLessThanOrEqual(32);
	});
}

test("显卡被收走时露出静止图，随后自己恢复", async ({ page }) => {
	await prepareChat(page, {});
	await choose(page, "落墨");
	await expect(page.locator(canvas)).toBeVisible();
	const hidden = await page.locator(canvas).evaluate(async (element: HTMLCanvasElement) => {
		const lost = new Promise((resolve) =>
			element.addEventListener("webglcontextlost", () => setTimeout(resolve)),
		);
		element.getContext("webgl")?.getExtension("WEBGL_lose_context")?.loseContext();
		await lost;
		return element.style.visibility === "hidden" || !element.isConnected;
	});
	expect(hidden).toBe(true);
	await expect(page.locator(canvas)).toBeVisible();
	expect(await countDraws(page)).toBeGreaterThan(1);
});

test("切到后台时停下并藏起画布，回来接着动", async ({ page }) => {
	await prepareChat(page, {});
	await expect(page.locator(canvas)).toBeVisible();
	const setHidden = (hidden: boolean) =>
		page.evaluate((value) => {
			Object.defineProperty(document, "hidden", { configurable: true, value });
			document.dispatchEvent(new Event("visibilitychange"));
		}, hidden);
	await setHidden(true);
	await expect(page.locator(canvas)).toBeHidden();
	expect(await countDraws(page)).toBe(0);
	await setHidden(false);
	await expect(page.locator(canvas)).toBeVisible();
	expect(await countDraws(page)).toBeGreaterThan(1);
});

test("系统要求减少动态时背景静止", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await prepareChat(page, {});
	await expect(page.locator(canvas)).toBeVisible();
	expect(await countDraws(page)).toBe(0);
	await choose(page, "水珠");
	await expect(page.locator(canvas)).toBeHidden();
	expect(await countDraws(page)).toBe(0);
});
