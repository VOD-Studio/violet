import { expect, test } from "@playwright/test";
import { chatPeer, prepareChat } from "./chat-harness";

const bot = "helper@site-b.example";
const asker = "asker@site-b.example";
const owner = "30000000-0000-0000-0000-000000000001@site-a.example";
const people = {
	[bot]: { name: "小助手" },
	[asker]: { name: "小夏" },
	[owner]: { name: "Contract" },
};
const card = (id: string, index: number, content: Record<string, unknown>) => ({
	id,
	conversation_id: "c1",
	sender: { ...chatPeer, id: "bot", username: "helper", display_name: "小助手" },
	type: "text",
	content: `[卡片] ${content.title}`,
	reactions: [],
	is_deleted: false,
	created_at: `2026-11-16T08:10:0${index}Z`,
	card: {
		bot,
		fallback: "[卡片]",
		people,
		content: {
			version: 1,
			answerers: { site_admin: "site-a.example" },
			requested_by: asker,
			expires_at: "2999-01-01T00:00:00Z",
			actions: [
				{ id: "approve", text: "授予权限" },
				{ id: "reject", text: "不授权" },
			],
			...content,
		},
	},
});
const grant = {
	kind: "grant",
	title: "允许小助手在本群使用 2 项功能？",
	scope: "room",
	continue: { until: "2999-01-01T00:00:00Z", asked_by: asker, confirm: true },
	blocks: [
		{ type: "text", text: "想帮忙管管发广告的人", from: bot },
		{
			type: "checks",
			id: "functions",
			label: "权限",
			options: [
				{ id: "message.redact", text: "撤回消息", hint: "撤回别人发的消息" },
				{ id: "member.kick", text: "请人离开", hint: "每次先问叫它的人" },
			],
			value: ["message.redact", "member.kick"],
		},
		{
			type: "choice",
			id: "duration",
			label: "给多久",
			options: [
				{ id: "always", text: "一直" },
				{ id: "30d", text: "30 天" },
				{ id: "7d", text: "7 天" },
			],
			value: "always",
		},
	],
};

const confirm = {
	kind: "confirm",
	title: "把「广告号」禁言 30 分钟？",
	function: "禁言",
	subject: "禁言「广告号」",
	answerers: { users: [owner] },
	requested_by: owner,
	blocks: [{ type: "fields", items: [{ label: "时长", value: "30 分钟" }] }],
	actions: [
		{ id: "approve", text: "禁言", style: "danger" },
		{ id: "reject", text: "算了" },
	],
};

for (const width of [1440, 390]) {
	test(`机器人申请卡可以答复且不溢出 ${width}`, async ({ page }, testInfo) => {
		await page.setViewportSize({ width, height: 1000 });
		await prepareChat(page, {
			newer: [
				card("approved", 1, {
					...grant,
					result: {
						status: "approved",
						answered_by: owner,
						values: { functions: ["message.redact"] },
						expires_at: "2999-01-08T00:00:00Z",
					},
				}),
				card("confirm", 2, confirm),
				card("pending", 3, grant),
			],
		});
		const settings = {
			address: owner,
			allow_federated_dm: true,
			share_read_receipts: true,
			share_presence: true,
		};
		await page.route("**/api/v1/chat/federation/settings", (route) =>
			route.fulfill({ json: { data: settings } }),
		);
		const sent: unknown[] = [];
		await page.route("**/federation/actions", (route) => {
			sent.push(route.request().postDataJSON());
			return route.fulfill({
				status: 409,
				json: { error: "CONFLICT", message: "这张卡片已经处理过，或者过期了" },
			});
		});
		await page.reload();
		const pending = page.getByTestId("chat-message-pending").locator("kizuna-card");
		await pending.scrollIntoViewIfNeeded();
		await expect(pending.getByRole("button", { name: "授予权限", exact: true })).toBeVisible();
		await expect(
			page.getByTestId("chat-message-approved").getByRole("button", { name: "收回权限" }),
		).toBeVisible();
		await expect(pending.getByText("权限申请")).toBeVisible();
		const confirmation = page.getByTestId("chat-message-confirm").locator("kizuna-card");
		await expect(confirmation.getByText("执行确认")).toBeVisible();
		await expect(confirmation.getByRole("button", { name: "算了" })).toBeVisible();
		const box = await pending.boundingBox();
		if (!box) throw new Error("没有显示卡片");
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(width);
		await page.screenshot({ path: testInfo.outputPath("light.png") });
		await pending.getByText("请人离开").click();
		await pending.getByText("7 天").click();
		await pending.getByRole("button", { name: "授予权限", exact: true }).click();
		await expect(pending.getByText("这张卡片已经处理过，或者过期了")).toBeVisible();
		expect(sent).toEqual([
			expect.objectContaining({
				kind: "card",
				target_id: "pending",
				answer: {
					action: "approve",
					values: { functions: ["message.redact"], duration: "7d" },
				},
			}),
		]);
		await page.evaluate(() => document.documentElement.classList.add("dark"));
		await expect(pending).toHaveAttribute("theme", "dark");
		await page.screenshot({ path: testInfo.outputPath("dark.png") });
	});
}
