import { expect, type Locator, test } from "@playwright/test";
import { prepareChat } from "./chat-harness";

const bottomDistance = (list: Locator) =>
	list.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);

/** 输入栏浮在列表上，没被它挡住的高度。 */
const openHeight = (list: Locator) =>
	list.evaluate((element) => {
		const composer = element
			.closest("[data-chat-panel]")
			?.querySelector("[data-chat-composer]");
		if (!composer) throw new Error("缺少输入栏");
		return composer.getBoundingClientRect().top - element.getBoundingClientRect().top;
	});

for (const width of [1440, 390]) {
	test(`聊天布局、搜索与输入增高不破坏阅读位置 ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await prepareChat(page);
		const list = page.getByTestId("chat-message-list");
		const editor = page.getByRole("textbox", { name: "消息内容" });
		const shell = page.locator('[data-slot="rich-text-input"]');
		await expect.poll(() => bottomDistance(list)).toBeLessThanOrEqual(2);
		const initialHeight = await openHeight(list);
		const inputBounds = await shell.boundingBox();
		if (!inputBounds) throw new Error("缺少输入区");
		for (const name of ["添加附件", "添加表情", "录制语音"]) {
			const button = await page.getByRole("button", { name, exact: true }).boundingBox();
			if (!button) throw new Error(`缺少操作：${name}`);
			expect(
				Math.abs(button.y + button.height / 2 - inputBounds.y - inputBounds.height / 2),
			).toBeLessThanOrEqual(1);
		}
		const draft = Array.from({ length: 28 }, (_, index) => `第 ${index + 1} 行草稿。`).join(
			"\n",
		);
		await editor.fill(draft);
		await expect.poll(() => openHeight(list)).toBeLessThan(initialHeight);
		await expect.poll(() => bottomDistance(list)).toBeLessThanOrEqual(2);
		await editor.fill("");
		await expect.poll(() => bottomDistance(list)).toBeLessThanOrEqual(2);
		await list.evaluate((element) => {
			element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
			element.dispatchEvent(new Event("scroll", { bubbles: true }));
		});
		const historyTop = await list.evaluate((element) => element.scrollTop);
		await editor.fill(draft);
		await expect.poll(() => openHeight(list)).toBeLessThan(initialHeight);
		expect(
			Math.abs((await list.evaluate((element) => element.scrollTop)) - historyTop),
		).toBeLessThanOrEqual(1);
		await editor.fill("");
		await expect.poll(() => openHeight(list)).toBe(initialHeight);
		const beforeSearch = await list.evaluate((element) => ({
			height: element.clientHeight,
			top: element.scrollTop,
		}));
		await page.getByRole("button", { name: "搜索消息", exact: true }).click();
		const search = page.getByRole("textbox", { name: "搜索这个会话" });
		await expect(search).toBeFocused();
		await search.fill("没有这句话");
		await expect(page.getByRole("search").getByRole("status")).not.toBeEmpty();
		expect(
			await list.evaluate((element) => ({
				height: element.clientHeight,
				top: element.scrollTop,
			})),
		).toEqual(beforeSearch);
		await page.getByRole("button", { name: "关闭消息搜索" }).click();
		await expect(page.getByRole("button", { name: "搜索消息", exact: true })).toBeFocused();
		if (width < 768) await page.getByRole("button", { name: "返回会话列表" }).click();
		const sidebar = page.getByRole("region", { name: "会话列表内容" });
		const row = page.getByRole("button", { name: "回归群聊", exact: true });
		const bounds = await sidebar.boundingBox();
		const time = await row.locator("time").boundingBox();
		if (!bounds || !time) throw new Error("缺少会话摘要或时间");
		expect(time.x + time.width).toBeLessThanOrEqual(bounds.x + bounds.width);
		expect(await sidebar.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
			Math.ceil(bounds.width),
		);
	});
}

test("提及标签可退格删除并保留相邻文字", async ({ page }) => {
	await prepareChat(page);
	const editor = page.getByRole("textbox", { name: "消息内容" });
	const send = page.getByRole("button", { name: "发送消息", exact: true });
	await editor.pressSequentially("@");
	await page.getByRole("option", { name: /全体成员/ }).click();
	await expect(editor).toBeFocused();
	await expect(editor).toContainText("@所有人");
	await editor.press("Backspace");
	await expect(editor).toBeEmpty();
	await expect(send).toHaveCount(0);

	await editor.type("保留 @lin");
	await expect(page.getByRole("option", { name: /林间/ })).toBeVisible();
	await editor.press("Enter");
	await editor.type("正文");
	await editor.press("Backspace");
	await expect(editor).toHaveText("保留 @林间 正");
	await editor.press("Backspace");
	await editor.press("Backspace");
	await expect(editor).toHaveText("保留");
	await editor.press("ControlOrMeta+z");
	await expect(editor).toContainText("@林间");
	await expect(editor).toContainText("保留");
});

test("退格删空提及后再点击成员名不会产生上方空行，且 Shift+Enter 仍可换行", async ({ page }) => {
	await prepareChat(page);
	const editor = page.getByRole("textbox", { name: "消息内容" });
	const shell = page.locator('[data-slot="rich-text-input"]');
	const initialBox = await shell.boundingBox();
	if (!initialBox) throw new Error("缺少输入区");

	const mentionButton = page.getByRole("button", { name: "提及 林间" }).last();
	await mentionButton.click();
	await expect(editor).toContainText("@林间");
	await editor.press("Backspace");
	await expect(editor).toBeEmpty();

	await mentionButton.click();
	await expect(editor).toContainText("@林间");
	expect(await editor.locator("br").count()).toBe(0);
	const afterBox = await shell.boundingBox();
	if (!afterBox) throw new Error("缺少输入区");
	expect(Math.abs(afterBox.height - initialBox.height)).toBeLessThanOrEqual(1);

	await editor.press("Shift+Enter");
	await editor.type("第二行");
	const multilineBox = await shell.boundingBox();
	if (!multilineBox) throw new Error("缺少输入区");
	expect(multilineBox.height).toBeGreaterThan(initialBox.height + 16);
});

test("归档的会话在输入栏位置说明不能发言", async ({ page }) => {
	await prepareChat(page, {
		others: [{ id: "c2", title: "旧频道", archived_at: "2026-11-16T08:00:00Z" }],
	});
	await page.getByRole("button", { name: /旧频道/ }).click();
	await expect(page.getByRole("status").filter({ hasText: "这个频道已归档" })).toBeVisible();
	await expect(page.getByRole("textbox", { name: "消息内容" })).toHaveCount(0);
});
