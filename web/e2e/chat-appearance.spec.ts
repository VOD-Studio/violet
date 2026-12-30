import { expect, test } from "@playwright/test";
import { prepareChat } from "./chat-harness";

for (const width of [1440, 390]) {
	test(`换外观时旁边的对话就是预览，关掉还原 ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await prepareChat(page);
		if (width < 768) await page.getByRole("button", { name: "返回会话列表" }).click();
		await page.getByRole("button", { name: "聊天外观", exact: true }).click();
		const panel = page.getByRole("complementary", { name: "聊天外观" });
		const mine = page.locator('[data-chat-bubble][data-side="outgoing"]').last();
		await expect(panel).toBeInViewport({ ratio: 0.99 });
		await expect(mine).toBeVisible();
		const area = await page.getByRole("region", { name: "聊天区" }).boundingBox();
		const side = await panel.boundingBox();
		if (!area || !side) throw new Error("缺少对话或侧栏");
		if (width < 768) expect(area.y + area.height).toBeLessThanOrEqual(side.y + 30);

		await panel.getByRole("radio", { name: "夜间联机" }).check({ force: true });
		await expect(mine).toHaveAttribute("data-chat-bubble-theme", "game-night");
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - window.innerWidth,
		);
		expect(overflow).toBeLessThanOrEqual(1);
		await panel.getByRole("button", { name: "关闭" }).click();
		await expect(panel).toBeHidden();
		await expect(page.locator('[data-chat-bubble-theme="game-night"]')).toHaveCount(0);
	});
}

test("侧栏打开时对话让出宽度，自己的消息不被挡住", async ({ page }) => {
	await page.setViewportSize({ width: 1200, height: 900 });
	await prepareChat(page);
	await page.getByRole("button", { name: "聊天外观", exact: true }).click();
	const panel = page.getByRole("complementary", { name: "聊天外观" });
	const mine = page.locator('[data-chat-bubble][data-side="outgoing"]').last();
	await expect
		.poll(async () => {
			const [bubble, side] = await Promise.all([mine.boundingBox(), panel.boundingBox()]);
			return bubble && side ? side.x - bubble.x - bubble.width : -1;
		})
		.toBeGreaterThan(0);
	await expect
		.poll(async () => {
			const [box, side] = await Promise.all([
				page.locator("[data-chat-composer]").boundingBox(),
				panel.boundingBox(),
			]);
			return box && side ? side.x - box.x - box.width : -9;
		})
		.toBeGreaterThanOrEqual(-1);
});
