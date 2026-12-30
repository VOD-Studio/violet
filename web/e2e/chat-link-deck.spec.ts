import { expect, test } from "@playwright/test";
import { chatPeer, prepareChat } from "./chat-harness";

const urls = Array.from({ length: 8 }, (_, index) => `https://example.com/page-${index + 1}`);
const message = {
	id: "links-1",
	conversation_id: "c1",
	sender: chatPeer,
	type: "text",
	content: `这几个可以看看\n${urls.join("\n")}`,
	reactions: [],
	is_deleted: false,
	created_at: "2026-11-16T08:20:00Z",
};

for (const width of [1440, 390]) {
	test(`多个链接叠成一摞，能拖动翻看和铺开 ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await prepareChat(page, { newer: [message] });
		const bubble = page.getByTestId("chat-message-links-1");
		const deck = bubble.locator("[data-chat-link-deck]");
		await expect(deck).toBeVisible();
		const box = await deck.boundingBox();
		if (!box) throw new Error("看不到这一摞");
		const y = box.y + 90;
		const drag = async (from: number, to: number) => {
			await page.mouse.move(box.x + from, y);
			await page.mouse.down();
			await page.mouse.move(box.x + to, y, { steps: 8 });
			await page.mouse.up();
		};
		await drag(box.width - 40, 30);
		await expect(bubble.getByText("2 / 8")).toBeVisible();
		await drag(30, box.width - 40);
		await expect(bubble.getByText("1 / 8")).toBeVisible();
		expect(page.context().pages(), "拖动不会打开链接").toHaveLength(1);

		await bubble.getByRole("button", { name: "铺开 8 个" }).click();
		await expect(bubble.getByRole("listitem")).toHaveCount(6);
		await bubble.getByRole("button", { name: "收成一摞" }).click();
		await expect(deck).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
	});
}
