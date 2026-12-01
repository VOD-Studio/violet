import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "@playwright/test";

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
	} finally {
		await browser.close();
	}
}
