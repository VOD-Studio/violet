import { type BrowserContext, expect, type Locator, test } from "@playwright/test";
import { loadClient } from "./client";
import { authenticated, openClientPage } from "./support";

async function articles(context: BrowserContext, writable = true) {
	await loadClient(context);
	await authenticated(
		context,
		writable
			? [
					"admin:access",
					"post:view",
					"post:create",
					"post:update",
					"post:publish",
					"series:view",
				]
			: ["admin:access", "post:view"],
	);
	const mockSeries = [
		{
			id: "11111111-1111-4000-8000-000000000001",
			slug: "violet-arch",
			title: "Violet 架构手记",
			description: "",
			cover_image: "",
			status: "published",
			chapter_count: 1,
		},
	];
	let posts = Array.from({ length: 52 }, (_, i) => ({
		id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
		title: `文章${String(i + 1).padStart(2, "0")}`,
		slug: `article-${i + 1}`,
		excerpt: "",
		cover_image: i === 1 ? "/uploads/article-cover.webp" : "",
		status: i === 2 ? "draft" : i === 3 ? "scheduled" : "published",
		scheduled_at: i === 3 ? "2099-02-10T02:45:00.000Z" : undefined,
		content_html: "<p>只有后台可见的草稿正文</p>",
		content_md: "只有后台可见的草稿正文",
		seo_title: "",
		seo_description: "",
		canonical_url: i === 4 ? "https://example.com/repost-5" : "",
		show_signature: false,
		allow_comments: true,
		allow_annotations: true,
		is_featured: i === 0,
		view_count: (52 - i) * 10,
		comment_count: i === 0 ? 5 : 0,
		series:
			i === 1
				? {
						id: mockSeries[0].id,
						slug: mockSeries[0].slug,
						title: mockSeries[0].title,
						chapter_no: 1,
					}
				: undefined,
		tags: [],
		updated_at: "2026-11-17T08:00:00Z",
		published_at: i === 2 || i === 3 ? undefined : "2026-11-17T00:00:00Z",
	}));
	const initialIDs = posts.map((post) => post.id);
	const limits: string[] = [];
	const reorders: { expected_ids: string[]; ids: string[] }[] = [];
	const writes: { method: string; body: Record<string, unknown> }[] = [];
	let rejectStatus = false;
	let rejectOrder = false;
	let releaseOrder: (() => void) | undefined;
	let orderGate: Promise<void> | undefined;
	await context.route("**/api/v1/admin/series**", async (route) => {
		if (route.request().method() === "GET") {
			return route.fulfill({
				json: {
					data: mockSeries,
					meta: {
						pagination: {
							page: 1,
							limit: 100,
							total: mockSeries.length,
							total_pages: 1,
						},
					},
				},
			});
		}
		return route.fallback();
	});
	await context.route("**/api/v1/admin/posts**", async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (request.method() === "GET" && url.pathname.endsWith("/admin/posts/counts")) {
			return route.fulfill({
				json: {
					data: {
						all: posts.length,
						published: posts.filter((p) => p.status === "published").length,
						draft: posts.filter((p) => p.status === "draft").length,
						scheduled: posts.filter((p) => p.status === "scheduled").length,
						archived: posts.filter((p) => p.status === "archived").length,
						trashed: 0,
					},
				},
			});
		}
		if (request.method() === "GET" && url.pathname.endsWith("/admin/posts")) {
			const limit = Number(url.searchParams.get("limit") ?? 20);
			const page = Number(url.searchParams.get("page") ?? 1);
			if (!url.searchParams.has("status")) limits.push(String(limit));
			const keyword = url.searchParams.get("keyword") ?? "";
			const status = url.searchParams.get("status");
			const source = url.searchParams.get("source");
			const seriesId = url.searchParams.get("series_id");
			const from = url.searchParams.get("scheduled_from");
			const before = url.searchParams.get("scheduled_before");
			const filtered = posts.filter((post) => {
				if (!post.title.includes(keyword) || (status && post.status !== status))
					return false;
				if (source === "original" && post.canonical_url) return false;
				if (source === "repost" && !post.canonical_url) return false;
				if (seriesId === "none" && post.series) return false;
				if (seriesId && seriesId !== "none" && post.series?.id !== seriesId) return false;
				if (!from && !before) return true;
				if (!from || !before || !post.scheduled_at) return false;
				const instant = Date.parse(post.scheduled_at);
				return Date.parse(from) <= instant && instant < Date.parse(before);
			});
			if (status === "scheduled") {
				filtered.sort(
					(a, b) =>
						(a.scheduled_at ?? "").localeCompare(b.scheduled_at ?? "") ||
						a.id.localeCompare(b.id),
				);
			}
			return route.fulfill({
				json: {
					data: filtered.slice((page - 1) * limit, page * limit),
					meta: {
						pagination: {
							page,
							limit,
							total: filtered.length,
							total_pages: Math.ceil(filtered.length / limit),
						},
					},
				},
			});
		}
		if (request.method() === "PATCH" && url.pathname.endsWith("/status")) {
			const post = posts.find((item) => item.id === url.pathname.split("/").at(-2));
			if (!post) throw new Error("Missing article fixture");
			const body = request.postDataJSON();
			writes.push({ method: "PATCH", body });
			if (rejectStatus) {
				rejectStatus = false;
				return route.fulfill({
					status: 409,
					json: { error: "CONFLICT", message: "排期未保存" },
				});
			}
			post.status = body.status;
			post.scheduled_at = body.scheduled_at;
			post.published_at = body.status === "published" ? new Date().toISOString() : undefined;
			return route.fulfill({ json: { data: post } });
		}
		if (request.method() === "POST" && url.pathname.endsWith("/admin/posts")) {
			const body = request.postDataJSON();
			writes.push({ method: "POST", body });
			const post = {
				...posts[2],
				...body,
				id: "00000000-0000-4000-8000-000000000053",
				status: "draft",
			};
			posts.push(post);
			return route.fulfill({ json: { data: post } });
		}
		if (url.pathname.endsWith("/reorder")) {
			const body = request.postDataJSON();
			reorders.push(body);
			await orderGate;
			if (rejectOrder) {
				return route.fulfill({
					status: 409,
					json: { error: "CONFLICT", message: "顺序已变化，请刷新" },
				});
			}
			const selected = new Set(body.ids);
			const ordered = body.ids.map((id: string) => posts.find((post) => post.id === id));
			let cursor = 0;
			posts = posts.map((post) => (selected.has(post.id) ? ordered[cursor++] : post));
			return route.fulfill({ json: { data: null } });
		}
		if (url.pathname.endsWith("/featured")) {
			const id = url.pathname.split("/").at(-2);
			const post = posts.find((item) => item.id === id);
			if (!post) throw new Error("Missing article fixture");
			post.is_featured = request.postDataJSON().is_featured;
			posts.sort(
				(a, b) =>
					Number(b.is_featured) - Number(a.is_featured) ||
					initialIDs.indexOf(a.id) - initialIDs.indexOf(b.id),
			);
			return route.fulfill({ json: { data: post } });
		}
		const post = posts.find((item) => url.pathname.endsWith(`/${item.id}`));
		if (post) {
			if (request.method() === "PUT") {
				const body = request.postDataJSON();
				writes.push({ method: "PUT", body });
				Object.assign(post, body);
			}
			return route.fulfill({ json: { data: post } });
		}
		return route.fallback();
	});
	return {
		limits,
		reorders,
		writes,
		rejectNextStatus: () => {
			rejectStatus = true;
		},
		reject: () => {
			rejectOrder = true;
		},
		pause: () => {
			const { promise, resolve } = Promise.withResolvers<void>();
			orderGate = promise;
			releaseOrder = resolve;
		},
		release: () => releaseOrder?.(),
	};
}

test("默认20篇，分组拖动持久化，刷新与翻页不丢文章", async ({ page, context }) => {
	const fixture = await articles(context);
	await openClientPage(page, "/admin/posts");
	await expect(page.getByRole("table", { name: "文章列表" })).toBeVisible();
	expect(fixture.limits[0]).toBe("20");
	await expect(page.getByRole("row")).toHaveCount(21);
	const table = page.getByRole("table", { name: "文章列表" });
	await expect(table.locator("img")).toHaveAttribute("src", /article-cover/);
	const first = await table
		.getByRole("button", { name: "移动 文章02", exact: true })
		.boundingBox();
	const second = await table
		.getByRole("button", { name: "移动 文章03", exact: true })
		.boundingBox();
	if (!first || !second) throw new Error("排序把手没有占地");
	await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
	await page.mouse.down();
	await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2, { steps: 12 });
	await page.mouse.up();
	await expect(table.getByRole("row").nth(2)).toContainText("文章03");
	await expect(table.getByRole("checkbox", { checked: true })).toHaveCount(0);
	await expect(page).toHaveURL(/\/admin\/posts\/?$/);
	expect(fixture.reorders).toHaveLength(1);
	expect(fixture.reorders[0].expected_ids).toHaveLength(19);
	expect(fixture.reorders[0].ids.slice(0, 2)).toEqual([
		"00000000-0000-4000-8000-000000000003",
		"00000000-0000-4000-8000-000000000002",
	]);
	await page.reload();
	await expect(page.getByRole("row").nth(2)).toContainText("文章03");
	await page.getByRole("button", { name: "第 3 页", exact: true }).click();
	await expect(table.getByRole("row")).toHaveCount(13);
	await expect(table.getByRole("row").nth(1)).toContainText("文章41");
	await expect(table.getByRole("row").nth(12)).toContainText("文章52");
});

test("浏览走阅读地址，草稿受保护预览，置顶可取消", async ({ page, context }) => {
	await articles(context);
	await openClientPage(page, "/admin/posts");
	await expect(page.getByRole("link", { name: "浏览 文章02" })).toHaveAttribute(
		"href",
		"/blog/article-2",
	);
	await expect(page.getByRole("link", { name: "浏览 文章03" })).toHaveCount(0);
	await page.getByRole("button", { name: "预览 文章03" }).click();
	const preview = page.getByRole("dialog", { name: "文章预览 · 文章03" });
	await expect(preview.getByText("只有后台可见的草稿正文")).toBeVisible();
	await preview.getByRole("button", { name: "关闭", exact: true }).click();
	const row = page
		.getByRole("row")
		.filter({ has: page.getByRole("button", { name: "文章02", exact: true }) });
	await row.getByRole("button", { name: "更多操作" }).click();
	await page.getByRole("menuitem", { name: "置顶", exact: true }).click();
	await expect(row.getByText("置顶", { exact: true })).toBeVisible();
	await row.getByRole("button", { name: "更多操作" }).click();
	await page.getByRole("menuitem", { name: "取消置顶", exact: true }).click();
	await expect(row.getByText("置顶", { exact: true })).toHaveCount(0);
});

test("保存失败保留原顺序且不显示成功", async ({ page, context }) => {
	const fixture = await articles(context);
	fixture.reject();
	fixture.pause();
	await openClientPage(page, "/admin/posts");
	const table = page.getByRole("table", { name: "文章列表" });
	const draggingRows = table.locator("tbody tr[data-dragging]");
	const dragAnnouncements = page.locator('[role="status"][aria-live="assertive"]');
	const handle = page.getByRole("button", { name: "移动 文章03", exact: true });
	await handle.focus();
	await page.keyboard.press("Space");
	await expect(draggingRows).toHaveCount(1);
	await page.keyboard.press("ArrowUp");
	await expect(dragAnnouncements).toContainText("第 2 位");
	const saving = page.waitForRequest("**/api/v1/admin/posts/reorder");
	await page.keyboard.press("Space");
	const request = await saving;
	expect(request.method()).toBe("POST");
	const { expected_ids, ids } = request.postDataJSON();
	expect(expected_ids).toHaveLength(19);
	expect(ids).toEqual([expected_ids[1], expected_ids[0], ...expected_ids.slice(2)]);
	await expect(table).toHaveAttribute("aria-busy", "true");
	await expect(table.getByRole("row").nth(2)).toContainText("文章03");
	fixture.release();
	await expect(page.getByText("顺序已变化，请刷新", { exact: true })).toBeVisible();
	expect(fixture.reorders).toHaveLength(1);
	await expect(table).not.toHaveAttribute("aria-busy", "true");
	await expect(table.getByRole("row").nth(2)).toContainText("文章02");
	await expect(table.getByRole("row").nth(3)).toContainText("文章03");
	await expect(table).toBeVisible();
	await expect(page.getByText("文章顺序已保存", { exact: true })).toHaveCount(0);
});

test("只有查看权限时无排序或置顶入口", async ({ page, context }) => {
	await articles(context, false);
	await openClientPage(page, "/admin/posts");
	await expect(page.getByRole("link", { name: "浏览 文章02" })).toBeVisible();
	await expect(page.getByRole("button", { name: /^移动 文章/ })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "更多操作" })).toHaveCount(0);
	await page.getByRole("tab", { name: /^定时/ }).click();
	await expect(page.getByRole("button", { name: "预览 文章04" })).toBeVisible();
	await expect(page.getByRole("button", { name: "更多操作" })).toHaveCount(0);
	await expect(page.getByRole("table", { name: "文章列表" }).getByRole("checkbox")).toHaveCount(
		0,
	);
	await page.getByRole("button", { name: "文章04", exact: true }).click();
	await expect(page.getByText(/保存修改不会更改计划/).first()).toBeVisible();
	await expect(page.getByRole("button", { name: "立即发布" })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "修改定时时间" })).toHaveCount(0);
});

test("键盘只移动筛选集合，保存期间锁定，置顶边界与取消不提交", async ({ page, context }) => {
	const fixture = await articles(context);
	await openClientPage(page, "/admin/posts");
	const table = page.getByRole("table", { name: "文章列表" });
	const draggingRows = table.locator("tbody tr[data-dragging]");
	const dragAnnouncements = page.locator('[role="status"][aria-live="assertive"]');
	await expect(page.getByRole("button", { name: "移动 文章01", exact: true })).toHaveAttribute(
		"aria-disabled",
		"true",
	);
	const boundary = page.getByRole("button", { name: "移动 文章02", exact: true });
	await boundary.focus();
	await page.keyboard.press("Space");
	await expect(draggingRows).toHaveCount(1);
	await page.keyboard.press("ArrowUp");
	await page.keyboard.press("Space");
	await expect(draggingRows).toHaveCount(0);
	expect(fixture.reorders).toHaveLength(0);
	await boundary.focus();
	await page.keyboard.press("Space");
	await expect(draggingRows).toHaveCount(1);
	await page.keyboard.press("ArrowDown");
	await expect(dragAnnouncements).toContainText("第 3 位");
	await page.keyboard.press("Escape");
	await expect(draggingRows).toHaveCount(0);
	expect(fixture.reorders).toHaveLength(0);
	await expect(table.getByRole("row").nth(2)).toContainText("文章02");

	await page.getByRole("searchbox", { name: "搜索文章标题或正文" }).fill("文章1");
	await expect(table.getByRole("row")).toHaveCount(11);
	fixture.pause();
	const handle = page.getByRole("button", { name: "移动 文章10", exact: true });
	await handle.focus();
	await page.keyboard.press("Space");
	await expect(draggingRows).toHaveCount(1);
	await page.keyboard.press("ArrowDown");
	await expect(dragAnnouncements).toContainText("第 2 位");
	await page.keyboard.press("Space");
	await expect.poll(() => fixture.reorders.length).toBe(1);
	await expect(table).toHaveAttribute("aria-busy", "true");
	await expect(table.getByRole("row").nth(1)).toContainText("文章11");
	await page.keyboard.press("Space");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("Space");
	expect(fixture.reorders).toHaveLength(1);
	fixture.release();
	await expect(table).not.toHaveAttribute("aria-busy", "true");
	expect(fixture.reorders[0].expected_ids).toHaveLength(10);
	expect(fixture.reorders[0].ids).toEqual([
		fixture.reorders[0].expected_ids[1],
		fixture.reorders[0].expected_ids[0],
		...fixture.reorders[0].expected_ids.slice(2),
	]);
	await page.getByRole("searchbox", { name: "搜索文章标题或正文" }).fill("");
	await expect(table.getByRole("row")).toHaveCount(21);
	await expect(table.getByRole("row").nth(9)).toContainText("文章09");
	await expect(table.getByRole("row").nth(10)).toContainText("文章11");
	await expect(table.getByRole("row").nth(11)).toContainText("文章10");
	await expect(table.getByRole("row").nth(20)).toContainText("文章20");
});

async function enterPlan(dialog: Locator, localTime: string) {
	const input = dialog.getByRole("textbox", { name: "计划发布时间" });
	await input.fill(localTime);
	await input.press("Enter");
	await input.press("Tab");
	await dialog.getByRole("button", { name: "保存定时" }).click();
}

test.describe("定时发布", () => {
	test.use({ timezoneId: "Asia/Shanghai" });

	test("深链显示本地计划时间，改期、取消与立即发布按状态写入", async ({ page, context }) => {
		const { writes } = await articles(context);
		await openClientPage(page, "/admin/posts?status=scheduled");
		const tab = page.getByRole("tab", { name: /^定时/ });
		await expect(tab).toHaveAttribute("aria-selected", "true");
		const table = page.getByRole("table", { name: "文章列表" });
		const more = table.getByRole("button", { name: "更多操作" });
		await expect(table.getByRole("columnheader", { name: "状态" })).toBeVisible();
		await expect(table.getByRole("columnheader", { name: "更新" })).toBeVisible();
		await expect(table.getByText("2099-02-10 10:45")).toBeVisible();
		await expect(table.getByRole("button", { name: /^移动 / })).toHaveCount(0);
		await more.click();
		await page.getByRole("menuitem", { name: "修改定时时间" }).click();
		const dialog = page.getByRole("dialog", { name: "修改定时时间" });
		await expect(dialog.getByRole("textbox", { name: "计划发布时间" })).toHaveValue(
			"2099-02-10 10:45",
		);
		await enterPlan(dialog, "2000-01-01 11:15");
		await expect(dialog.getByText("请选择有效的未来时间")).toBeVisible();
		expect(writes).toHaveLength(0);
		await enterPlan(dialog, "2099-03-12 11:15");
		await expect(table.getByText("2099-03-12 11:15")).toBeVisible();
		await expect(more).toBeFocused();
		expect(writes[0].body).toEqual({
			status: "scheduled",
			scheduled_at: "2099-03-12T03:15:00.000Z",
		});
		await more.click();
		await page.getByRole("menuitem", { name: "取消定时（回到草稿）" }).click();
		await expect(tab).toContainText("0");
		await page.getByRole("tab", { name: "草稿" }).click();
		const draft = table
			.getByRole("row")
			.filter({ has: page.getByRole("button", { name: "文章04", exact: true }) });
		await draft.getByRole("button", { name: "更多操作" }).click();
		await page.getByRole("menuitem", { name: "定时发布" }).click();
		await enterPlan(page.getByRole("dialog", { name: "定时发布" }), "2099-05-01 08:30");
		await expect(tab).toContainText("1");
		await tab.click();
		await expect(page).toHaveURL(/status=scheduled/);
		await page.reload();
		await expect(table.getByText("2099-05-01 08:30")).toBeVisible();
		await more.click();
		await page.getByRole("menuitem", { name: "立即发布" }).click();
		await expect(tab).toContainText("0");
		await page.getByRole("tab", { name: "已发布" }).click();
		await expect(table.getByRole("link", { name: "浏览 文章04" })).toBeVisible();
		expect(writes.slice(1).map((write) => write.body)).toEqual([
			{ status: "draft" },
			{ status: "scheduled", scheduled_at: "2099-05-01T00:30:00.000Z" },
			{ status: "published" },
		]);
	});

	test("窄屏编辑器先存草稿；排期失败重试不重复创建，之后保存正文不变更计划", async ({
		page,
		context,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const { writes, rejectNextStatus } = await articles(context);
		await openClientPage(page, "/admin/posts/new");
		const openSettings = async () => {
			await page.getByRole("button", { name: "更多", exact: true }).click();
			await page.getByRole("menuitem", { name: "文章设置" }).click();
		};
		// 仅切换发布意图为「定时」不立即发请求，顶栏主按钮同步变为「定时发布」
		await openSettings();
		const initialSettings = page.getByRole("dialog", { name: "文章设置" });
		await initialSettings.getByRole("radio", { name: "定时", exact: true }).click();
		await expect(initialSettings.getByRole("textbox", { name: "计划发布时间" })).toBeVisible();
		expect(writes).toHaveLength(0);
		await initialSettings.getByRole("button", { name: "关闭" }).click();
		await expect(initialSettings).toBeHidden();

		// 标题为空时点击顶栏「定时发布」先校验标题，不发请求
		await page.getByRole("button", { name: "定时发布", exact: true }).click();
		const title = page.getByRole("textbox", { name: "文章标题" });
		await expect(title).toBeFocused();
		await expect(title).toHaveAccessibleDescription("请填写标题");
		expect(writes).toHaveLength(0);

		await title.fill("窄屏排期");
		const schedule = async (fillSlug = false) => {
			await openSettings();
			const settingsDialog = page.getByRole("dialog", { name: "文章设置" });
			await settingsDialog.getByRole("radio", { name: "定时", exact: true }).click();
			if (fillSlug) {
				await settingsDialog
					.getByRole("textbox", { name: "文章 slug" })
					.fill("mobile-scheduling");
			}
			const planInput = settingsDialog.getByRole("textbox", { name: "计划发布时间" });
			await planInput.fill("2099-04-03 09:20");
			await planInput.press("Enter");
			await planInput.press("Tab");
			await settingsDialog.getByRole("button", { name: "关闭" }).click();
			await expect(settingsDialog).toBeHidden();
			await page.getByRole("button", { name: "定时发布", exact: true }).click();
		};
		rejectNextStatus();
		await schedule(true);
		await expect(page).toHaveURL(/\/admin\/posts\/00000000-0000-4000-8000-000000000053$/);
		await expect(page.getByPlaceholder("文章标题…")).toHaveValue("窄屏排期");
		await expect(page.getByText(/草稿已保存，排期未保存/)).toBeVisible();
		await schedule();
		await expect(page).toHaveURL(/\/admin\/posts\/?\?status=scheduled/);
		await page.getByRole("button", { name: "窄屏排期", exact: true }).click();
		await page.getByPlaceholder("文章标题…").fill("排期中的修改");
		await page.getByRole("button", { name: "保存修改" }).click();
		await expect(page).toHaveURL(/status=scheduled/);
		const row = page
			.getByRole("row")
			.filter({ has: page.getByRole("button", { name: "排期中的修改", exact: true }) });
		await expect(row.locator("time").first()).toHaveAttribute(
			"datetime",
			"2099-04-03T01:20:00.000Z",
		);
		expect(writes.map((write) => write.method)).toEqual([
			"POST",
			"PATCH",
			"PUT",
			"PATCH",
			"PUT",
		]);
		expect(writes.at(-1)?.body).not.toHaveProperty("status");
		expect(writes.at(-1)?.body).not.toHaveProperty("scheduled_at");
	});
});

test("文章清单展示状态计数、系列与来源筛选，窄屏表内横向滚动不溢出整页", async ({
	page,
	context,
}) => {
	await articles(context);
	await openClientPage(page, "/admin/posts");
	await expect(page.getByRole("tab", { name: /^全部/ })).toContainText("52");
	await expect(page.getByRole("tab", { name: /^已发布/ })).toContainText("50");
	await expect(page.getByRole("tab", { name: /^草稿/ })).toContainText("1");
	await expect(page.getByRole("tab", { name: /^定时/ })).toContainText("1");
	await expect(page.getByRole("link", { name: /^系列\s*1$/ })).toHaveAttribute(
		"href",
		"/admin/series",
	);

	// 按来源筛选「转载」只保留文章05
	await page.getByRole("combobox", { name: "按来源筛选" }).click();
	await page.getByRole("option", { name: "转载", exact: true }).click();
	const table = page.getByRole("table", { name: "文章列表" });
	await expect(table.getByRole("row")).toHaveCount(2);
	await expect(table.getByRole("row").nth(1)).toContainText("文章05");
	await expect(table.getByRole("row").nth(1)).toContainText("转载");
	await page.getByRole("button", { name: "清除筛选" }).click();
	await expect(table.getByRole("row")).toHaveCount(21);

	// 按系列筛选「Violet 架构手记」只保留文章02
	await page.getByRole("combobox", { name: "按系列筛选" }).click();
	await page.getByRole("option", { name: "Violet 架构手记" }).click();
	await expect(table.getByRole("row")).toHaveCount(2);
	await expect(table.getByRole("row").nth(1)).toContainText("文章02");
	await page.getByRole("button", { name: "清除筛选" }).click();

	// 窄屏下表格内部横向滚动，整页不出现水平溢出
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(table).toBeVisible();
	const overflow = await table.evaluate((tbl) => {
		let el = tbl.parentElement;
		let tableScrollable = false;
		while (el && el !== document.body) {
			const style = window.getComputedStyle(el);
			if (
				(style.overflowX === "auto" || style.overflowX === "scroll") &&
				el.scrollWidth > el.clientWidth + 1
			) {
				tableScrollable = true;
				break;
			}
			el = el.parentElement;
		}
		return {
			docOverflow: document.documentElement.scrollWidth - window.innerWidth,
			tableScrollable,
		};
	});
	expect(overflow.docOverflow).toBeLessThanOrEqual(1);
	expect(overflow.tableScrollable).toBe(true);
});

test("写文章工作台：实时预览、转载原文与逐篇互动开关落库，窄屏抽屉切回不丢正文", async ({
	page,
	context,
}) => {
	const { writes } = await articles(context);
	await openClientPage(page, "/admin/posts/new");
	// 右侧栏发布意图切换仅联动顶栏主按钮与内联定时控件，不触发 API 请求
	await expect(page.getByRole("button", { name: "保存草稿", exact: true })).toBeVisible();
	await page.getByRole("radio", { name: "发布", exact: true }).click();
	await expect(page.getByRole("button", { name: "发布", exact: true })).toBeVisible();
	await page.getByRole("radio", { name: "定时", exact: true }).click();
	await expect(page.getByRole("button", { name: "定时发布", exact: true })).toBeVisible();
	await expect(page.getByRole("textbox", { name: "计划发布时间" })).toBeVisible();
	await page.getByRole("radio", { name: "草稿", exact: true }).click();
	await expect(page.getByRole("button", { name: "保存草稿", exact: true })).toBeVisible();
	expect(writes).toHaveLength(0);

	await page.getByRole("textbox", { name: "文章标题" }).fill("架构工作台验收");
	await page.getByRole("textbox", { name: "文章 slug" }).fill("workbench-e2e");

	// 在编辑器输入两段正文并验证块级操作槽（拖动排序 + 轻点开菜单）与无横向溢出
	const prose = page.locator(".ProseMirror").first();
	await prose.click();
	await page.keyboard.type("这是一段实时预览正文");
	await page.keyboard.press("Enter");
	await page.keyboard.type("第二段可拖动排序");

	const firstBlock = prose.locator("p").first();
	const secondBlock = prose.locator("p").nth(1);
	await firstBlock.hover();
	const gutter = page.getByTestId("editor-block-gutter");
	await expect(gutter).toBeVisible();

	// 按住 ⋮⋮ 先向左滑出编辑区左缘再向下拖到第二段下方（回归：越过左缘不能卸载手柄丢掉拖拽效果）
	const grip = gutter.getByRole("button", { name: "块操作" });
	const gripBox = await grip.boundingBox();
	const secondBox = await secondBlock.boundingBox();
	if (!gripBox || !secondBox) throw new Error("未获取到块手柄或段落位置");
	await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
	await page.mouse.down();
	await page.mouse.move(gripBox.x - 40, secondBox.y + secondBox.height + 8, {
		steps: 6,
	});
	await expect(page.getByTestId("editor-block-drag-ghost")).toBeVisible();
	await expect(page.getByTestId("editor-block-drop-line")).toBeVisible();
	await page.mouse.up();
	await expect(page.getByTestId("editor-block-drag-ghost")).toHaveCount(0);
	await expect(prose.locator("p").first()).toContainText("第二段可拖动排序");
	await expect(prose.locator("p").nth(1)).toContainText("这是一段实时预览正文");

	// 轻点 ⋮⋮ 打开菜单（无上移/下移），删除第一段恢复单段正文
	await prose.locator("p").first().hover();
	await gutter.getByRole("button", { name: "块操作" }).click();
	await expect(page.getByRole("menuitem", { name: "上移" })).toHaveCount(0);
	await expect(page.getByRole("menuitem", { name: "下移" })).toHaveCount(0);
	await page.getByRole("menuitem", { name: "删除" }).click();
	await expect(prose.locator("p")).toHaveCount(1);
	await expect(prose.locator("p").first()).toContainText("这是一段实时预览正文");

	const editorOverflow = await page
		.getByTestId("editor-workspace")
		.evaluate((el) => el.scrollWidth - el.clientWidth);
	expect(editorOverflow).toBeLessThanOrEqual(1);

	await page.getByRole("button", { name: "预览", exact: true }).click();
	const preview = page.getByRole("dialog", { name: /实时预览/ });
	await expect(preview.getByRole("heading", { level: 1, name: "架构工作台验收" })).toBeVisible();
	await expect(preview.getByText("这是一段实时预览正文")).toBeVisible();
	await preview.getByRole("button", { name: "关闭", exact: true }).click();

	// 切换转载来源并关闭本篇评论与划词批注
	await page.getByRole("radio", { name: "转载", exact: true }).click();
	await page
		.getByRole("textbox", { name: "原文地址" })
		.fill("https://example.com/original-article");
	await page.getByRole("switch", { name: "允许评论" }).click();
	await page.getByRole("switch", { name: "允许批注" }).click();

	// 窄屏打开设置抽屉切到目录再关闭，验证正文不丢失
	await page.setViewportSize({ width: 390, height: 844 });
	await page.getByRole("button", { name: "打开文章设置" }).click();
	const sheet = page.getByRole("dialog", { name: "文章设置" });
	await sheet.getByRole("radio", { name: "目录" }).click();
	await expect(sheet.getByText("正文里还没有标题")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(prose).toContainText("这是一段实时预览正文");

	// 保存草稿并验证 payload 包含 canonical_url、allow_comments=false、allow_annotations=false
	await page.getByRole("button", { name: "保存草稿" }).click();
	await expect.poll(() => writes.length).toBeGreaterThanOrEqual(1);
	expect(writes[0].method).toBe("POST");
	expect(writes[0].body).toMatchObject({
		title: "架构工作台验收",
		slug: "workbench-e2e",
		canonical_url: "https://example.com/original-article",
		allow_comments: false,
		allow_annotations: false,
	});
});

test("画布导入文件和链接替换当前文章，原地保存不新建草稿", async ({ page, context }) => {
	const { writes } = await articles(context);
	const id = "00000000-0000-4000-8000-000000000003";
	const url = "https://example.org/reading-notes";
	let importedUrl: string | undefined;
	await context.route("**/api/v1/admin/posts/import-url", (route) => {
		importedUrl = route.request().postDataJSON().url;
		return route.fulfill({
			json: {
				data: { html: "<p>来自链接的<strong>读书笔记</strong></p>", title: "参考资料" },
			},
		});
	});
	await openClientPage(page, `/admin/posts/${id}`);
	const more = page.getByRole("button", { name: "更多写作工具" });
	await more.click();
	await page.getByRole("menuitem", { name: "展开格式工具栏" }).click();
	const file = page.getByRole("button", { name: "从文件导入正文" });
	const [chooser] = await Promise.all([page.waitForEvent("filechooser"), file.click()]);
	await chooser.setFiles({
		name: "walk.md",
		mimeType: "text/markdown",
		buffer: Buffer.from("## 散步记录\n\n本地文稿"),
	});
	const editor = page.locator(".ProseMirror");
	await expect(editor.getByRole("heading", { level: 2, name: "散步记录" })).toBeVisible();
	await expect(editor).not.toContainText("只有后台可见的草稿正文");
	await page.keyboard.press("Control+s");
	await expect.poll(() => writes.map((w) => w.method)).toEqual(["PUT"]);
	expect(writes[0].body.content_md).toContain("## 散步记录");

	await more.click();
	await page.getByRole("menuitem", { name: "切换 Markdown 源码" }).click();
	await page.getByRole("button", { name: "从链接导入正文" }).click();
	const dialog = page.getByRole("dialog", { name: "导入远程链接" });
	await dialog.getByRole("textbox", { name: "网页 URL" }).fill(url);
	await dialog.getByRole("button", { name: "导入", exact: true }).click();
	const source = page.locator(".cm-content");
	await expect(source).toContainText("来自链接的**读书笔记**");
	await expect(source).not.toContainText("散步记录");
	expect(importedUrl).toBe(url);
	await page.keyboard.press("Control+s");
	await expect.poll(() => writes.map((w) => w.method)).toEqual(["PUT", "PUT"]);
	expect(writes[1].body).toMatchObject({
		title: "文章03",
		slug: "article-3",
		content_html: "<p>来自链接的<strong>读书笔记</strong></p>",
	});
	await expect(page).toHaveURL(new RegExp(`/admin/posts/${id}$`));
});
