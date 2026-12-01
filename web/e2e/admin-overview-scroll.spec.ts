import { expect, test } from "@playwright/test";
import { PNG } from "pngjs";
import { loadClient } from "./client";
import { authenticated, openClientPage } from "./support";

function pixel(image: PNG, x: number, y: number) {
	const offset = (Math.floor(y) * image.width + Math.floor(x)) * 4;
	return [...image.data.subarray(offset, offset + 3)];
}

const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));

for (const width of [1280, 390]) {
	test(`概览 ${width}px：卡片滚入标题下方渐隐，工具条与分区轨保持原位`, async ({
		page,
		context,
	}) => {
		await page.setViewportSize({ width, height: 640 });
		if (width === 390) {
			await page.emulateMedia({ reducedMotion: "reduce" });
			await context.addInitScript(() => localStorage.setItem("theme", "dark"));
		}
		await loadClient(context);
		await authenticated(context, ["admin:access", "comment:view"]);
		await context.route("**/api/v1/admin/stats/overview", (route) =>
			route.fulfill({
				json: {
					data: {
						today: "2026-12-01",
						total_views: 60,
						days: Array.from({ length: 60 }, (_, index) => ({
							date: new Date(Date.UTC(2026, 9, 3 + index)).toISOString().slice(0, 10),
							views: 1,
							comments: 0,
							published: 0,
							titles: [],
						})),
					},
				},
			}),
		);
		await openClientPage(page, "/admin");
		const card = page.getByRole("region", { name: "关键指标" }).getByRole("article").first();
		const header = page
			.locator("header")
			.filter({ has: page.getByRole("heading", { name: "概览", level: 1 }) });
		const rail = page.getByRole("navigation", { name: "后台分区" });
		await card.evaluate(async (el) => {
			await Promise.all(el.getAnimations().map((motion) => motion.finished));
		});
		const [bar, first, track] = await Promise.all([
			header.boundingBox(),
			card.boundingBox(),
			rail.boundingBox(),
		]);
		if (!bar || !first || !track) throw new Error("缺少概览标题、首张卡片或分区轨");
		const bottom = bar.y + bar.height;
		expect(first.y - bottom).toBeCloseTo(16, 0);
		if (width === 390) await expect(page.locator("html")).toHaveClass(/dark/);
		const axes = await card.evaluate((el) => {
			let scrollable = 0;
			for (let p = el.parentElement; p; p = p.parentElement) {
				if (
					/(auto|scroll)/.test(getComputedStyle(p).overflowY) &&
					p.scrollHeight > p.clientHeight
				)
					scrollable++;
			}
			return scrollable;
		});
		expect(axes).toBe(1);

		// 卡片左内边距没有文字；分别采集裸卡、空顶栏和卡片进入渐层后的实际合成色。
		const x = first.x + 12;
		const y = bottom - 6;
		const topImage = PNG.sync.read(await page.screenshot({ scale: "css" }));
		const canvas = pixel(topImage, x, y);
		const plain = pixel(topImage, x, first.y + 42);
		const contrast = distance(canvas, plain);
		expect(contrast).toBeGreaterThan(2);
		await page.mouse.move(x, first.y + 42);
		await page.mouse.wheel(0, Math.round(first.y - bar.y - 14));
		await expect
			.poll(() => card.evaluate((el) => el.getBoundingClientRect().top))
			.toBeCloseTo(bar.y + 14, 0);
		const underGlass = await card.evaluate(
			(el, point) => {
				const stack = document.elementsFromPoint(point.x, point.y);
				return (
					stack[0]?.closest("header") != null && stack.some((layer) => el.contains(layer))
				);
			},
			{ x, y },
		);
		expect(underGlass).toBe(true);
		const blend = pixel(PNG.sync.read(await page.screenshot({ scale: "css" })), x, y);
		expect(distance(canvas, blend)).toBeLessThan(contrast);
		expect(distance(plain, blend)).toBeLessThan(contrast);
		expect(await header.boundingBox()).toEqual(bar);
		expect(await rail.boundingBox()).toEqual(track);
		expect(await page.evaluate(() => window.scrollY)).toBe(0);

		const search = header.getByRole("button", { name: "搜索与跳转" });
		await header.getByRole("heading").focus();
		await page.keyboard.press("Tab");
		await expect(search).toBeFocused();
		await search.press("Enter");
		await expect(page.getByRole("dialog").getByRole("combobox")).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("dialog")).not.toBeVisible();

		const period = page.getByRole("radio", { name: "7 天" });
		await period.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
		expect(
			await period.evaluate((el) => el.getBoundingClientRect().top),
		).toBeGreaterThanOrEqual(bottom + 4);
		await page.mouse.move(x, bottom + 40);
		await page.mouse.wheel(0, -3000);
		await expect
			.poll(() => card.evaluate((el) => el.getBoundingClientRect().top))
			.toBe(first.y);
	});
}
