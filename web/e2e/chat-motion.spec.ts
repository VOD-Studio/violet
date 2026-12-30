import { expect, type Page, test } from "@playwright/test";
import { prepareChat } from "./chat-harness";

/** 从按下回车起逐帧记下新消息离它最终位置有多远。 */
async function sendAndTrace(page: Page) {
	await prepareChat(page);
	await page.getByRole("textbox", { name: "消息内容" }).fill("这就出发");
	// 停在发送中，不受服务端响应影响
	await page.route("**/chat/conversations/c1/messages", (route) =>
		route.request().method() === "POST" ? new Promise(() => {}) : route.fallback(),
	);
	const trace = page.evaluate(
		() =>
			new Promise<{ moved: number; settled: string }>((resolve) => {
				let moved = 0;
				const start = performance.now();
				const step = (now: number) => {
					const sent = document.querySelector<HTMLElement>(
						'[data-testid^="chat-message-local:"]',
					);
					const transform = sent ? getComputedStyle(sent).transform : "none";
					if (transform !== "none") {
						moved = Math.max(moved, Math.abs(new DOMMatrix(transform).f));
					}
					if (now - start < 2000) requestAnimationFrame(step);
					else resolve({ moved, settled: transform });
				};
				requestAnimationFrame(step);
			}),
	);
	await page.keyboard.press("Enter");
	return trace;
}

test("自己的消息从输入框飞到位置后停稳", async ({ page }) => {
	const { moved, settled } = await sendAndTrace(page);
	expect(moved).toBeGreaterThan(20);
	expect(settled).toBe("none");
});

test("系统要求减少动态时消息直接到位", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	expect(await sendAndTrace(page)).toEqual({ moved: 0, settled: "none" });
});
