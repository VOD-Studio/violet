import { expect, type Page, test } from "@playwright/test";
import { chatPeer, prepareChat } from "./chat-harness";

const base = { conversation_id: "c1", type: "text", reactions: [], is_deleted: false };
const reply = {
	...base,
	id: "reply",
	sender: { ...chatPeer, id: "bot-1", username: "bot", display_name: "Bot", is_bot: true },
	content: "周六 8 点半在东门集合。",
	created_at: "2026-11-16T09:00:00Z",
	bot_reply: {
		status: "completed",
		revision: 1,
		updated_at: "2026-11-16T09:00:00Z",
		duration_ms: 9000,
		tool_calls: Array.from({ length: 7 }, (_, index) => ({
			id: `s${index}`,
			name: `看第 ${index + 1} 处`,
			icon: "web",
			status: "completed",
			duration_ms: 1000,
			sources: [{ title: `第 ${index + 1} 处`, url: `https://example.com/${index}` }],
		})),
	},
};
const below = Array.from({ length: 14 }, (_, index) => ({
	...base,
	id: `below${index}`,
	sender: chatPeer,
	content: `后面的消息 ${index}`,
	created_at: `2026-11-16T09:10:${String(index).padStart(2, "0")}Z`,
}));

interface Frame {
	/** 露出来的下沿到下面那条消息的距离。 */
	gap: number;
	line: number;
	shown: number;
	faded: number;
}

/** 逐帧记下面板露到哪里、下面的消息在哪里。 */
async function record(page: Page) {
	await page.evaluate(() => {
		const frames: Frame[] = [];
		const state = window as Window & { foldFrames?: Frame[]; foldStop?: boolean };
		state.foldFrames = frames;
		state.foldStop = false;
		const article = document.querySelector('[data-testid="chat-message-reply"]');
		const next = document.querySelector('[data-testid="chat-message-below0"]');
		const sample = () => {
			const panel = article?.querySelector("ol")?.closest<HTMLElement>('[class*="pt-1"]');
			const host = panel?.parentElement;
			const line = article?.querySelector("[data-chat-bot-foot]")?.getBoundingClientRect();
			if (host && line && next) {
				const box = host.getBoundingClientRect();
				const hidden = Number(/inset\(\S+ \S+ (-?[\d.]+)px/.exec(host.style.clipPath)?.[1]);
				const bottom = box.bottom - Math.max(0, hidden || 0);
				const rows = [...host.querySelectorAll<HTMLElement>("[data-unfold-row]")];
				frames.push({
					gap: next.getBoundingClientRect().top - bottom,
					line: line.top,
					shown: bottom - box.top,
					faded: rows.filter((row) => Number(getComputedStyle(row).opacity) < 1).length,
				});
			}
			if (!state.foldStop) requestAnimationFrame(sample);
		};
		requestAnimationFrame(sample);
	});
	return async () => {
		await page.waitForTimeout(900);
		return page.evaluate(() => {
			const state = window as Window & { foldFrames?: Frame[]; foldStop?: boolean };
			state.foldStop = true;
			return state.foldFrames ?? [];
		});
	};
}

const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

test("过程展开收起时，下面的消息贴着边缘走，收起后不闪", async ({ page }) => {
	await prepareChat(page, { newer: [reply, ...below] });
	const message = page.getByTestId("chat-message-reply");
	await message.scrollIntoViewIfNeeded();
	const toggle = message.getByRole("button", { name: /看了 7 处/ });
	await page.waitForTimeout(600);

	const opening = await record(page);
	await toggle.click();
	const open = await opening();
	expect(open.length).toBeGreaterThan(5);
	const moving = open.filter(({ shown }) => shown > 20);
	expect(spread(moving.map(({ gap }) => gap)), "边缘和下面的消息始终贴着").toBeLessThan(6);
	expect(spread(open.map(({ line }) => line)), "点的那一行留在原处").toBeLessThan(2);
	const full = open.at(-1)?.shown ?? 0;
	expect(Math.max(...open.map(({ shown }) => shown)), "不会过头再弹回").toBeLessThan(full + 1);
	expect(
		open.some(({ faded }) => faded > 0),
		"还没露到的行是淡的",
	).toBe(true);
	expect(open.at(-1)?.faded).toBe(0);

	const closing = await record(page);
	await toggle.click();
	const close = await closing();
	for (let index = 1; index < close.length; index++) {
		expect(close[index].shown, "只会越收越短").toBeLessThanOrEqual(
			close[index - 1].shown + 0.5,
		);
	}
	await expect(message.locator("ol")).toHaveCount(0);

	const again = await record(page);
	await toggle.click();
	await page.waitForTimeout(90);
	await toggle.click();
	await page.waitForTimeout(90);
	await toggle.click();
	const halfway = await again();
	expect(halfway.at(-1)?.shown, "走到一半再点，最后停在展开").toBeCloseTo(full, 0);
	const steps = halfway
		.slice(1)
		.map(({ shown }, index) => Math.abs(shown - halfway[index].shown));
	expect(Math.max(...steps), "从当时的高度往回，不跳").toBeLessThan(full / 2);
	await expect(toggle).toHaveAttribute("aria-expanded", "true");
});
