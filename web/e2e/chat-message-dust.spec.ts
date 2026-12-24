import { expect, type Page, test } from "@playwright/test";
import { chatPeer, prepareChat } from "./chat-harness";

const target = {
	id: "gone",
	conversation_id: "c1",
	sender: chatPeer,
	type: "text",
	content: "这条会被删除，写长一点好占两三行，看得出高度是慢慢收拢的。".repeat(4),
	reactions: [],
	is_deleted: false,
	created_at: "2026-11-16T08:20:00Z",
};

/** 删除成功后服务端仍返回这条消息，只是标记为已删除、没有内容。 */
async function openAndDelete(page: Page) {
	await page.setViewportSize({ width: 390, height: 844 });
	const newer = [{ ...target }];
	await prepareChat(page, { newer });
	await page.route("**/messages/gone", (route) => {
		Object.assign(newer[0], { is_deleted: true, content: "" });
		return route.fulfill({ json: { data: null } });
	});
	const message = page.getByTestId("chat-message-gone");
	// 逐帧记录列表总高，尘埃的画布不能把它撑高
	await page.evaluate(() => {
		const list = document.querySelector('[data-testid="chat-message-list"]');
		const scroller = [list, ...(list?.querySelectorAll("*") ?? [])].find(
			(node) => node && node.scrollHeight > node.clientHeight + 100,
		);
		const heights: number[] = [];
		Object.assign(window, { listHeights: heights });
		const record = () => {
			heights.push(scroller?.scrollHeight ?? 0);
			requestAnimationFrame(record);
		};
		record();
	});
	await message.getByRole("button", { name: "消息操作" }).press("Enter");
	await page.getByRole("menuitem", { name: "删除违规消息" }).click();
	return message;
}

test("删除消息时内容碎成尘埃，列表平滑收拢，不会先撑高", async ({ page }) => {
	const message = await openAndDelete(page);
	await expect(message.locator("canvas")).toBeAttached();
	await expect(message.getByText("消息已被管理员删除")).toBeVisible();
	await expect(message.locator("canvas")).toHaveCount(0);
	const heights = await page.evaluate(
		() => (window as unknown as { listHeights: number[] }).listHeights,
	);
	expect(Math.max(...heights)).toBeLessThanOrEqual(heights[0] + 1);
	expect(heights.at(-1)).toBeLessThan(heights[0]);
	expect(new Set(heights).size).toBeGreaterThan(3);
});

test("系统减少动态效果时直接显示删除后的样子", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	const message = await openAndDelete(page);
	await expect(message.getByText("消息已被管理员删除")).toBeVisible();
	await expect(message.locator("canvas")).toHaveCount(0);
});
