import { expect, test } from "@playwright/test";
import { loadClient } from "./client";
import { authenticated, openClientPage } from "./support";

const traffic = new Map([
	["2026-11-10", 99],
	["2026-11-11", 150],
	["2026-11-12", 84],
]);

test.use({ viewport: { width: 1440, height: 960 }, reducedMotion: "reduce" });

test("30 日密集峰值彼此留白，全零日期仍可用键盘读取", async ({ context, page }) => {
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
						total: 1,
						draft: 0,
						scheduled: 0,
						published: 1,
						month_new: 0,
						top: [{ id: "one", slug: "one", title: "观测记录", views: 333 }],
					},
				},
			},
		}),
	);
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
