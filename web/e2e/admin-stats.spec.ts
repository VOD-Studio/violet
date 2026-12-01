import { expect, test } from "@playwright/test";
import { loadClient } from "./client";
import { authenticated, openClientPage } from "./support";

const traffic = new Map([
	["2026-11-10", 99],
	["2026-11-11", 150],
	["2026-11-12", 84],
]);

test.use({ viewport: { width: 1440, height: 960 }, reducedMotion: "reduce" });

test.beforeEach(async ({ context }) => {
	await loadClient(context);
	await authenticated(context, ["admin:access", "post:view", "comment:view"]);
	const days = Array.from({ length: 60 }, (_, index) => {
		const date = new Date(Date.UTC(2026, 9, 3 + index)).toISOString().slice(0, 10);
		return { date, views: traffic.get(date) ?? 0, comments: 0, published: 0, titles: [] };
	});
	await context.route("**/api/v1/admin/stats/overview", (route) =>
		route.fulfill({
			json: {
				data: {
					today: "2026-12-01",
					days,
					total_views: 333,
					posts: {
						total: 2,
						draft: 0,
						scheduled: 0,
						published: 2,
						month_new: 0,
						top: [
							{ id: "one", slug: "one", title: "观测记录", views: 222 },
							{ id: "two", slug: "two", title: "更新日志", views: 111 },
						],
					},
				},
			},
		}),
	);
});

test("30 日密集峰值彼此留白，全零日期仍可用键盘读取", async ({ page }) => {
	await openClientPage(page, "/admin");
	const views = page.getByRole("group", { name: "每日浏览" });
	const reading = page.getByRole("group", { name: "时间轴读数" });
	const [left, peak, right] = await Promise.all(
		[...traffic].map(([date, count]) =>
			views
				.getByRole("button", { name: `${date}，${count} 次浏览` })
				.locator('[aria-hidden="true"]')
				.evaluate((dot) => {
					const { left, right, width } = dot.getBoundingClientRect();
					return { left, right, width };
				}),
		),
	);
	expect(peak.left - left.right).toBeGreaterThan(2);
	expect(right.left - peak.right).toBeGreaterThan(2);
	expect(peak.width).toBeGreaterThan(left.width);
	expect(left.width).toBeGreaterThan(right.width);
	await expect(reading).toContainText("150 次浏览");

	await page.getByRole("radio", { name: "7 天" }).click();
	await expect(reading).not.toContainText("峰值");
	const today = views.getByRole("button", { name: "2026-12-01，0 次浏览" });
	await expect(today.locator('[aria-hidden="true"]')).not.toBeVisible();
	await page.keyboard.press("Tab");
	await expect(today).toBeFocused();
	await expect(reading).toContainText("0 次浏览");
	await page.keyboard.press("ArrowLeft");
	await expect(reading.locator("time")).toHaveAttribute("datetime", "2026-11-30");
});

test("半环沿半径抽出并显示本篇读数，其他图例保持可读", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await openClientPage(page, "/admin");
	const distribution = page.getByRole("article", { name: "浏览去向" });
	const arc = distribution.getByRole("img");
	const first = distribution.getByRole("link", { name: /观测记录/ });
	const second = distribution.getByRole("link", { name: /更新日志/ });
	await expect(first).toBeVisible();
	await arc.evaluate((svg) =>
		Promise.all(svg.getAnimations({ subtree: true }).map((animation) => animation.finished)),
	);
	const wedge = arc.locator("g").first();
	const resting = await wedge.boundingBox();
	if (!resting) throw new Error("文章没有可见扇区");
	// 坐标在两圈点之间；若只让圆点命中，经过这条弧线就会退回总览。
	const sector = { position: { x: 75, y: 75 } };
	await Promise.all([
		arc.evaluate(
			(svg) =>
				new Promise<void>((resolve) => {
					svg.addEventListener("transitionrun", () => resolve(), { once: true });
				}),
		),
		arc.hover(sector),
	]);
	await expect(arc).toHaveAccessibleName(/高亮：观测记录/);
	const otherRow = distribution.getByRole("listitem").filter({ hasText: "更新日志" });
	await expect(otherRow).toHaveCSS("opacity", "1");
	await expect(distribution.getByText("本篇浏览", { exact: true })).toBeVisible();
	await expect(distribution.locator(".overview-article-center b")).toHaveText("222");
	await expect
		.poll(() => wedge.evaluate((group) => group.getBoundingClientRect().x))
		.toBeLessThan(resting.x - 1);
	await expect
		.poll(() => wedge.evaluate((group) => group.getBoundingClientRect().y))
		.toBeLessThan(resting.y - 1);
	await first.hover();
	await first.focus();
	await first.press("Tab");
	await expect(second).toBeFocused();
	await expect(arc).toHaveAccessibleName(/高亮：更新日志/);
	await expect(distribution.locator(".overview-article-center b")).toHaveText("111");
	await page.emulateMedia({ reducedMotion: "reduce" });
	await arc.hover(sector);
	await expect(arc).toHaveAccessibleName(/高亮：观测记录/);
	expect(await arc.evaluate((svg) => svg.getAnimations({ subtree: true }).length)).toBe(0);
	await distribution.getByRole("heading").hover();
	await expect(arc).toHaveAccessibleName(/高亮：更新日志/);
});

test("跨日期共用一根游标，键盘和减弱动态都定位到当前读数", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await openClientPage(page, "/admin");
	const days = page.getByRole("group", { name: "每日浏览" });
	const start = days.getByRole("button", { name: "2026-11-10，99 次浏览" });
	const end = days.getByRole("button", { name: "2026-11-12，84 次浏览" });
	const cursor = page.locator(".overview-timeline-cursor");
	await start.hover();
	await expect(cursor).toBeVisible();
	await Promise.all([
		cursor.evaluate(
			(el) =>
				new Promise<void>((resolve) => {
					el.addEventListener("transitionrun", () => resolve(), { once: true });
				}),
		),
		end.hover(),
	]);
	const box = await end.boundingBox();
	if (!box) throw new Error("当前日期不可见");
	await expect
		.poll(() => cursor.evaluate((el) => el.getBoundingClientRect().x))
		.toBeCloseTo(box.x, 0);
	await page.emulateMedia({ reducedMotion: "reduce" });
	await end.focus();
	await page.keyboard.press("ArrowLeft");
	const peak = days.getByRole("button", { name: "2026-11-11，150 次浏览" });
	await expect(peak).toBeFocused();
	const active = await peak.boundingBox();
	if (!active) throw new Error("键盘日期没有命中区域");
	expect(await cursor.evaluate((el) => el.getBoundingClientRect().x)).toBeCloseTo(active.x, 0);
	expect(await cursor.evaluate((el) => el.getAnimations().length)).toBe(0);
});
