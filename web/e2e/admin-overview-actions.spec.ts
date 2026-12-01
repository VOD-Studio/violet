import { expect, type Locator, test } from "@playwright/test";
import { PNG } from "pngjs";
import { loadClient } from "./client";
import { authenticated, openClientPage } from "./support";

const posts = [
	{ id: "tue", title: "周二站务", scheduled_at: "2026-12-01T09:00:00.000Z" },
	{ id: "wed", title: "周三手记", scheduled_at: "2026-12-02T09:00:00.000Z" },
];

test.use({ viewport: { width: 1440, height: 960 }, timezoneId: "UTC" });

test.beforeEach(async ({ context, page }) => {
	await page.clock.setFixedTime(new Date("2026-12-01T08:00:00Z"));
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
	await context.route(/\/api\/v1\/admin\/posts\?/, (route) => {
		const params = new URL(route.request().url()).searchParams;
		if (params.get("status") !== "scheduled") return route.fallback();
		const from = Date.parse(params.get("scheduled_from") ?? "");
		const before = Date.parse(params.get("scheduled_before") ?? "");
		const data = posts.filter(({ scheduled_at }) => {
			const time = Date.parse(scheduled_at);
			return from <= time && time < before;
		});
		return route.fulfill({
			json: {
				data,
				meta: {
					pagination: {
						page: 1,
						limit: 7,
						total: data.length,
						total_pages: data.length ? 1 : 0,
					},
				},
			},
		});
	});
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

function expectUnderline(selected: PNG, neutral: PNG) {
	expect([selected.width, selected.height]).toEqual([neutral.width, neutral.height]);
	let left = selected.width;
	let right = -1;
	let top = selected.height;
	let bottom = -1;
	for (let y = Math.ceil(selected.height * 0.75); y < selected.height; y++) {
		for (let x = 0; x < selected.width; x++) {
			if (pixel(selected, x, y) === pixel(neutral, x, y)) continue;
			left = Math.min(left, x);
			right = Math.max(right, x);
			top = Math.min(top, y);
			bottom = y;
		}
	}
	expect(right - left).toBeGreaterThan(Math.max(2, (bottom - top) * 2));
	expect(right - left).toBeLessThan(selected.width * 0.85);
	expect(Math.abs((left + right) / 2 - selected.width / 2)).toBeLessThan(2);
}

test("发布日程：今天与选中独立，方向键只移动焦点，Enter 可切回全周", async ({ page }) => {
	const card = page.getByRole("article", { name: "发布日程" });
	const week = card.getByRole("group", { name: "按本周日期筛选" });
	const days = week.getByRole("button");
	const tuesday = days.nth(1);
	const wednesday = days.nth(2);
	const footer = card.getByRole("link", { name: "查看全部定时文章" });
	await expect(card).toContainText("本周 2 篇");
	await expect(days).toHaveCount(7);
	expect(
		await days.evaluateAll((items) => items.every((item) => item instanceof HTMLButtonElement)),
	).toBe(true);
	await expect(week.locator('[aria-current="date"]')).toHaveCount(1);
	await expect(tuesday).toHaveAttribute("aria-current", "date");
	await expect(week.getByRole("button", { pressed: true })).toHaveCount(1);
	await expect(tuesday).toHaveAttribute("aria-pressed", "true");
	await expect(card.getByText(posts[0].title)).toBeVisible();
	await card.scrollIntoViewIfNeeded();
	const todaySelected = await image(tuesday);
	await wednesday.click();
	await card.getByRole("heading").hover();
	await footer.focus();
	await expect(card.getByText(posts[1].title)).toBeVisible();
	await expect(card.getByText(posts[0].title)).toHaveCount(0);
	await expect(week.getByRole("button", { pressed: true })).toHaveCount(1);
	await expect(wednesday).toHaveAttribute("aria-pressed", "true");
	await expect(tuesday).toHaveAttribute("aria-current", "date");
	const chosen = await image(wednesday);
	const todayNeutral = await image(tuesday);
	expectUnderline(todaySelected, todayNeutral);
	// 两个日期都不能像两枚实心药丸：在数字左侧采样，对照同排空白日。
	const thursday = await image(days.nth(3));
	for (const day of [todayNeutral, chosen]) {
		expect(pixel(day, day.width * 0.12, day.height / 2)).toBe(
			pixel(thursday, thursday.width * 0.12, thursday.height / 2),
		);
	}
	await wednesday.focus();
	await page.keyboard.press("ArrowLeft");
	await page.keyboard.press("ArrowLeft");
	await expect(days.first()).toBeFocused();
	await expect(wednesday).toHaveAttribute("aria-pressed", "true");
	await expect(card.getByText(posts[1].title)).toBeVisible();
	const unclipped = await days.first().evaluate((button) => {
		const rect = button.getBoundingClientRect();
		const style = getComputedStyle(button);
		const bleed =
			Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
		if (!button.matches(":focus-visible") || !Number.parseFloat(style.outlineWidth))
			return false;
		for (let parent = button.parentElement; parent; parent = parent.parentElement) {
			const clip = parent.getBoundingClientRect();
			const { overflowX, overflowY } = getComputedStyle(parent);
			if (
				overflowX !== "visible" &&
				(rect.left - bleed < clip.left || rect.right + bleed > clip.right)
			)
				return false;
			if (
				overflowY !== "visible" &&
				(rect.top - bleed < clip.top || rect.bottom + bleed > clip.bottom)
			)
				return false;
		}
		return true;
	});
	expect(unclipped).toBe(true);
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("ArrowRight");
	await expect(wednesday).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(week.getByRole("button", { pressed: true })).toHaveCount(0);
	await expect(card.getByText(posts[0].title)).toBeVisible();
	await expect(card.getByText(posts[1].title)).toBeVisible();
	await footer.focus();
	expectUnderline(chosen, await image(wednesday));
	await tuesday.press("Enter");
	await expect(tuesday).toHaveAttribute("aria-pressed", "true");
	await tuesday.press("ArrowRight");
	await page.keyboard.press("Enter");
	expect(await week.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
	await expect(wednesday).toHaveAttribute("aria-pressed", "true");
});
