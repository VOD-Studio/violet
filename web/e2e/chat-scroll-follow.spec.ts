import { expect, type Locator, test } from "@playwright/test";
import { chatPeer, prepareChat } from "./chat-harness";
import { prepareMessageDisplay } from "./chat-message-display-fixture";

const bottomDistance = (list: Locator) =>
	list.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);

const trackReactionFrames = async (anchor: Locator, message: Locator, expectedCount: number) =>
	anchor.evaluateHandle(
		(element, { messageTestID, expectedCount }) => ({
			result: (async () => {
				const target = document.querySelector(`[data-testid="${messageTestID}"]`);
				if (!target) throw new Error("缺少回应目标");
				const viewport = element.closest('[data-testid="chat-message-list"]');
				const positions: { top: number; scrollTop: number; height: number }[] = [];
				const initialTop = element.getBoundingClientRect().top;
				let maximumShift = 0;
				let settledFrames = 0;
				for (let frame = 0; frame < 180; frame += 1) {
					// rAF 早于 ResizeObserver；在该帧绘制后读取用户实际看到的位置。
					await new Promise<void>((resolve) =>
						requestAnimationFrame(() => setTimeout(resolve, 0)),
					);
					positions.push({
						top: element.getBoundingClientRect().top,
						scrollTop: viewport?.scrollTop ?? 0,
						height: viewport?.scrollHeight ?? 0,
					});
					maximumShift = Math.max(
						maximumShift,
						Math.abs(element.getBoundingClientRect().top - initialTop),
					);
					settledFrames =
						target.querySelectorAll("[data-chat-bud]").length === expectedCount
							? settledFrames + 1
							: 0;
					if (settledFrames >= 6) return { maximumShift, initialTop, positions };
				}
				throw new Error("回应更新未完成");
			})(),
		}),
		{ messageTestID: await message.getAttribute("data-testid"), expectedCount },
	);

/** 让位的弹簧停下；还在动时点击，Playwright 会改换滚动位置重试。 */
const settled = (list: Locator) =>
	expect(
		list.locator(
			"[data-chat-group][style*=translate], article[style*=translate], [data-chat-bud][style*=scale]",
		),
	).toHaveCount(0);

for (const width of [1440, 390]) {
	test(`新增和取消回应向上消化高度并保留下方消息 ${width}`, async ({ page }, testInfo) => {
		await page.setViewportSize({ width, height: 1000 });
		await prepareMessageDisplay(page, { withHistory: true });
		const list = page.getByTestId("chat-message-list");
		const last = page.getByTestId("chat-message-m35");
		await expect.poll(() => bottomDistance(list)).toBeLessThanOrEqual(2);
		const addReaction = async (message: Locator, anchor: Locator) => {
			await message.hover();
			await message.getByRole("button", { name: "添加回应", exact: true }).click();
			const picker = page.getByRole("toolbar", { name: "常用回应", exact: true });
			await expect(picker).toBeVisible();
			await picker.evaluate(async (element) => {
				const layer = element.parentElement;
				if (!layer) throw new Error("缺少回应浮层");
				await Promise.all(
					layer
						.getAnimations({ subtree: true })
						.filter(
							(animation) =>
								animation.effect?.getComputedTiming().endTime !== Infinity,
						)
						.map((animation) => animation.finished.catch(() => {})),
				);
			});
			if ((await bottomDistance(list)) <= 2) {
				await list.evaluate((element) => {
					element.scrollTop = element.scrollHeight - element.clientHeight - 2;
					element.dispatchEvent(new Event("scroll", { bubbles: true }));
				});
			}
			const frames = await trackReactionFrames(anchor, message, 1);
			await picker.getByRole("button", { name: /鼓掌/ }).click();
			await expect(message.locator("[data-chat-bud]")).toHaveCount(1);
			const sampled = await frames.evaluate((probe) => probe.result);
			expect(sampled.maximumShift, JSON.stringify(sampled)).toBeLessThanOrEqual(1);
			await frames.dispose();
		};
		const growing = page.getByTestId("chat-message-m31");
		await addReaction(growing, last);
		await expect
			.poll(() =>
				growing
					.locator("[data-chat-message-footer]")
					.evaluate((element) => element.clientHeight),
			)
			.toBeGreaterThanOrEqual(28);
		await expect.poll(() => bottomDistance(list)).toBeLessThanOrEqual(2);
		await page.screenshot({
			path: testInfo.outputPath("reaction-bottom-anchor.png"),
			animations: "disabled",
		});

		const bottomTop = await list.evaluate((element) => element.scrollTop);
		await list.hover();
		await page.mouse.wheel(0, -240);
		await expect
			.poll(() => list.evaluate((element) => element.scrollTop))
			.toBeLessThan(bottomTop - 150);
		const reading = page.getByTestId("chat-message-m29");
		const following = page.getByTestId("chat-message-m30");
		// 输入栏浮在列表上，悬停会把被它挡住的消息滚出来，先做完再记位置
		await settled(list);
		await reading.hover();
		const readingBefore = await reading.locator("[data-chat-bubble]").boundingBox();
		const followingBefore = await following.locator("[data-chat-bubble]").boundingBox();
		if (!readingBefore || !followingBefore) throw new Error("缺少连续历史消息");
		const historyDistance = await bottomDistance(list);
		const followingDisplacement = () =>
			following
				.locator("[data-chat-bubble]")
				.evaluate(
					(element, previousTop) =>
						Math.abs(element.getBoundingClientRect().top - previousTop),
					followingBefore.y,
				);
		await addReaction(reading, following);
		await expect
			.poll(() =>
				reading
					.locator("[data-chat-message-footer]")
					.evaluate((element) => element.clientHeight),
			)
			.toBeGreaterThanOrEqual(28);
		await expect.poll(followingDisplacement).toBeLessThanOrEqual(1);
		await expect
			.poll(() =>
				reading
					.locator("[data-chat-bubble]")
					.evaluate((element) => element.getBoundingClientRect().top),
			)
			.toBeLessThan(readingBefore.y - 1);
		await expect
			.poll(async () => Math.abs((await bottomDistance(list)) - historyDistance))
			.toBeLessThanOrEqual(1);
		await settled(list);
		const removalFrames = await trackReactionFrames(following, reading, 0);
		// 直接点坐标；locator 的点击重试时会自己滚动列表，盖住要量的位移
		const bud = await reading.locator("[data-chat-bud]").boundingBox();
		if (!bud) throw new Error("缺少要取消的回应");
		await page.mouse.click(bud.x + bud.width / 2, bud.y + bud.height / 2);
		await expect(reading.locator("[data-chat-bud]")).toHaveCount(0);
		const removalSampled = await removalFrames.evaluate((probe) => probe.result);
		expect(removalSampled.maximumShift, JSON.stringify(removalSampled)).toBeLessThanOrEqual(1);
		await removalFrames.dispose();
		await expect.poll(followingDisplacement).toBeLessThanOrEqual(1);
		await expect
			.poll(() =>
				reading
					.locator("[data-chat-bubble]")
					.evaluate(
						(element, previousTop) =>
							Math.abs(element.getBoundingClientRect().top - previousTop),
						readingBefore.y,
					),
			)
			.toBeLessThanOrEqual(1);
		await expect
			.poll(async () => Math.abs((await bottomDistance(list)) - historyDistance))
			.toBeLessThanOrEqual(1);
		await page.screenshot({
			path: testInfo.outputPath("reaction-history-anchor.png"),
			animations: "disabled",
		});
	});
}

/** 一批未读，中间夹着没写尺寸的竖图：先占一块，加载完再撑高。 */
const unread = Array.from({ length: 24 }, (_, index) => ({
	id: `u${index}`,
	conversation_id: "c1",
	sender: chatPeer,
	type: index % 4 === 1 ? "image" : "text",
	content: index % 4 === 1 ? "" : `未读 ${index}：${"这一条长一点。".repeat(8)}`,
	media:
		index % 4 === 1
			? [
					{
						id: `f${index}`,
						url: `/uploads/${index}.svg`,
						mime_type: "image/svg+xml",
						size: 1,
					},
				]
			: undefined,
	reactions: [],
	is_deleted: false,
	created_at: new Date(Date.UTC(2026, 10, 16, 9, 0, index)).toISOString(),
}));

test("进入未读多的会话直接停在第一条未读，图片撑开后也不挪走", async ({ page }) => {
	let release = () => {};
	const image = {
		contentType: "image/svg+xml",
		body: Buffer.from(
			'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="teal"/></svg>',
		),
		ready: new Promise<void>((resolve) => {
			release = resolve;
		}),
	};
	await prepareChat(page, {
		newer: unread,
		unread: unread.length,
		files: Object.fromEntries(unread.map((_, index) => [`/uploads/${index}.svg`, image])),
	});
	const list = page.getByTestId("chat-message-list");
	const divider = page.locator("[data-chat-unread-divider]");
	const fromTop = async () => {
		const [box, frame] = await Promise.all([divider.boundingBox(), list.boundingBox()]);
		return Math.abs((box?.y ?? Number.NaN) - (frame?.y ?? 0) - 24);
	};
	await expect.poll(fromTop).toBeLessThan(24);
	const height = () => list.evaluate((element) => element.scrollHeight);
	const before = await height();
	release();
	// 屏幕外的图片等看到才加载，撑高了就算数
	await expect.poll(height).toBeGreaterThan(before + 100);
	await settled(list);
	expect(await fromTop()).toBeLessThan(24);
});

test("离底部再远，点一下也只滑最后一屏", async ({ page }) => {
	await prepareMessageDisplay(page, { withHistory: true });
	const list = page.getByTestId("chat-message-list");
	await expect.poll(() => bottomDistance(list)).toBeLessThanOrEqual(2);
	await list.hover();
	await page.mouse.wheel(0, -20_000);
	await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(0);
	const button = page.getByRole("button", { name: "回到底部", exact: true });
	await button.click();
	const farthest = await list.evaluate(
		(element) =>
			(element.scrollHeight - element.scrollTop - element.clientHeight) /
			element.clientHeight,
	);
	expect(farthest).toBeLessThanOrEqual(1);
	await expect.poll(() => bottomDistance(list)).toBeLessThanOrEqual(2);
});
