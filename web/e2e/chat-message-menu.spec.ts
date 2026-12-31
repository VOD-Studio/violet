import { expect, type Page, test } from "@playwright/test";
import { chatPeer, prepareChat } from "./chat-harness";

const message = (id: string, content: string, created_at: string) => ({
	id,
	conversation_id: "c1",
	sender: chatPeer,
	type: "text",
	content,
	reactions: [],
	is_deleted: false,
	created_at,
});

type Push = (event: object) => void;

/** 换掉实时连接，由用例决定什么时候来新消息。 */
async function controlStream(page: Page) {
	await page.addInitScript(() => {
		const streams = new Set<EventTarget>();
		class ControlledEventSource extends EventTarget {
			readyState = 1;
			constructor() {
				super();
				streams.add(this);
			}
			close() {
				this.readyState = 2;
				streams.delete(this);
			}
		}
		Object.defineProperty(window, "EventSource", { value: ControlledEventSource });
		Object.assign(window, {
			pushChat: (event: object) => {
				for (const stream of streams) {
					stream.dispatchEvent(new MessageEvent("chat", { data: JSON.stringify(event) }));
				}
			},
		});
	});
	return (next: ReturnType<typeof message>) =>
		page.evaluate((data) => (window as unknown as { pushChat: Push }).pushChat(data), {
			id: `event-${next.id}`,
			type: "message.created",
			occurred_at: next.created_at,
			data: {
				conversation_id: "c1",
				message_id: next.id,
				sender_id: next.sender.id,
			},
			message: next,
		});
}

test("菜单开着时来新消息，那条消息留在原处，收起后再到底", async ({ page }) => {
	const push = await controlStream(page);
	await prepareChat(page);
	const list = page.getByTestId("chat-message-list");
	const target = page.getByTestId("chat-message-m34").locator("[data-chat-message-body]");
	const top = () => target.evaluate((element) => element.getBoundingClientRect().top);
	await target.click({ button: "right" });
	await expect(page.getByRole("menu", { name: "消息操作" })).toBeVisible();
	const before = await top();
	await push(
		message("late", "菜单开着的时候来了一条新消息。".repeat(12), new Date().toISOString()),
	);
	await expect(page.getByTestId("chat-message-late")).toBeAttached();
	const shift = await target.evaluate(async (element, start) => {
		let largest = 0;
		for (let frame = 0; frame < 40; frame += 1) {
			await new Promise(requestAnimationFrame);
			largest = Math.max(largest, Math.abs(element.getBoundingClientRect().top - start));
		}
		return largest;
	}, before);
	expect(shift).toBeLessThanOrEqual(1);
	await expect(page.locator("[data-chat-unread-divider]")).toHaveCount(0);
	await page.keyboard.press("Escape");
	await expect
		.poll(() => list.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
		.toBeLessThanOrEqual(2);
});

test("全部表情放在消息上方时一次到位，不会先高后低", async ({ page }) => {
	await page.setViewportSize({ width: 1600, height: 1275 });
	await prepareChat(page, { newer: [message("short", "短一点", "2026-11-16T09:00:00Z")] });
	await page.getByTestId("chat-message-short").getByText("短一点").click({ button: "right" });
	await expect(page.getByRole("menu", { name: "消息操作" })).toBeVisible();
	const tops = page.evaluate(async () => {
		const seen = new Set<string>();
		const start = performance.now();
		while (performance.now() - start < 1200) {
			await new Promise(requestAnimationFrame);
			const panel = document.querySelector<HTMLElement>('[aria-label="选择回应"]');
			if (panel) seen.add(panel.style.top);
		}
		return [...seen];
	});
	await page.getByRole("button", { name: "更多表情" }).click();
	expect(await tops).toHaveLength(1);
});
