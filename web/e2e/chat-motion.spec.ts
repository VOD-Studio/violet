import { expect, type Page, test } from "@playwright/test";
import { prepareChat } from "./chat-harness";
import { prepareMessageDisplay } from "./chat-message-display-fixture";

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

test("回应从点的地方飞到消息上再落成胶囊，取消时缩回去", async ({ page }) => {
	await prepareMessageDisplay(page, { withHistory: true });
	const message = page.getByTestId("chat-message-m31");
	await message.hover();
	await message.getByRole("button", { name: "添加回应", exact: true }).click();
	const pick = page
		.getByRole("toolbar", { name: "常用回应" })
		.getByRole("button", { name: /鼓掌/ });
	await pick.waitFor();
	const flown = page.evaluate(
		() =>
			new Promise<boolean>((resolve) => {
				let seen = false;
				const start = performance.now();
				const step = (now: number) => {
					seen ||= document.querySelector("[data-chat-reaction-flyer]") !== null;
					if (now - start < 2000) requestAnimationFrame(step);
					else resolve(seen);
				};
				requestAnimationFrame(step);
			}),
	);
	await pick.click();
	expect(await flown).toBe(true);
	await expect(page.locator("[data-chat-reaction-flyer]")).toHaveCount(0);
	const bud = message.locator("[data-chat-bud]");
	await expect(bud).toHaveAttribute("aria-pressed", "true");
	await expect(bud).toHaveCSS("transform", "none");
	await bud.click();
	await expect(bud).toHaveCount(0);
});
