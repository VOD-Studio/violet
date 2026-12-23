import { type BrowserContext, expect, type Locator, test } from "@playwright/test";
import { PNG } from "pngjs";
import { loadClient } from "./client";
import { authenticated, openClientPage } from "./support";

async function operator(context: BrowserContext, permissions: string[]) {
	await loadClient(context);
	await authenticated(context, permissions);
}

function pixel(image: PNG, x: number, y: number) {
	return image.data.readUIntBE((Math.floor(y) * image.width + Math.floor(x)) * 4, 3);
}

async function rowFill(row: Locator) {
	const image = PNG.sync.read(await row.screenshot({ scale: "css" }));
	// 内侧 8px 不经过图标、文本或聚焦环，读到最终合成的行底色。
	return pixel(image, 8, image.height / 2);
}

async function rowGap(before: Locator, after: Locator) {
	const [a, b] = await Promise.all([before.boundingBox(), after.boundingBox()]);
	if (!a || !b) throw new Error("相邻栏目未显示");
	return b.y - a.y - a.height;
}

test("桌面分区预览不换页，进入写作临时让出空间，后退恢复原书签与焦点", async ({
	context,
	page,
}) => {
	await operator(context, ["*"]);
	await openClientPage(page, "/admin/logs?scope=old#events");
	const rail = page.getByRole("navigation", { name: "后台分区" });
	await expect(page).toHaveURL(/\/admin\/system\?tab=logs/);
	const original = page.url();
	await expect(page.getByRole("heading", { level: 1, name: "系统" })).toBeVisible();
	await rail.getByRole("button", { name: "互动" }).click();
	await expect(page.getByRole("region", { name: "互动分区", exact: true })).toBeVisible();
	await expect(page).toHaveURL(original);
	await rail.getByRole("button", { name: "内容" }).click();
	const content = page.getByRole("region", { name: "内容分区", exact: true });
	await content.getByRole("link", { name: /写文章/ }).click();
	await expect(page.getByRole("heading", { level: 1, name: "新建文章" })).toBeFocused();
	await expect(content).toHaveCount(0);
	await rail.getByRole("button", { name: "展开侧边栏" }).click();
	await expect(content).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(original);
	await expect(page.getByRole("heading", { level: 1, name: "系统" })).toBeFocused();
	await expect(page.getByRole("region", { name: "管理分区", exact: true })).toBeVisible();
	await expect(rail.getByRole("button", { name: "管理" })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
});

test("权限与成员之间切页和后退，不重挂目录、不重播行入场", async ({ page, context }) => {
	await page.setViewportSize({ width: 1280, height: 570 });
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await operator(context, ["*"]);
	await openClientPage(page, "/admin/permissions");
	const menu = page.getByRole("region", { name: "管理栏目", exact: true });
	const members = menu.getByRole("link", { name: /^用户与角色/ });
	const permissions = menu.getByRole("link", { name: /^权限定义/ });
	const settings = menu.getByRole("link", { name: "设置", exact: true });
	const personas = menu.getByRole("link", { name: /^人设/ });
	await menu.locator("summary").filter({ hasText: "人设与聊天" }).click();
	await expect(personas).toBeVisible();
	await expect.poll(() => rowGap(members, permissions)).toBeCloseTo(4);
	await expect.poll(() => rowGap(permissions, settings)).toBeCloseTo(4);
	await members.hover();
	await page.mouse.wheel(0, 44);
	await expect.poll(() => menu.evaluate((el) => el.scrollTop)).toBe(44);
	const original = await members.evaluateHandle(async (role) => {
		const group = role.closest("details");
		const viewport = group?.closest("[role=region]");
		if (!group?.open || !(viewport instanceof HTMLElement)) throw new Error("成员栏目未展开");
		await Promise.all(
			group
				.getAnimations({ subtree: true })
				.filter((motion) => {
					const effect = motion.effect;
					return (
						motion instanceof CSSAnimation &&
						motion.playState === "running" &&
						effect instanceof KeyframeEffect &&
						effect.target?.checkVisibility() &&
						Number.isFinite(effect.getComputedTiming().endTime)
					);
				})
				.map((motion) => motion.finished),
		);
		const entries: string[] = [];
		group.addEventListener("animationstart", (event) => entries.push(event.animationName));
		return { group, role, viewport, entries };
	});
	for (const [title, destination] of [
		["成员与权限", members],
		["权限定义", permissions],
		["成员与权限", null],
		["权限定义", null],
	] as const) {
		if (destination) await destination.click();
		else await page.goBack();
		await expect(page.getByRole("heading", { name: title, level: 1 })).toBeFocused();
		await expect(personas).toBeVisible();
		expect(
			await original.evaluate(({ group, role, viewport, entries }) => ({
				sameRow: role.isConnected,
				top: viewport.scrollTop,
				entries,
				entering: group
					.getAnimations({ subtree: true })
					.some((a) => a instanceof CSSAnimation),
			})),
		).toEqual({ sameRow: true, top: 44, entries: [], entering: false });
	}
});

for (const mode of ["桌面展开", "桌面收起", "手机"] as const) {
	test(`${mode}从其他页一次激活概览链接，今日浏览仅为读数`, async ({ context, page }) => {
		if (mode === "手机") await page.setViewportSize({ width: 390, height: 844 });
		await operator(context, ["*"]);
		await openClientPage(page, "/admin/logs");
		const rail = page.getByRole("navigation", { name: "后台分区" });
		const overview = rail.getByRole("link", { name: "概览", exact: true });
		if (mode === "桌面收起") {
			await page.getByRole("button", { name: "收起侧边栏" }).click();
			await overview.hover();
			await expect(page.getByRole("dialog", { name: "概览分区" })).toBeVisible();
			await expect(page).toHaveURL(/\/admin\/system\?tab=logs$/);
			await page.clock.install();
		}
		await expect(overview).toHaveAttribute("href", "/admin");
		if (mode === "桌面展开") await overview.press("Enter");
		else await overview.click();
		await expect(page.getByRole("heading", { level: 1, name: "概览" })).toBeFocused();
		await expect(page).toHaveURL(/\/admin\/?$/);
		// 点击后指针仍在原处；换页导致的 pointerenter 不能延时重开摘要。
		if (mode === "桌面收起") await page.clock.runFor(700);
		const preview = page.getByRole("dialog", { name: "概览分区" });
		await expect(preview).not.toBeVisible();
		if (mode !== "桌面展开") {
			const todayButton = rail.getByRole("button", { name: "概览，今天摘要" });
			await expect(todayButton).toHaveAttribute("aria-expanded", "false");
			await todayButton.press("Enter");
			await expect(todayButton).toHaveAttribute("aria-expanded", "true");
		}
		const today =
			mode === "桌面展开"
				? page.getByRole("region", { name: "概览分区", exact: true })
				: preview;
		await expect(today.getByText("今日浏览", { exact: true })).toBeVisible();
		await expect(today.getByRole("link", { name: /今日浏览/ })).toHaveCount(0);
		await expect(today.getByRole("link", { name: /查看日程/ })).toHaveAttribute(
			"href",
			/\/admin\/posts\?status=scheduled$/,
		);
	});
}

test("收起态悬停预览、点击钉住、键盘进入链接，关闭后不展开侧栏", async ({ context, page }) => {
	await operator(context, ["*"]);
	await openClientPage(page, "/admin/logs");
	await page.getByRole("button", { name: "收起侧边栏" }).click();
	const expand = page.getByRole("button", { name: "展开侧边栏" });
	await expect(expand).not.toBeFocused();
	const nameplate = page.getByRole("tooltip", { name: "展开侧边栏" });
	await expect(nameplate).not.toBeVisible();
	await expand.hover();
	await expect(nameplate).toBeVisible();
	const section = page.getByRole("button", { name: "互动", exact: true });
	const flyout = page.getByRole("dialog", { name: "互动分区" });
	await section.hover();
	await expect(flyout).toBeVisible();
	await flyout.getByRole("link", { name: /^评论/ }).hover();
	await expect(flyout).toBeVisible();
	await section.click();
	await page.getByRole("heading", { level: 1 }).hover();
	await expect(section).toHaveAttribute("aria-expanded", "true");
	await page.getByRole("heading", { level: 1 }).click();
	await expect(flyout).not.toBeVisible();
	await section.focus();
	await page.keyboard.press("Enter");
	await page.keyboard.press("Tab");
	await expect(flyout.getByRole("link", { name: /^评论/ })).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(section).toBeFocused();
	await expect(flyout).not.toBeVisible();
	await expect(page.getByRole("button", { name: "展开侧边栏" })).toBeVisible();
});

test("收起浮卡内从评论移到友链时，底色沿行移动而浮卡不动", async ({ page, context }) => {
	await operator(context, ["*"]);
	await openClientPage(page, "/admin/logs");
	await page.getByRole("button", { name: "收起侧边栏" }).click();
	await page.getByRole("button", { name: "互动", exact: true }).hover();
	const card = page.getByRole("dialog", { name: "互动分区" });
	const comments = card.getByRole("link", { name: /^评论/ });
	const friends = card.getByRole("link", { name: /^友链/ });
	await comments.hover();
	await card.evaluate((el) =>
		Promise.all(el.getAnimations().map((animation) => animation.finished)),
	);
	const before = await card.boundingBox();
	const first = await comments.boundingBox();
	const second = await friends.boundingBox();
	if (!first || !second) throw new Error("浮卡未显示评论或友链");
	await friends.hover();
	const highlighter = card.locator("[data-list-highlight]");
	const mid = await highlighter.evaluate((el) => {
		const movement = el
			.getAnimations({ subtree: true })
			.find(
				(a) =>
					a instanceof CSSTransition &&
					(a.transitionProperty === "top" || a.transitionProperty === "transform"),
			);
		if (!movement?.effect) throw new Error("两条栏目之间没有滑动过程");
		movement.pause();
		movement.currentTime = Number(movement.effect.getComputedTiming().duration) / 4;
		const style = getComputedStyle(el, "::before");
		const y =
			el.getBoundingClientRect().top +
			Number.parseFloat(style.top) +
			new DOMMatrixReadOnly(style.transform).m42;
		movement.finish();
		return y;
	});
	expect(mid).toBeGreaterThan(first.y);
	expect(mid).toBeLessThan(second.y);
	expect(await card.boundingBox()).toEqual(before);
});

test("浅色互动目录在选中评论与悬停友链之间留白，切页时选中色滑过空隙", async ({
	page,
	context,
}) => {
	await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
	await operator(context, ["*"]);
	await openClientPage(page, "/admin/comments");
	const menu = page.getByRole("region", { name: "互动栏目", exact: true });
	const comments = menu.getByRole("link", { name: /^评论/ });
	const friends = menu.getByRole("link", { name: /^友链/ });
	const list = menu.locator("[data-list-highlight]");
	await expect(comments).toHaveAttribute("aria-current", "page");
	await friends.hover();
	await list.evaluate((el) =>
		Promise.all(el.getAnimations({ subtree: true }).map((motion) => motion.finished)),
	);
	const first = await comments.boundingBox();
	const second = await friends.boundingBox();
	if (!first || !second) throw new Error("互动目录未显示评论和友链");
	expect(first.height).toBe(40);
	expect(second.height).toBe(40);
	const gap = first.y + first.height;
	expect(second.y - gap).toBeCloseTo(4);
	const x = first.x + first.width / 2;
	const plain = await rowFill(menu.getByRole("link", { name: /^公告/ }));
	const before = PNG.sync.read(await page.screenshot({ scale: "css" }));
	const selected = pixel(before, x, first.y + first.height / 2);
	const hover = pixel(before, x, second.y + second.height / 2);
	expect(new Set([selected, hover, plain]).size).toBe(3);
	for (let y = Math.ceil(gap); y < Math.floor(second.y); y++) {
		expect(pixel(before, x, y)).toBe(plain);
	}

	// 在真实点击前开始逐帧等浏览器的几何过渡，按其自身时长暂停取样。
	const [slide] = await Promise.all([
		page.waitForFunction(
			(root) => {
				const motion = root
					.getAnimations({ subtree: true })
					.find(
						(a) =>
							a instanceof CSSTransition &&
							(a.transitionProperty === "top" ||
								a.transitionProperty === "transform"),
					);
				if (!motion?.effect) return;
				motion.pause();
				motion.currentTime = Number(motion.effect.getComputedTiming().duration) / 4;
				return motion;
			},
			await list.elementHandle(),
			{ timeout: 5_000 },
		),
		friends.click(),
	]);
	await expect(page).toHaveURL(/\/admin\/friend-links$/);
	await expect(friends).toHaveAttribute("aria-current", "page");
	const during = PNG.sync.read(await page.screenshot({ scale: "css" }));
	expect(pixel(during, x, (gap + second.y) / 2)).toBe(selected);
	await slide.evaluate((motion) => motion?.play());
	await expect.poll(() => rowFill(friends)).toBe(selected);
	expect(await rowFill(comments)).toBe(plain);
});

test("资源目录保留当前素材的底色，音乐的悬停和键盘焦点都只作预览", async ({ page, context }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await context.addInitScript(() => localStorage.setItem("theme", "dark"));
	await operator(context, ["*"]);
	await openClientPage(page, "/admin/media");
	await expect(page.locator("html")).toHaveClass(/dark/);
	const menu = page.getByRole("region", { name: "资源栏目" });
	const media = menu.getByRole("link", { name: /^素材/ });
	const emoji = menu.getByRole("link", { name: /^表情/ });
	const music = menu.getByRole("link", { name: /^音乐/ });
	await expect(media).toHaveAttribute("aria-current", "page");
	const selected = await rowFill(media);
	const plain = await rowFill(emoji);
	expect(selected).not.toBe(plain);

	await music.hover();
	const hover = await rowFill(music);
	expect(hover).not.toBe(plain);
	expect(hover).not.toBe(selected);
	expect(await rowFill(media)).toBe(selected);
	await page.getByRole("heading", { name: "素材管理", level: 1 }).hover();
	expect(await rowFill(music)).toBe(plain);
	await emoji.press("Tab");
	await expect(music).toBeFocused();
	expect(await rowFill(music)).toBe(hover);
	expect(await rowFill(media)).toBe(selected);
	await expect(media).toHaveAttribute("aria-current", "page");
	await expect(music).not.toHaveAttribute("aria-current", "page");

	await music.click();
	await expect(music).toHaveAttribute("aria-current", "page");
	expect(await rowFill(music)).toBe(selected);
	expect(await rowFill(media)).toBe(plain);
	await page.goBack();
	await expect(media).toHaveAttribute("aria-current", "page");
	await page.getByRole("heading", { name: "素材管理", level: 1 }).hover();
	expect(await rowFill(media)).toBe(selected);
	expect(await rowFill(music)).toBe(plain);
});

test("折叠时进入手记，再打开浮卡，未悬停的当前行与底色四边重合", async ({ page, context }) => {
	await operator(context, ["*"]);
	await openClientPage(page, "/admin/logs");
	await page.getByRole("button", { name: "收起侧边栏" }).click();
	const content = page.getByRole("button", { name: "内容", exact: true });
	const card = page.getByRole("dialog", { name: "内容分区" });
	const notes = card.getByRole("link", { name: /^手记/ });
	await content.hover();
	await notes.click();
	await expect(page).toHaveURL(/\/admin\/notes$/);
	// 路由切换会重挂浮卡触发器。等侧栏跟随路由后再移入，避免旧触发器丢弃悬停定时器。
	await expect(content).toHaveAttribute("aria-pressed", "true");
	await expect(card).not.toBeVisible();
	await content.hover();
	await expect(notes).toHaveAttribute("aria-current", "page");
	await card.evaluate((element) => Promise.all(element.getAnimations().map((a) => a.finished)));
	const row = await notes.boundingBox();
	if (!row) throw new Error("手记链接不可见");
	const image = PNG.sync.read(await page.screenshot({ scale: "css" }));
	const x = row.x + row.width / 2;
	const y = row.y + row.height / 2;
	const fill = pixel(image, x, y);
	for (const [inside, outside] of [
		[
			[row.x + 1, y],
			[row.x - 2, y],
		],
		[
			[row.x + row.width - 2, y],
			[row.x + row.width + 1, y],
		],
		[
			[x, row.y + 1],
			[x, row.y - 2],
		],
		[
			[x, row.y + row.height - 2],
			[x, row.y + row.height + 1],
		],
	] as const) {
		expect(pixel(image, inside[0], inside[1])).toBe(fill);
		expect(pixel(image, outside[0], outside[1])).not.toBe(fill);
	}
});

test("展开侧栏后立即以键盘打开账户，不让延后的回焦关闭菜单", async ({ context, page }) => {
	await operator(context, ["admin:access", "log:view"]);
	await openClientPage(page, "/admin/logs");
	await page.getByRole("button", { name: "收起侧边栏" }).press("Enter");
	const expand = page.getByRole("button", { name: "展开侧边栏" });
	await expect(expand).toBeFocused();
	await expect(page.getByRole("tooltip", { name: "展开侧边栏" })).not.toBeVisible();
	const now = new Date();
	await page.clock.install({ time: now });
	await page.clock.pauseAt(new Date(now.getTime() + 1_000));
	await expand.press("Enter");
	const account = page.getByRole("button", { name: /账户菜单/ });
	await account.press("Enter");
	await page.clock.runFor(500);
	const profile = page
		.getByRole("dialog", { name: "账户菜单" })
		.getByRole("link", { name: "个人资料" });
	await expect(profile).toBeFocused();
	await page.keyboard.press("Escape");
	await page.clock.runFor(500);
	await expect(account).toBeFocused();
});

for (const width of [1280, 390]) {
	test(`只读角色 ${width}px：独立审计入口可由键盘打开，不查询无权资源`, async ({
		page,
		context,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await operator(context, [
			"admin:access",
			"log:view",
			"comment:view",
			"persona:view",
			"resume:view",
		]);
		const forbidden: string[] = [];
		page.on("request", (request) => {
			const path = new URL(request.url()).pathname;
			if (/\/api\/v1\/admin\/(posts|roles|mcp|users|settings|system)(\/|$)/.test(path))
				forbidden.push(path);
		});
		await openClientPage(page, "/admin/comments");
		const rail = page.getByRole("navigation", { name: "后台分区" });
		await expect(rail.getByRole("button", { name: "内容" })).toHaveCount(0);
		await expect(rail.getByRole("button", { name: "资源" })).toHaveCount(0);
		await rail.getByRole("button", { name: "管理" }).focus();
		await page.keyboard.press("Enter");
		const panel = page.getByRole(width < 768 ? "dialog" : "region", {
			name: "管理分区",
			exact: true,
		});
		await expect(panel).toBeVisible();
		await expect(panel.getByText("成员与权限")).toHaveCount(0);
		const group = panel.locator("summary").filter({ hasText: "人设与聊天" });
		await group.focus();
		await page.keyboard.press("Enter");
		await page.keyboard.press("Tab");
		await page.keyboard.press("Tab");
		const leaf = panel.getByRole("link", { name: /^简历治理/ });
		await expect(leaf).toBeFocused();
		await expect
			.poll(() => rowGap(panel.getByRole("link", { name: /^人设/ }), leaf))
			.toBeCloseTo(4);
		await page.keyboard.press("Enter");
		await expect(page.getByRole("heading", { level: 1, name: "简历治理" })).toBeFocused();
		await expect(page.getByRole("button", { name: /^消息/ })).toBeVisible();
		if (width < 768) {
			await rail.getByRole("button", { name: "管理" }).press("Enter");
			await expect(panel).toHaveAttribute("data-state", "open");
			await expect(panel).toBeInViewport();
		}
		await expect(leaf).toHaveAttribute("aria-current", "page");
		// 浮卡和桌面分区都有入场位移；按视口坐标取色前，两端必须已经停止移动。
		await panel.evaluate((el) =>
			Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished)),
		);
		const box = await leaf.boundingBox();
		if (!box) throw new Error("简历治理链接不可见");
		const image = PNG.sync.read(await page.screenshot({ scale: "css" }));
		const x = box.x + box.width / 2;
		const leafColor = pixel(image, x, box.y + box.height / 2);
		expect(leafColor).not.toBe(pixel(image, x, box.y - 2));
		await group.press("Enter");
		await expect(leaf).not.toBeVisible();
		await expect(group).toHaveAttribute("aria-current", "location");
		await expect.poll(() => rowFill(group)).toBe(leafColor);
		await group.press("Enter");
		await expect(leaf).toBeVisible();
		await expect.poll(() => rowFill(leaf)).toBe(leafColor);
		await expect(group).not.toHaveAttribute("aria-current", "location");
		await panel.getByRole("link", { name: "系统", exact: true }).press("Enter");
		await expect(page.getByRole("heading", { level: 1, name: "系统" })).toBeFocused();
		await expect(page.getByRole("region", { name: "操作日志列表" })).toBeVisible();
		await page.goto("/admin/posts/new");
		await expect(page).toHaveURL(/\/admin\/?$/);
		expect(forbidden).toEqual([]);
	});
}

test("匿名打开旧书签，登录页保留查询串与片段且可正常输入", async ({ page, context }) => {
	await loadClient(context);
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto("/admin/logs?scope=old#events");
	await expect(page.getByRole("button", { name: "登录", exact: true })).toBeVisible();
	expect(new URL(page.url()).searchParams.get("redirect")).toBe("/admin/logs?scope=old#events");
	await page.locator('input[name="identifier"]').fill("reader");
	expect(errors).toEqual([]);
});

test("收起面板时工作区连续让位，减弱动态时直接展开", async ({ page, context }) => {
	await operator(context, ["*"]);
	await openClientPage(page, "/admin/logs");
	const collapse = page.getByRole("button", { name: "收起侧边栏" });
	const geometry = await collapse.evaluate(async (button) => {
		const panel = button.closest("section");
		const main = document.querySelector("main");
		if (!(button instanceof HTMLButtonElement) || !panel || !main)
			throw new Error("缺少收起按钮、栏目面板或工作区");
		const measure = () => ({
			width: panel.getBoundingClientRect().width,
			main: main.getBoundingClientRect().left,
		});
		const start = measure();
		button.click();
		// 让 React 提交本次点击，再按动画时间采样；不依赖 CI 实际帧率。
		await Promise.resolve();
		const transitions = panel.getAnimations();
		for (const animation of transitions) {
			animation.pause();
			animation.currentTime = Number(animation.effect?.getComputedTiming().duration) / 4;
		}
		const middle = measure();
		for (const animation of transitions) animation.finish();
		return { start, middle, end: measure(), inert: panel.inert };
	});
	expect(geometry.middle.width).toBeGreaterThan(geometry.end.width);
	expect(geometry.middle.width).toBeLessThan(geometry.start.width);
	expect(geometry.middle.main).toBeGreaterThan(geometry.end.main);
	expect(geometry.middle.main).toBeLessThan(geometry.start.main);
	expect(geometry.end.width).toBe(0);
	expect(geometry.inert).toBe(true);
	const expand = page.getByRole("button", { name: "展开侧边栏" });
	await expect(expand).toBeFocused();
	await page.emulateMedia({ reducedMotion: "reduce" });
	await expand.press("Enter");
	const panel = page.getByRole("region", { name: "管理分区", exact: true });
	expect(await panel.evaluate((el) => el.getBoundingClientRect().width)).toBe(
		geometry.start.width,
	);
	await expect(page.getByRole("button", { name: "管理", exact: true })).toBeFocused();
});
