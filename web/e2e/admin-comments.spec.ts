import { type BrowserContext, expect, test } from "@playwright/test";
import { loadClient } from "./client";
import { authenticated, openClientPage } from "./support";

interface MockComment {
	id: string;
	post_id: string;
	post_title: string;
	post_slug: string;
	parent_id?: string;
	reply_to_name?: string;
	parent_body?: string;
	depth: number;
	author_name: string;
	avatar_url: string;
	author_provider?: "github" | "google";
	body: string;
	pictures: [];
	is_author: boolean;
	is_ai?: boolean;
	anchor?: {
		block_id: string;
		start_offset: number;
		end_offset: number;
		selected_text: string;
		block_text_hash: string;
	};
	moderation_hits?: {
		source: string;
		rule_type: string;
		category: string;
		label: string;
		action: string;
	}[];
	has_ip_hash?: boolean;
	has_email?: boolean;
	status: "pending" | "approved" | "spam" | "deleted";
	created_at: string;
}

async function setupCommentsAPI(context: BrowserContext) {
	await loadClient(context);
	await authenticated(context, [
		"admin:access",
		"comment:view",
		"comment:approve",
		"comment:delete",
		"moderation:view",
		"moderation:manage",
	]);

	const store: MockComment[] = [
		{
			id: "00000000-0000-4000-8000-000000000001",
			post_id: "10000000-0000-4000-8000-000000000001",
			post_title: "关于异步队列的设计",
			post_slug: "async-queue",
			depth: 0,
			author_name: "林深",
			avatar_url: "",
			author_provider: "github",
			body: "这一段的状态机解释很清楚",
			pictures: [],
			is_author: false,
			anchor: {
				block_id: "blk-1",
				start_offset: 0,
				end_offset: 11,
				selected_text: "通过单队列保证顺序消费",
				block_text_hash: "hash-1",
			},
			has_ip_hash: true,
			has_email: true,
			status: "pending",
			created_at: "2026-12-03T06:00:00Z",
		},
		{
			id: "00000000-0000-4000-8000-000000000002",
			post_id: "10000000-0000-4000-8000-000000000002",
			post_title: "前端状态管理实践",
			post_slug: "state-management",
			parent_id: "00000000-0000-4000-8000-000000000003",
			reply_to_name: "老王",
			parent_body: "原评论讨论了缓存失效策略",
			depth: 1,
			author_name: "小陈",
			avatar_url: "",
			body: "附带链接测试 https://a.test https://b.test https://c.test",
			pictures: [],
			is_author: false,
			moderation_hits: [
				{
					source: "local",
					rule_type: "link_limit",
					category: "ad",
					label: "包含 3 条链接（超过上限 2）",
					action: "review",
				},
			],
			has_ip_hash: true,
			has_email: false,
			status: "pending",
			created_at: "2026-12-03T06:10:00Z",
		},
		{
			id: "00000000-0000-4000-8000-000000000003",
			post_id: "10000000-0000-4000-8000-000000000002",
			post_title: "前端状态管理实践",
			post_slug: "state-management",
			depth: 0,
			author_name: "老王",
			avatar_url: "",
			body: "原评论讨论了缓存失效策略",
			pictures: [],
			is_author: false,
			status: "approved",
			created_at: "2026-12-03T05:00:00Z",
		},
	];

	const replyRequests: { id: string; body: string; approve_parent: boolean }[] = [];

	await context.route("**/api/v1/admin/comments/counts*", (route) => {
		const counts = {
			all: store.length,
			pending: store.filter((c) => c.status === "pending").length,
			approved: store.filter((c) => c.status === "approved").length,
			spam: store.filter((c) => c.status === "spam").length,
			deleted: store.filter((c) => c.status === "deleted").length,
		};
		return route.fulfill({ json: { data: counts } });
	});

	await context.route("**/api/v1/admin/comments/*/reply", async (route) => {
		const id = route.request().url().split("/admin/comments/")[1].split("/reply")[0];
		const payload = route.request().postDataJSON() as {
			body: string;
			approve_parent?: boolean;
		};
		replyRequests.push({
			id,
			body: payload.body,
			approve_parent: !!payload.approve_parent,
		});
		const parent = store.find((c) => c.id === id);
		let parentApproved = false;
		if (parent && payload.approve_parent && parent.status !== "approved") {
			parent.status = "approved";
			parentApproved = true;
		}
		const reply: MockComment = {
			id: `00000000-0000-4000-8000-0000000000${10 + replyRequests.length}`,
			post_id: parent?.post_id ?? "p-1",
			post_title: parent?.post_title ?? "",
			post_slug: parent?.post_slug ?? "",
			parent_id: id,
			reply_to_name: parent?.author_name,
			depth: 1,
			author_name: "admin",
			avatar_url: "",
			body: payload.body,
			pictures: [],
			is_author: false,
			status: "approved",
			created_at: "2026-12-03T07:00:00Z",
		};
		store.push(reply);
		return route.fulfill({
			status: 201,
			json: { data: { reply, parent_approved: parentApproved } },
		});
	});

	await context.route("**/api/v1/admin/comments?*", (route) => {
		const url = new URL(route.request().url());
		const status = url.searchParams.get("status");
		const type = url.searchParams.get("type");
		const filtered = store.filter((c) => {
			if (status && c.status !== status) return false;
			if (type === "annotation" && !c.anchor) return false;
			if (type === "free" && c.anchor) return false;
			return true;
		});
		return route.fulfill({
			json: {
				data: filtered,
				meta: {
					pagination: {
						page: 1,
						limit: 20,
						total: filtered.length,
						total_pages: 1,
					},
				},
			},
		});
	});

	await context.route("**/api/v1/admin/moderation/policies", (route) =>
		route.fulfill({ json: { data: [] } }),
	);

	return { store, replyRequests };
}

for (const [action, status] of [
	["通过", "approved"],
	["标垃圾", "spam"],
] as const) {
	test(`全部页混选时「${action}」只提交状态需要改变的评论`, async ({ context, page }) => {
		const { store } = await setupCommentsAPI(context);
		const [pending, spam, approved] = store;
		spam.status = "spam";
		const endpoint = "**/api/v1/admin/comments/batch-status";
		await context.route(endpoint, (route) =>
			route.fulfill({ json: { data: { affected: 2 } } }),
		);
		await openClientPage(page, "/admin/comments");
		await page.getByRole("tab", { name: /全部/ }).click();
		const queue = page.getByRole("region", { name: "评论队列" });
		await expect(queue.getByRole("checkbox")).toHaveCount(4);
		await queue.getByRole("checkbox", { name: "全选当前页评论" }).click();
		const toolbar = queue.getByRole("toolbar", { name: "批量操作" });
		await expect(toolbar.getByText("已选 3 项")).toBeVisible();
		const [request] = await Promise.all([
			page.waitForRequest(endpoint),
			toolbar.getByRole("button", { name: action }).click(),
		]);
		expect(request.method()).toBe("PATCH");
		const body = request.postDataJSON();
		expect(body.status).toBe(status);
		expect(body.ids.sort()).toEqual([
			pending.id,
			status === "approved" ? spam.id : approved.id,
		]);
		await expect(toolbar).toBeHidden();
	});
}

test("桌面端双栏工作台：切项防串扰、快捷键边界、只回复与回复并通过", async ({ context, page }) => {
	const { replyRequests } = await setupCommentsAPI(context);
	await openClientPage(page, "/admin/comments");

	await expect(page.getByRole("heading", { level: 1, name: "评论" })).toBeVisible();
	await expect(page.getByRole("tab", { name: /待审\s*2/ })).toBeVisible();
	await expect(page.getByText("通过单队列保证顺序消费")).toBeVisible();

	// 在回复框打字不触发快捷键
	const replyBox = page.getByLabel("回复内容");
	await replyBox.fill("先回复一条确认信息");
	await replyBox.press("j");
	await replyBox.press("a");
	await expect(page.getByText("通过单队列保证顺序消费")).toBeVisible();

	// 「只回复」保持待审计数为 2，且回复框清空后才可填下一条
	await page.getByRole("button", { name: "只回复" }).click();
	await expect.poll(() => replyRequests.length).toBe(1);
	expect(replyRequests[0]).toMatchObject({ approve_parent: false });
	await expect(replyBox).toHaveValue("");
	await expect(page.getByRole("tab", { name: /待审\s*2/ })).toBeVisible();

	// 「回复并通过」后待审数降为 1，自动前进到第二条并展示真实风控命中
	await replyBox.fill("已复核并公开");
	await page.getByRole("button", { name: "回复并通过" }).click();
	await expect.poll(() => replyRequests.length).toBe(2);
	expect(replyRequests[1]).toMatchObject({ approve_parent: true });
	await expect(page.getByRole("tab", { name: /待审\s*1/ })).toBeVisible();
	await expect(page.getByText("包含 3 条链接（超过上限 2）")).toBeVisible();
	await expect(page.getByText("通过单队列保证顺序消费")).toHaveCount(0);

	// 右上角审核规则跳转内容风控页
	await page.getByRole("link", { name: "审核规则" }).click();
	await expect(page).toHaveURL(/\/admin\/moderation$/);
});

test("移动端窄屏：列表进入详情，返回队列后保留原选中项", async ({ context, page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await setupCommentsAPI(context);
	await openClientPage(page, "/admin/comments");

	const queue = page.getByRole("region", { name: "评论队列" });
	await expect(queue).toBeVisible();
	await queue.getByRole("button", { name: /小陈/ }).click();

	await expect(page.getByText("包含 3 条链接（超过上限 2）")).toBeVisible();
	await page.getByRole("button", { name: "返回队列" }).click();

	await expect(queue).toBeVisible();
	const selectedRow = queue.locator('[data-selected="true"]');
	await expect(selectedRow).toContainText("小陈");
});
