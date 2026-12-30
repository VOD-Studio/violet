import { expect, test } from "@playwright/test";
import { prepareChat } from "./chat-harness";

for (const width of [1440, 390]) {
	test(`面板收起后焦点回到打开它的按钮 ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await prepareChat(page);
		if (width < 768) await page.getByRole("button", { name: "返回会话列表" }).click();
		const create = page.getByRole("button", { name: "发起聊天", exact: true });
		await create.click();
		const creation = page.getByRole("dialog", { name: "发起聊天" });
		await expect(creation.getByRole("button", { name: /^林间/ })).toBeVisible();
		await creation.getByRole("button", { name: "关闭" }).click();
		await expect(creation).toBeHidden();
		await expect(create).toBeFocused();
		const look = page.getByRole("button", { name: "聊天外观", exact: true });
		await look.click();
		const appearance = page.getByRole("complementary", { name: "聊天外观" });
		await expect(appearance.getByRole("radio", { name: "湖水" })).toBeChecked();
		await page.keyboard.press("Escape");
		await expect(appearance).toBeHidden();
		await expect(look).toBeFocused();
		if (width < 768) await page.getByRole("button", { name: "回归群聊", exact: true }).click();
		const info = page.getByRole("button", { name: "会话资料" });
		await info.click();
		const details = page.getByRole("complementary", { name: "资料" });
		await expect(details).toBeInViewport({ ratio: 0.99 });
		await details.getByRole("button", { name: /^林间/ }).click();
		const card = page.getByRole("dialog", { name: "林间" });
		await expect(card.getByRole("button", { name: "发私信" })).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(card).toBeHidden();
		await details.getByRole("button", { name: "关闭" }).click();
		await expect(details).toBeHidden();
		await expect(info).toBeFocused();
	});
}
