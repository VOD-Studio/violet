import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, test } from "@playwright/test";
import { chatPeer, prepareChat } from "./chat-harness";

const clip = {
	contentType: "video/webm",
	body: readFileSync(join(import.meta.dirname, "fixtures/clip.webm")),
};
const media = { url: "/uploads/clip.webm", mime_type: "video/webm", size: clip.body.length };
const message = (id: string, item: object) => ({
	id,
	conversation_id: "c1",
	sender: chatPeer,
	type: "video",
	content: "",
	reactions: [],
	is_deleted: false,
	created_at: "2026-11-16T09:00:00Z",
	media: [{ id: `${id}-file`, ...media, ...item }],
});
const time = (video: Locator) => video.evaluate((node: HTMLVideoElement) => node.currentTime);

test("视频就地播放，放大后接着放，关闭时把位置还回来", async ({ page }) => {
	await prepareChat(page, {
		files: { "/uploads/clip.webm": clip },
		newer: [message("clip", { width: 96, height: 54 })],
	});
	const bubble = page.getByTestId("chat-message-clip");
	const tile = bubble.locator("[data-video-player]");
	const video = tile.locator("video");
	await expect(video, "不用浏览器原生控件").not.toHaveAttribute("controls");
	await expect(tile.getByText("0:12"), "没播放时显示时长").toBeVisible();
	const box = await tile.boundingBox();

	await tile.getByRole("button", { name: "播放", exact: true }).click();
	await expect.poll(() => time(video)).toBeGreaterThan(0.4);
	await tile.getByRole("slider", { name: "播放进度" }).press("PageUp");
	await expect.poll(() => time(video)).toBeGreaterThan(1.5);
	expect(await tile.boundingBox(), "播放前后占的位置不变").toEqual(box);

	await tile.getByRole("button", { name: "放大查看视频" }).click();
	const viewer = page.getByRole("dialog");
	const big = viewer.locator("video");
	await expect(video, "小窗口停下，不会两边同时出声").toHaveJSProperty("paused", true);
	await expect(big).toHaveJSProperty("paused", false);
	expect(await time(big), "从小窗口的位置接着放").toBeGreaterThan(1.5);

	await viewer.getByRole("button", { name: /^倍速/ }).click();
	await page.keyboard.press("Escape");
	await expect(viewer.getByRole("menu")).toHaveCount(0);
	await expect(viewer, "先收菜单，不关大窗口").toBeVisible();
	await viewer.getByRole("slider", { name: "播放进度" }).press("End");
	await expect(viewer.getByRole("button", { name: "重播" }).first()).toBeVisible();
	await viewer.getByRole("slider", { name: "播放进度" }).press("PageDown");
	await page.keyboard.press("Escape");
	await expect(viewer).toHaveCount(0);
	await expect.poll(() => time(video), "接着大窗口的位置").toBeGreaterThan(10);
	await expect(video, "大窗口里停着，收回来也停着").toHaveJSProperty("paused", true);

	await tile.getByRole("slider", { name: "播放进度" }).press("Home");
	await tile.getByRole("button", { name: "放大查看视频" }).click();
	await expect(viewer.getByRole("button", { name: "播放", exact: true }).first()).toBeVisible();
	await expect(big, "停着放大时不自己开始放").toHaveJSProperty("paused", true);
	await viewer.getByRole("button", { name: "播放", exact: true }).first().click();
	await expect.poll(() => time(big)).toBeGreaterThan(0.3);
	await page.keyboard.press("Escape");
	await expect(viewer).toHaveCount(0);
	await expect(video, "关闭前在放，收回来接着放").toHaveJSProperty("paused", false);
});

test("取到视频前后消息的高度不变", async ({ page }) => {
	let release = () => {};
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	await prepareChat(page, {
		files: { "/uploads/slow.webm": { ...clip, ready: held } },
		newer: [
			message("known", { url: "/uploads/slow.webm", width: 54, height: 96 }),
			message("unknown", { url: "/uploads/slow.webm" }),
		],
	});
	const tiles = page.locator("[data-video-player]");
	await expect(tiles).toHaveCount(2);
	const heights = () =>
		tiles.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
	const before = await heights();
	expect(before[0]).toBeGreaterThan(300);
	release();
	await expect(tiles.getByText("0:12")).toHaveCount(2);
	expect(await heights()).toEqual(before);
});
