import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";

const paint = (row) => row.evaluate((element) => {
	const { backgroundColor, backgroundImage, backgroundSize, color } = getComputedStyle(element);
	return { backgroundColor, backgroundImage, backgroundSize, color };
});

const slider = (list) => list.evaluate((element) => {
	const { opacity, backgroundColor } = getComputedStyle(element, "::before");
	return { opacity: Number(opacity), backgroundColor };
});

async function checkSelection(page) {
	const list = page.getByRole("navigation", { name: "栏目选择" });
	const media = list.getByRole("link", { name: "素材", exact: true });
	const music = list.getByRole("link", { name: "音乐", exact: true });
	const nested = list.getByRole("group", { name: "独立子目录" });
	const outside = page.getByRole("button", { name: "切换面板角度" });
	for (const scheme of ["light", "dark"]) {
		await page.emulateMedia({ colorScheme: scheme, reducedMotion: scheme === "dark" ? "reduce" : "no-preference" });
		await page.locator("html").evaluate((el, dark) => el.classList.toggle("dark", dark), scheme === "dark");
		await media.click();
		await outside.click();
		const selected = await paint(media);
		const ordinary = await paint(music);
		assert.notEqual(selected.backgroundColor, ordinary.backgroundColor);
		assert.notEqual(selected.backgroundImage, "none", `${scheme}: 选中行缺少短标`);
		assert.equal(await media.getAttribute("aria-selected"), null);
		await music.hover();
		await expect.poll(async () => (await slider(list)).opacity).toBe(1);
		assert.notEqual((await slider(list)).backgroundColor, selected.backgroundColor);
		assert.deepEqual(await paint(media), selected);
		assert.equal(await media.getAttribute("aria-current"), "page");
		await media.hover();
		await expect.poll(async () => (await slider(list)).opacity).toBe(0);
		assert.deepEqual(await paint(media), selected);
		await outside.hover();
		await media.focus();
		await page.keyboard.press("Tab");
		await expect(music).toBeFocused();
		await expect.poll(async () => (await slider(list)).opacity).toBe(1);
		assert.deepEqual(await paint(media), selected);
		await page.keyboard.press("Enter");
		await expect(music).toHaveAttribute("aria-current", "page");
		await expect.poll(async () => (await slider(list)).opacity).toBe(0);
		assert.deepEqual(await paint(music), selected);
		assert.deepEqual(await paint(media), ordinary);
		await outside.click();
		await nested.getByRole("link", { name: "其他子栏目" }).hover();
		await expect.poll(async () => (await slider(nested)).opacity).toBe(1);
		assert.equal((await slider(list)).opacity, 0);
		assert.deepEqual(await paint(music), selected);
		assert.equal((await paint(list.getByRole("button", { name: "不可用栏目" }))).backgroundImage, "none");
	}
}

/** 核对安装包实际绘制的两组边框四角，不从组件写入的 CSS 变量反推位置。 */
export async function checkConsumerListHighlight(dist) {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage({ reducedMotion: "reduce" });
		await page.route("http://consumer.test/**", (route) => {
			const { pathname } = new URL(route.request().url());
			return route.fulfill({ path: join(dist, pathname === "/" ? "index.html" : pathname) });
		});
		await page.goto("http://consumer.test/?preview=list-highlight");
		await page.locator('#highlight-list[data-list-highlight-visible="true"]').waitFor();
		const cdp = await page.context().newCDPSession(page);
		const { root } = await cdp.send("DOM.getDocument");
		const query = async (selector) => (await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector })).nodeId;
		const row = await query("#highlight-row");
		const { node } = await cdp.send("DOM.describeNode", { nodeId: await query("#highlight-list"), depth: 1 });
		const background = node.pseudoElements?.find((element) => element.pseudoType === "before");
		assert.ok(background, "选中行缺少底色");
		const painted = async (state) => {
			const [{ model: target }, { model: highlight }] = await Promise.all([
				cdp.send("DOM.getBoxModel", { nodeId: row }),
				cdp.send("DOM.getBoxModel", { backendNodeId: background.backendNodeId }),
			]);
			const error = Math.max(...target.border.map((value, i) => Math.abs(value - highlight.border[i])));
			assert.ok(error < 0.1, `${state}: 底色四角相差 ${error} CSS px`);
		};
		await painted("缩放旋转中的初次选中");
		await page.locator("#highlight-folder").evaluate(async (folder) => {
			folder.scrollTop = 27;
			folder.parentElement.scrollTop = 17;
			await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		});
		await painted("两层容器分别滚动");
		await page.getByRole("button", { name: "切换面板角度" }).click();
		await painted("祖先恢复原尺寸，指针未进入列表");
		await checkSelection(page);
	} finally {
		await browser.close();
	}
}
