import { expect, test } from "@playwright/test";
import { prepareMessageDisplay } from "./chat-message-display-fixture";

test.use({ timezoneId: "UTC" });

for (const width of [1440, 390]) {
	test(`连续消息相连、读者头像在气泡外且操作不遮挡正文 ${width}`, async ({ page }, testInfo) => {
		await page.setViewportSize({ width, height: 1000 });
		await prepareMessageDisplay(page);
		const first = page.getByTestId("chat-message-m31");
		const boxOf = async (id: string) => {
			const box = await page
				.getByTestId(`chat-message-${id}`)
				.locator("[data-chat-bubble]")
				.boundingBox();
			if (!box) throw new Error(`缺少消息气泡 ${id}`);
			return box;
		};
		const [one, two, three] = [await boxOf("m31"), await boxOf("m32"), await boxOf("m33")];
		expect(two.y - (one.y + one.height)).toBeCloseTo(3, 0);
		expect(three.y - (two.y + two.height)).toBeCloseTo(3, 0);
		const corner = (id: string) =>
			page
				.getByTestId(`chat-message-${id}`)
				.locator("[data-chat-bubble]")
				.evaluate((bubble) => parseFloat(getComputedStyle(bubble).borderBottomRightRadius));
		expect([await corner("m31"), await corner("m32"), await corner("m33")]).toEqual([
			18, 18, 5,
		]);
		// 三个气泡和它们之间的两段水颈画在同一块水形里
		const skin = page
			.locator("[data-chat-group]", { has: first })
			.locator("[data-chat-bubble-skin]");
		expect(await skin.evaluate((element) => element.style.clipPath.match(/M/g)?.length)).toBe(
			5,
		);
		await expect(page.locator("[data-chat-bubble] time")).toHaveCount(0);
		await expect(page.getByText("11月16日 08:00")).toBeVisible();
		const mark = first.getByRole("button", { name: "林间读到这里", exact: true });
		const markBounds = await mark.boundingBox();
		if (!markBounds) throw new Error("缺少读者头像");
		expect(markBounds.x + markBounds.width).toBeLessThanOrEqual(one.x);
		const bot = page.getByTestId("chat-message-m34");
		const chipSurfaces = await bot.locator(".v-reaction__chip").evaluateAll((chips) =>
			chips.map((chip) => {
				let parent = chip.parentElement;
				let backdrop = "";
				while (parent) {
					const color = getComputedStyle(parent).backgroundColor;
					if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") {
						backdrop = color;
						break;
					}
					parent = parent.parentElement;
				}
				return {
					self: chip.getAttribute("aria-pressed") === "true",
					background: getComputedStyle(chip).backgroundColor,
					backdrop,
				};
			}),
		);
		const own = chipSurfaces.find((chip) => chip.self);
		if (!own) throw new Error("缺少本人回应样本");
		for (const other of chipSurfaces.filter((chip) => !chip.self)) {
			expect(other.background).not.toBe(other.backdrop);
			expect(other.background).not.toBe(own.background);
			expect(other.background).not.toBe("rgba(0, 0, 0, 0)");
		}
		await page.screenshot({
			path: testInfo.outputPath("message-groups.png"),
			animations: "disabled",
		});
		for (const [id, mine] of [
			["m30", false],
			["m31", true],
		] as const) {
			const item = page.getByTestId(`chat-message-${id}`);
			await item.hover();
			const more = item.getByRole("button", { name: "消息操作", exact: true });
			const bubble = await item.locator("[data-chat-bubble]").boundingBox();
			const button = await more.boundingBox();
			if (!bubble || !button) throw new Error("缺少消息操作入口");
			// 旁边放不下时叠到气泡上方，不会盖住这条的正文
			const beside = mine
				? button.x + button.width <= bubble.x
				: button.x >= bubble.x + bubble.width;
			expect(beside || button.y < bubble.y).toBe(true);
			await more.press("Enter");
			const menu = page.getByRole("menu");
			await expect(menu).toBeVisible();
			await expect(menu.getByRole("menuitem", { name: "编辑消息", exact: true })).toHaveCount(
				mine ? 1 : 0,
			);
			const items = menu.getByRole("menuitem");
			await expect(items.first()).toBeFocused();
			await page.keyboard.press("ArrowDown");
			await expect(items.nth(1)).toBeFocused();
			await page.keyboard.press("Escape");
			await expect(more).toBeFocused();
			await expect(menu).toHaveCount(0);
			await more.click();
			await expect(menu).toBeVisible();
			expect(await item.locator("[data-chat-bubble]").boundingBox()).toEqual(bubble);
			await menu.evaluate(async (element) => {
				await Promise.all(
					element
						.getAnimations({ subtree: true })
						.filter(
							(animation) =>
								animation.effect?.getComputedTiming().endTime !== Infinity,
						)
						.map((animation) => animation.finished.catch(() => {})),
				);
			});
			await page.mouse.click(2, 2);
			await page.mouse.move(width / 2, 10);
			await expect(menu).toBeHidden();
			await expect(more.locator("..")).toHaveCSS("opacity", "0");
		}
		await first.getByRole("button", { name: "消息操作", exact: true }).press("Enter");
		await page.getByRole("menuitem", { name: "1 人已读", exact: true }).click();
		const readers = page.getByRole("dialog", { name: "已读成员", exact: true });
		await expect(readers).toBeVisible();
		await readers.getByRole("button", { name: "提及 林间", exact: true }).click();
		const composer = page.getByRole("textbox", { name: "消息内容", exact: true });
		await expect(composer).toBeFocused();
		await expect(composer).toContainText("@林间");
		await first.hover();
		await first.getByRole("button", { name: "消息操作", exact: true }).click();
		await page.getByRole("menuitem", { name: "编辑消息", exact: true }).click();
		const editor = first.getByRole("textbox");
		await expect(editor).toBeFocused();
		await editor.press("Escape");
		const peer = page.getByTestId("chat-message-m30");
		await peer.hover();
		await peer.getByRole("button", { name: "消息操作", exact: true }).click();
		await page.getByRole("menuitem", { name: "回复消息", exact: true }).click();
		await expect(composer).toBeFocused();
		if (width === 390) {
			const session = await page.context().newCDPSession(page);
			await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
			const bubble = peer.locator("[data-chat-bubble]");
			await bubble.scrollIntoViewIfNeeded();
			const bounds = await bubble.boundingBox();
			if (!bounds) throw new Error("缺少长按消息");
			await session.send("Input.dispatchTouchEvent", {
				type: "touchStart",
				touchPoints: [{ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }],
			});
			await expect(page.getByRole("menu")).toBeVisible();
			await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			await page.getByRole("menu").press("Escape");
			await session.detach();
		}
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
			true,
		);
		await page.screenshot({
			path: testInfo.outputPath("message-actions.png"),
			animations: "disabled",
		});
	});
}
