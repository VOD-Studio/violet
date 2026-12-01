import { expect, type Locator, test } from "@playwright/test";
import { PNG } from "pngjs";
import { loadClient } from "./client";
import { authenticated, openClientPage } from "./support";

test.use({ viewport: { width: 1440, height: 960 }, timezoneId: "UTC" });

test.beforeEach(async ({ context, page }) => {
	await loadClient(context);
	await authenticated(context, [
		"admin:access",
		"comment:view",
		"friendlink:view",
		"subscription:manage",
		"post:view",
	]);
	await context.route("**/api/v1/admin/stats/overview", (route) =>
		route.fulfill({
			json: {
				data: {
					today: "2026-12-01",
					total_views: 0,
					days: Array.from({ length: 60 }, (_, i) => ({
						date: new Date(Date.UTC(2026, 9, 3 + i)).toISOString().slice(0, 10),
						views: 0,
						comments: 0,
						published: 0,
						titles: [],
					})),
				},
			},
		}),
	);
	await context.route("**/api/v1/admin/stats/navigation?section=overview", (route) =>
		route.fulfill({
			json: {
				data: {
					counts: {
						"/admin/comments": 12,
						"/admin/friend-links": 0,
						"/admin/subscriptions": 0,
					},
					pending: { interaction: 12 },
				},
			},
		}),
	);
	await openClientPage(page, "/admin");
});

async function image(locator: Locator) {
	return PNG.sync.read(await locator.screenshot({ scale: "css", animations: "disabled" }));
}

function pixel(image: PNG, x: number, y: number) {
	return image.data.readUInt32BE((Math.floor(y) * image.width + Math.floor(x)) * 4);
}

function glyphPositions(link: Locator) {
	return link
		.locator("svg")
		.evaluateAll((icons) => icons.map((icon) => icon.getBoundingClientRect().x));
}

test("零项友链仍可进入；悬停与键盘聚焦只移动图标，不涂满队列或改变进度", async ({ page }) => {
	const card = page.getByRole("article", { name: "待处理" });
	const comments = card.getByRole("link", { name: /评论待审.*12/ });
	const friends = card.getByRole("link", { name: /友链申请.*0/ });
	const feeds = card.getByRole("link", { name: /订阅连续失败.*0/ });
	await expect(card).toContainText("3 类 · 12 项");
	await card.scrollIntoViewIfNeeded();
	await card.getByRole("heading").hover();
	const idle = await image(friends);
	const initial = await glyphPositions(friends);
	const stable = [comments, friends.getByText("0", { exact: true }), feeds];
	const boxes = await Promise.all(stable.map((locator) => locator.boundingBox()));
	for (const input of ["pointer", "keyboard"]) {
		if (input === "pointer") await friends.hover();
		else {
			await card.getByRole("heading").hover();
			await comments.focus();
			await expect.poll(() => glyphPositions(friends)).toEqual(initial);
			await page.keyboard.press("Tab");
			await expect(friends).toBeFocused();
		}
		await expect
			.poll(async () => {
				const positions = await glyphPositions(friends);
				return positions.some((x, i) => Math.abs(x - initial[i]) > 1);
			})
			.toBe(true);
		const active = await image(friends);
		expect([active.width, active.height]).toEqual([idle.width, idle.height]);
		// 这一竖切面同时经过行内留白和零值进度轨：伪元素铺底也会改变真实像素。
		const x = idle.width * 0.65;
		for (let y = 2; y < idle.height - 1; y++) {
			expect(pixel(active, x, y)).toBe(pixel(idle, x, y));
		}
		const track = idle.width * Math.ceil(idle.height * 0.75) * 4;
		expect(active.data.subarray(track).equals(idle.data.subarray(track))).toBe(true);
		expect(await Promise.all(stable.map((locator) => locator.boundingBox()))).toEqual(boxes);
	}
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/\/admin\/friend-links(?:\?|$)/);
	await expect(page.getByText("审核与管理站点友链", { exact: true })).toBeVisible();
});
