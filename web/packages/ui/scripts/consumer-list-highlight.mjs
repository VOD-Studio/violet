import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { PNG } from "pngjs";

const imageOf = async (element) => PNG.sync.read(await element.screenshot({ scale: "css" }));
const pixel = (image, x, y) => image.data.readUIntBE((Math.floor(y) * image.width + Math.floor(x)) * 4, 3);
const fill = async (row) => {
	const image = await imageOf(row);
	return pixel(image, image.width - 16, image.height / 2);
};

async function checkSelection(page) {
	const list = page.getByRole("navigation", { name: "栏目选择" });
	const media = list.getByRole("link", { name: "素材", exact: true });
	const music = list.getByRole("link", { name: "音乐", exact: true });
	const nested = list.getByRole("group", { name: "独立子目录" });
	const outside = page.getByRole("button", { name: "切换面板角度" });
	const disabled = list.getByRole("button", { name: "不可用栏目" });
	for (const scheme of ["light", "dark"]) {
		await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
		await page.locator("html").evaluate((el, dark) => el.classList.toggle("dark", dark), scheme === "dark");
		await media.click();
		await outside.click();
		const selected = await fill(media);
		const plain = await fill(music);
		assert.notEqual(selected, plain, `${scheme}: 选中底色不可见`);
		const edge = await imageOf(media);
		for (let x = 0; x < 14; x++)
			assert.equal(pixel(edge, x, edge.height / 2), pixel(edge, x, edge.height / 4), `${scheme}: 左沿出现短标`);
		await expect(media).not.toHaveAttribute("aria-selected");
		await music.hover();
		const neutral = await fill(music);
		assert.notEqual(neutral, plain);
		assert.notEqual(neutral, selected);
		assert.equal(await fill(media), selected);
		await expect(media).toHaveAttribute("aria-current", "page");
		await media.hover();
		assert.equal(await fill(media), selected);
		assert.equal(await fill(music), plain);
		await outside.hover();
		await media.focus();
		await page.keyboard.press("Tab");
		await expect(music).toBeFocused();
		assert.equal(await fill(music), neutral);
		assert.equal(await fill(media), selected);
		await page.keyboard.press("Enter");
		await expect(music).toHaveAttribute("aria-current", "page");
		assert.equal(await fill(music), selected);
		assert.equal(await fill(media), plain);
		await outside.click();
		const other = nested.getByRole("link", { name: "其他子栏目" });
		await other.hover();
		assert.equal(await fill(other), neutral);
		for (const name of ["当前子栏目", "固定子栏目"]) assert.equal(await fill(nested.getByRole("link", { name })), selected);
		assert.equal(await fill(music), selected);
		assert.equal(await fill(media), plain);
		await disabled.hover();
		assert.equal(await fill(disabled), plain);
	}
}

// 读取浏览器解算后的几何；不用组件提供的坐标变量充当预期值。
function selectedPosition(nav) {
	const [first, second] = nav.querySelectorAll(":scope > a");
	const origin = nav.getBoundingClientRect().top;
	const one = first.getBoundingClientRect();
	const two = second.getBoundingClientRect();
	const style = getComputedStyle(nav, "::after");
	if (Number(style.opacity) !== 1) throw new Error("选中层不可见");
	const translate = style.transform === "none" ? 0 : new DOMMatrixReadOnly(style.transform).m42;
	const top = origin + Number.parseFloat(style.top) + translate;
	return (top + Number.parseFloat(style.height) / 2 - (one.top + one.height / 2)) /
		(two.top + two.height / 2 - (one.top + one.height / 2));
}

async function checkMotion(page, cdp) {
	const list = page.getByRole("navigation", { name: "栏目选择" });
	const first = list.getByRole("link", { name: "素材", exact: true });
	const second = list.getByRole("link", { name: "音乐", exact: true });
	const position = () => list.evaluate(selectedPosition);
	await first.click();
	await page.getByRole("button", { name: "切换面板角度" }).click();
	const selected = await fill(first);
	const plain = await fill(second);
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await cdp.send("Animation.enable");
	await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 });
	// 指针留在列表外；间隙处读到的像素只能来自选中层，不能来自中性悬停层。
	await second.evaluate((link) => link.click());
	await expect(second).toHaveAttribute("aria-current", "page");
	assert.ok(Math.abs(await position()) < 0.01, "新选择没有从旧行出发");
	await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.15 });
	await expect.poll(position, { intervals: [16] }).toBeGreaterThan(0.25);
	await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 });
	const midway = await position();
	assert.ok(midway < 0.95, `选中底色没有滑过两行之间：${midway}`);
	const { gapY, targetBottom } = await list.evaluate((nav) => {
		const [a, b] = nav.querySelectorAll(":scope > a");
		const origin = nav.getBoundingClientRect().top;
		const target = b.getBoundingClientRect();
		return { gapY: (a.getBoundingClientRect().bottom + target.top) / 2 - origin, targetBottom: target.bottom - origin };
	});
	const midImage = await imageOf(list);
	assert.equal(pixel(midImage, midImage.width - 16, gapY), selected, "两行间没有绘制在途的选中底色");
	assert.equal(pixel(midImage, midImage.width - 16, targetBottom - 2), plain, "在途底色之外不应同时填满目标行");
	await first.click();
	await expect(first).toHaveAttribute("aria-current", "page");
	assert.ok(Math.abs((await position()) - midway) < 0.01, "连续选择没有从当前画面接续");
	await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 });
	await expect.poll(position).toBeCloseTo(0, 2);

	// 停住动画时钟；若仍产生位移动画，就无法到达新行，避免轮询漏掉短暂中间帧。
	await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 });
	await page.emulateMedia({ reducedMotion: "reduce" });
	await second.click();
	assert.ok(Math.abs((await position()) - 1) < 0.01, "系统减弱动态未直接就位");
	await page.locator("main").evaluate((host) => host.setAttribute("data-motion", "reduce"));
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await first.click();
	assert.ok(Math.abs(await position()) < 0.01, "宿主减弱动态未直接就位");
	await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 });
}

/** 核对安装包实际绘制的两组边框四角，不从组件写入的 CSS 变量反推位置。 */
export async function checkConsumerListHighlight(dist) {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage({ reducedMotion: "no-preference" });
		await page.route("http://consumer.test/**", (route) => {
			const { pathname } = new URL(route.request().url());
			return route.fulfill({ path: join(dist, pathname === "/" ? "index.html" : pathname) });
		});
		await page.goto("http://consumer.test/?preview=list-highlight");
		await page.locator('#highlight-list[data-list-highlight-visible="true"]').waitFor();
		const cdp = await page.context().newCDPSession(page);
		const { root } = await cdp.send("DOM.getDocument");
		const query = async (selector) => (await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector })).nodeId;
		const { node } = await cdp.send("DOM.describeNode", { nodeId: await query("#highlight-list"), depth: 1 });
		const pairs = await Promise.all([["before", "#highlight-row"], ["after", "#highlight-selection"]].map(async ([type, selector]) => {
			const background = node.pseudoElements?.find((element) => element.pseudoType === type);
			assert.ok(background, `${selector} 缺少底色`);
			return { row: await query(selector), background };
		}));
		const painted = async (state) => {
			for (const { row, background } of pairs) {
				const [{ model: target }, { model: highlight }] = await Promise.all([
					cdp.send("DOM.getBoxModel", { nodeId: row }),
					cdp.send("DOM.getBoxModel", { backendNodeId: background.backendNodeId }),
				]);
				const error = Math.max(...target.border.map((value, i) => Math.abs(value - highlight.border[i])));
				assert.ok(error < 0.1, `${state}: ::${background.pseudoType} 底色四角相差 ${error} CSS px`);
			}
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
		await checkMotion(page, cdp);
	} finally {
		await browser.close();
	}
}
