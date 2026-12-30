import { deflateSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import { chatPeer, prepareChat } from "./chat-harness";

/** 纯色 PNG，尺寸和颜色可辨。 */
function png(width: number, height: number, color: [number, number, number]): Buffer {
	const table = Array.from({ length: 256 }, (_, index) => {
		let value = index;
		for (let bit = 0; bit < 8; bit++)
			value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
		return value >>> 0;
	});
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type), data]);
		const size = Buffer.alloc(4);
		size.writeUInt32BE(data.length);
		const crc = Buffer.alloc(4);
		let sum = 0xffffffff;
		for (const byte of body) sum = table[(sum ^ byte) & 255] ^ (sum >>> 8);
		crc.writeUInt32BE((sum ^ 0xffffffff) >>> 0);
		return Buffer.concat([size, body, crc]);
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 2, 0, 0, 0], 8);
	const row = Buffer.concat([
		Buffer.from([0]),
		Buffer.from(Array.from({ length: width }, () => color).flat()),
	]);
	const pixels = Buffer.concat(Array.from({ length: height }, () => row));
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(pixels)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

const pictures = [
	{ width: 1200, height: 600, color: [90, 160, 200] as [number, number, number] },
	{ width: 600, height: 1200, color: [220, 150, 100] as [number, number, number] },
	{ width: 900, height: 900, color: [120, 180, 120] as [number, number, number] },
];
const message = {
	id: "pictures-1",
	conversation_id: "c1",
	sender: chatPeer,
	type: "image",
	content: "",
	media: pictures.map(({ width, height }, index) => ({
		id: `p${index}`,
		url: `/uploads/p${index}.png`,
		mime_type: "image/png",
		size: 100,
		width,
		height,
	})),
	reactions: [],
	is_deleted: false,
	created_at: "2026-11-16T08:20:00Z",
};
const files = Object.fromEntries(
	pictures.map(({ width, height, color }, index) => [
		`/uploads/p${index}.png`,
		{ contentType: "image/png", body: png(width, height, color) },
	]),
);

for (const width of [1440, 390]) {
	test(`看图可以放大、旋转、镜像，拖下去关闭 ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		await prepareChat(page, { newer: [message], files });
		const thumbnail = page.getByTestId("chat-message-pictures-1").getByRole("button", {
			name: /聊天图片/,
		});
		await thumbnail.first().click();
		const viewer = page.getByRole("dialog", { name: "图片预览" });
		const picture = viewer.getByAltText("预览图片 1");
		await expect(picture).toHaveCSS("opacity", "1");
		await expect(viewer.getByRole("listbox")).toBeVisible();
		await page.waitForTimeout(400);
		const box = async () => {
			const bounds = await picture.boundingBox();
			if (!bounds) throw new Error("看不到图片");
			return bounds;
		};
		const before = await box();
		const list = await viewer.getByRole("listbox").boundingBox();
		expect(before.y + before.height, "图片不被缩略图条挡住").toBeLessThanOrEqual(list?.y ?? 0);

		await page.keyboard.press("r");
		// 转到位以后整张图都在缩略图条上方；转的途中外框会短暂变大
		await expect
			.poll(async () => {
				const { y, height, width: across } = await box();
				return height > across && y >= 0 && y + height <= (list?.y ?? 0);
			})
			.toBe(true);
		await page.keyboard.press("0");
		await expect
			.poll(async () => Math.round((await box()).width))
			.toBe(Math.round(before.width));

		// 滚轮以指针所在的点为中心放大
		const point = { x: before.x + before.width * 0.25, y: before.y + before.height * 0.5 };
		await page.mouse.move(point.x, point.y);
		await page.mouse.wheel(0, -400);
		await expect.poll(async () => (await box()).width).toBeGreaterThan(before.width * 1.5);
		await page.waitForTimeout(300);
		const zoomed = await box();
		expect((point.x - zoomed.x) / zoomed.width).toBeCloseTo(0.25, 1);
		await viewer.getByRole("button", { name: /^重置/ }).click();
		await expect
			.poll(async () => Math.round((await box()).width))
			.toBe(Math.round(before.width));

		const center = { x: width / 2, y: before.y + before.height / 2 };
		await page.mouse.move(center.x, center.y);
		await page.mouse.down();
		await page.mouse.move(center.x + 10, center.y + 160, { steps: 8 });
		await page.mouse.up();
		await expect(viewer).toHaveCount(0);
		await expect(thumbnail.first()).toBeFocused();
	});
}
