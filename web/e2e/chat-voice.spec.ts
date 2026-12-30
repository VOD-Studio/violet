import { expect, type Locator, test } from "@playwright/test";
import { chatPeer, prepareChat } from "./chat-harness";

// 用浏览器自带的假麦克风，录音、解码和试听都走真实接口
test.use({
	permissions: ["microphone"],
	launchOptions: {
		args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
	},
});

/** 一秒一个响度的单声道 WAV。 */
function wav(seconds: number): Buffer {
	const rate = 16000;
	const data = Buffer.alloc(44 + seconds * rate * 2);
	data.write("RIFF", 0);
	data.writeUInt32LE(data.length - 8, 4);
	data.write("WAVEfmt ", 8);
	data.writeUInt32LE(16, 16);
	data.writeUInt16LE(1, 20);
	data.writeUInt16LE(1, 22);
	data.writeUInt32LE(rate, 24);
	data.writeUInt32LE(rate * 2, 28);
	data.writeUInt16LE(2, 32);
	data.writeUInt16LE(16, 34);
	data.write("data", 36);
	data.writeUInt32LE(data.length - 44, 40);
	for (let i = 0; i < seconds * rate; i++) {
		const loudness = 2000 + ((Math.floor(i / rate) * 7919) % 12000);
		data.writeInt16LE(Math.round(Math.sin(i / 12) * loudness), 44 + i * 2);
	}
	return data;
}

const body = wav(12);
const voice = {
	id: "voice-1",
	conversation_id: "c1",
	sender: chatPeer,
	type: "voice",
	content: "这是语音里说的话，默认不显示，点了按钮才展开，长一点好看出换行。",
	media: [{ id: "f1", url: "/uploads/voice.wav", mime_type: "audio/wav", size: body.length }],
	reactions: [],
	is_deleted: false,
	created_at: "2026-11-16T08:20:00Z",
};
const remoteURL =
	"/api/v1/chat/conversations/c1/messages/voice-2/federated-media/voice2%40other.example";
// 外站语音浏览器解不开、大小也没给时，仍要是一条能点的语音
const remoteVoice = {
	...voice,
	id: "voice-2",
	sender: {
		...chatPeer,
		id: "remote",
		username: "remote",
		display_name: "外站朋友",
		federation_id: "remote@other.example",
	},
	content: "外站语音附带的文字",
	media: [{ id: "voice2@other.example", url: remoteURL, mime_type: "audio/ogg", size: 0 }],
	created_at: "2026-11-16T08:21:00Z",
};
const files = {
	"/uploads/voice.wav": { contentType: "audio/wav", body },
	[remoteURL]: { contentType: "audio/ogg", body: Buffer.from("not audio") },
};

test("外站语音读不到波形时仍是语音气泡", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await prepareChat(page, { newer: [voice, remoteVoice], files });
	const message = page.getByTestId("chat-message-voice-2");
	await expect(message.locator("[data-chat-voice-bubble]")).toBeVisible();
	await expect(message.getByRole("button", { name: /播放语音|重新加载语音/ })).toBeVisible();
	const text = message.getByText("外站语音附带的文字");
	await expect(text).toBeHidden();
	await message.getByRole("button", { name: "显示语音文字" }).click();
	await expect(text).toBeVisible();
});

async function box(locator: Locator) {
	const bounds = await locator.boundingBox();
	if (!bounds) throw new Error("元素不可见");
	return bounds;
}

for (const width of [1440, 390, 320]) {
	test(`语音气泡文字默认收起，展开时宽度不变 ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		await prepareChat(page, { newer: [voice], files });
		const message = page.getByTestId("chat-message-voice-1");
		const bubble = message.locator("[data-chat-bubble]");
		const text = message.getByText("这是语音里说的话", { exact: false });
		await expect(message.getByText("0:12", { exact: true })).toBeVisible();
		await expect(text).toBeHidden();
		// 波形解码完成后竖线有了高度
		await expect
			.poll(() =>
				message
					.locator("path[stroke]")
					.first()
					.evaluate((path) => (path as SVGPathElement).getBBox().height),
			)
			.toBeGreaterThan(8);
		const closed = await box(bubble);
		expect(closed.x + closed.width).toBeLessThanOrEqual(width);
		await message.getByRole("button", { name: "显示语音文字" }).click();
		await expect(text).toBeVisible();
		const open = await box(bubble);
		expect(Math.abs(open.width - closed.width)).toBeLessThanOrEqual(1);
		expect(open.height).toBeGreaterThan(closed.height);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			width,
		);
	});
}

test("鼠标点一下录音，输入栏高度和按钮位置不变，暂停后可以试听", async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await prepareChat(page);
	const shell = page.locator('[data-slot="rich-text-input"]');
	const mic = page.getByRole("button", { name: "录制语音", exact: true });
	const idle = { shell: await box(shell), action: await box(mic) };
	await mic.click();
	const send = page.getByRole("button", { name: "发送语音", exact: true });
	await expect(page.getByText("0:01", { exact: true })).toBeVisible();
	expect((await box(shell)).height).toBe(idle.shell.height);
	expect(await box(send)).toEqual(idle.action);
	await page.getByRole("button", { name: "暂停录音" }).click();
	const listen = page.getByRole("button", { name: "试听录音" });
	await expect(listen).toBeEnabled();
	await listen.click();
	await expect(page.getByRole("button", { name: "暂停试听" })).toBeVisible();
	expect((await box(shell)).height).toBe(idle.shell.height);
	await page.getByRole("button", { name: "删除录音" }).click();
	await expect(mic).toBeFocused();
	expect(await box(mic)).toEqual(idle.action);
	// 尘埃散完后画布自己清掉
	await expect(page.locator("body > canvas")).toHaveCount(0);
});

test("切换会话时录音留在原会话，回来还能试听和接着录", async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await prepareChat(page, { others: [{ id: "c2", title: "第二个群" }] });
	await page.getByRole("button", { name: "录制语音", exact: true }).click();
	await expect(page.getByText("0:01", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: /第二个群/ }).click();
	await expect(page.getByRole("button", { name: "录制语音", exact: true })).toBeVisible();
	const row = page.getByRole("button", { name: /回归群聊/ }).first();
	await expect(row).toContainText(/草稿：\s*语音 0:0\d/);
	await row.click();
	await expect(page.getByRole("button", { name: "试听录音" })).toBeEnabled();
	await page.getByRole("button", { name: "继续录音" }).click();
	await expect(page.getByRole("button", { name: "暂停录音" })).toBeEnabled();
});

test.describe("触屏", () => {
	test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

	test("按住录音，左滑取消，上滑锁定", async ({ page }) => {
		await prepareChat(page);
		const mic = page.getByRole("button", { name: "录制语音", exact: true });
		const { x, y, width, height } = await box(mic);
		const center = { x: x + width / 2, y: y + height / 2 };
		const touch = await page.context().newCDPSession(page);
		const press = (point: { x: number; y: number }) =>
			touch.send("Input.dispatchTouchEvent", {
				type: "touchStart",
				touchPoints: [{ ...point, radiusX: 10, radiusY: 10 }],
			});
		const move = (point: { x: number; y: number }) =>
			touch.send("Input.dispatchTouchEvent", {
				type: "touchMove",
				touchPoints: [{ ...point, radiusX: 10, radiusY: 10 }],
			});
		const lift = () =>
			touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

		await press(center);
		await expect(page.getByText("左滑取消")).toBeVisible();
		await expect(page.locator("[data-voice-hold]")).toBeAttached();
		await expect(page.getByText("0:01", { exact: true })).toBeVisible();
		await move({ x: center.x - 60, y: center.y });
		await move({ x: center.x - 130, y: center.y });
		await expect(page.getByText("左滑取消")).toHaveCount(0);
		await lift();
		await expect(mic).toBeVisible();

		await press(center);
		await expect(page.getByText("0:01", { exact: true })).toBeVisible();
		await move({ x: center.x, y: center.y - 50 });
		await move({ x: center.x, y: center.y - 90 });
		await lift();
		await expect(page.getByRole("button", { name: "暂停录音" })).toBeVisible();
		await expect(page.getByRole("button", { name: "发送语音", exact: true })).toBeVisible();
		await expect(page.locator("[data-voice-hold]")).toHaveCount(0);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
	});
});
