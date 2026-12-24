import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type JSHandle, type Page, test } from "@playwright/test";
import { prepareChat } from "./chat-harness";

const clip = readFileSync(join(import.meta.dirname, "fixtures/clip.webm"));

/** 浏览器里的拖放数据，与从系统拖进来时相同。 */
const dragged = (page: Page, files: { name: string; type: string; body: Buffer }[]) =>
	page.evaluateHandle(
		(items) => {
			const data = new DataTransfer();
			for (const { name, type, body } of items) {
				const bytes = Uint8Array.from(atob(body), (char) => char.charCodeAt(0));
				data.items.add(new File([bytes], name, { type }));
			}
			return data;
		},
		files.map((file) => ({ ...file, body: file.body.toString("base64") })),
	);
const over = (page: Page, selector: string, dataTransfer: JSHandle<DataTransfer>) =>
	page.locator(selector).first().dispatchEvent("dragover", { dataTransfer });

for (const width of [1280, 390]) {
	test(`拖进会话任意位置都能放进输入框 ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		await prepareChat(page);
		await page.route("**/api/v1/uploads", () => new Promise(() => {}));
		const data = await dragged(page, [
			{ name: "clip.webm", type: "video/webm", body: clip },
			{ name: "报告.pdf", type: "application/pdf", body: Buffer.from("%PDF-1.7") },
		]);
		await over(page, '[data-testid^="chat-message-"]', data);
		const overlay = page.getByTestId("chat-drop-overlay");
		await expect(overlay).toBeVisible();
		await expect(overlay.getByText("发图片和视频")).toBeVisible();
		await expect(overlay.getByText("发原文件")).toBeVisible();

		await overlay.getByText("发图片和视频").dispatchEvent("drop", { dataTransfer: data });
		await expect(overlay).toHaveCount(0);
		const draft = page.getByRole("list", { name: "待发送的视频和文件" });
		await expect(draft.getByRole("listitem")).toHaveCount(2);
		await expect(draft.getByText("0:12")).toBeVisible();
		await expect(draft.getByRole("progressbar")).toHaveCount(2);
		await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible();

		await draft.getByRole("button", { name: "移除 clip.webm" }).click();
		await expect(draft.getByRole("listitem")).toHaveCount(1);
	});
}
