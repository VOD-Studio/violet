import { expect, type Page, test } from "@playwright/test";
import { chatPeer, chatSelf, prepareChat } from "./chat-harness";

const mofu = {
	id: "40000000-0000-0000-0000-000000000001",
	username: "mofu",
	display_name: "Mofu",
	avatar_url: "",
	is_bot: true,
};
const guest = {
	user: mofu,
	role: "member",
	joined_at: "2026-11-16T08:00:00Z",
	is_muted: false,
	can_speak: true,
	description: "能看网页、读文件，也能帮忙跑命令",
	invited_by: chatPeer,
};
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

let clock = 60;
function message(id: string, sender: object, content: string, more: object = {}) {
	clock -= 0.5;
	return {
		id,
		conversation_id: "c1",
		sender,
		type: "text",
		content,
		reactions: [],
		is_deleted: false,
		created_at: ago(clock),
		...more,
	};
}
const quote = (id: string, sender: object, content: string) => ({
	reply_to: { id, sender, type: "text", content, is_deleted: false },
});
const failed = (reply: object) => ({
	bot_reply: { status: "failed", revision: 3, updated_at: ago(20), ...reply },
});
const live = (reply: object) => ({
	bot_reply: { status: "thinking", revision: 2, updated_at: ago(0), ...reply },
});

const TABLE = [
	"| 地点 | 周一 | 周二 | 周三 | 周四 | 周五 | 周六 |",
	"| --- | --- | --- | --- | --- | --- | --- |",
	"| 北岸码头 | 东风 3 级 | 东风 2 级 | 无风，有雾 | 南风 2 级 | 南风 3 级 | 无风，有雾 |",
	"| 南岸栈道 | 东风 4 级 | 东风 3 级 | 微风，薄雾 | 南风 3 级 | 南风 4 级 | 微风，晴 |",
].join("\n");
const CODE = `\`\`\`ts\n${Array.from({ length: 24 }, (_, i) => `const step${i + 1} = ${i + 1};`).join("\n")}\n\`\`\``;

const open = (page: Page, newer: readonly Record<string, unknown>[], more = {}) =>
	prepareChat(page, { newer, guests: [guest], ...more });

test("没写完的几种原因各有说法和接下来能做的", async ({ page }) => {
	await open(page, [
		message("q1", chatSelf, "周六几点集合"),
		message("a1", mofu, "先看风，再看", {
			...quote("q1", chatSelf, "周六几点集合"),
			bot_reply: { status: "completed", revision: 3, reason: "length", updated_at: ago(20) },
		}),
		message("a2", mofu, "", {
			...quote("q1", chatSelf, "周六几点集合"),
			...failed({ reason: "model" }),
		}),
		message("a3", mofu, "", {
			...quote("q1", chatSelf, "周六几点集合"),
			...failed({ reason: "quota" }),
		}),
		message("a4", mofu, "", {
			...quote("q1", chatSelf, "周六几点集合"),
			...failed({ reason: "approval" }),
		}),
		message("a5", mofu, "", {
			...quote("q1", chatSelf, "周六几点集合"),
			...failed({ problem: "转文字的服务没有回应" }),
		}),
	]);
	for (const [id, text, action] of [
		["a1", "话没说完，到长度上限了", "接着说"],
		["a2", "连不上它的模型，不是你的问题", "再试一次"],
		["a4", "过了 10 分钟没人点头，没有做", "再问一次"],
		["a5", "转文字的服务没有回应", "再试一次"],
	]) {
		const article = page.getByTestId(`chat-message-${id}`);
		await expect(article.getByText(text)).toBeVisible();
		await expect(article.getByRole("button", { name: action })).toBeVisible();
	}
	const quota = page.getByTestId("chat-message-a3");
	await expect(quota.getByText("额度用完了")).toBeVisible();
	await expect(quota.getByRole("button", { name: "再试一次" })).toHaveCount(0);
	// 灵伴的几条不并在一起，各有各的头像
	await expect(page.getByRole("button", { name: "Mofu 的资料" })).toHaveCount(5);
});

test("等别人点头时写明等谁，自己不能替他决定", async ({ page }) => {
	await open(page, [
		message("q1", chatPeer, "测试过了就推上去"),
		message("a1", mofu, "测试都过了。", {
			...quote("q1", chatPeer, "测试过了就推上去"),
			...live({
				approval: {
					id: "p1",
					title: "推到主分支",
					command: "git push origin main",
					expires_at: new Date(Date.now() + 600_000).toISOString(),
					user_id: chatPeer.id,
				},
			}),
		}),
	]);
	const article = page.getByTestId("chat-message-a1");
	await expect(article.getByRole("button", { name: /等 林间 点头/ })).toBeVisible();
	await expect(article.getByText("推到主分支").first()).toBeVisible();
	await expect(page.getByRole("button", { name: "同意", exact: true })).toHaveCount(0);
});

test("排着队的消息能让灵伴先回", async ({ page }) => {
	await open(page, [
		message("q1", chatSelf, "@Mofu 查一下周六的雾"),
		message("a1", mofu, "", { ...quote("q1", chatSelf, "查一下周六的雾"), ...live({}) }),
		message("q2", chatSelf, "@Mofu 几点集合", { bot_queued: true }),
	]);
	const sent = page.waitForRequest((request) => request.url().endsWith("/q2/answer-next"));
	const queued = page.getByTestId("chat-message-q2");
	await expect(queued.getByText("答完上一条就回这条")).toBeVisible();
	await queued.getByRole("button", { name: "先回这条" }).click();
	expect((await sent).method()).toBe("POST");
});

test("会话列表写灵伴在做什么，太久没有动静就不写", async ({ page }) => {
	const { bot_reply } = live({
		tool_calls: [
			{ id: "s", name: "在网上找", icon: "search", detail: "周六 湖边", status: "running" },
		],
	});
	const searching = message("x1", mofu, "", { bot_reply });
	await open(page, [], {
		others: [
			{ id: "c2", title: "拍雾小队", active_replies: [searching] },
			{
				id: "c3",
				title: "旧的",
				active_replies: [
					{ ...searching, bot_reply: { ...bot_reply, updated_at: ago(10) } },
				],
			},
		],
	});
	const busy = page.locator('[data-conversation-id="c2"]');
	await expect(busy).toContainText("Mofu 正在找 周六 湖边");
	await expect(busy.locator('[data-row-brook="find"]')).toBeVisible();
	const quiet = page.locator('[data-conversation-id="c3"]');
	await expect(quiet).toBeVisible();
	await expect(quiet.locator("[data-row-brook]")).toHaveCount(0);
});

test("宽表横着滑，第一列留在原处；长代码先收起", async ({ page }) => {
	await open(page, [
		message("q1", chatSelf, "这周的风"),
		message("a1", mofu, `${TABLE}\n\n${CODE}`, {
			...quote("q1", chatSelf, "这周的风"),
			bot_reply: { status: "completed", revision: 3, updated_at: ago(20) },
		}),
	]);
	await page.setViewportSize({ width: 390, height: 844 });
	const article = page.getByTestId("chat-message-a1");
	const table = article.getByRole("region", { name: "表格" });
	const first = table.getByRole("cell", { name: "北岸码头" });
	const before = await first.boundingBox();
	const overflow = await table.evaluate((node) => {
		node.scrollLeft = 9999;
		return node.scrollLeft;
	});
	expect(overflow).toBeGreaterThan(100);
	expect((await first.boundingBox())?.x).toBeCloseTo(before?.x ?? 0, 0);
	const code = article.locator(".v-code-block__body");
	expect((await code.boundingBox())?.height).toBeLessThanOrEqual(252);
	await article.getByRole("button", { name: "展开全部 24 行" }).click();
	expect((await code.boundingBox())?.height).toBeGreaterThan(400);
});

test("点灵伴的头像打开资料卡，写着谁请来的", async ({ page }) => {
	await open(page, [
		message("q1", chatSelf, "在吗"),
		message("a1", mofu, "在。", {
			...quote("q1", chatSelf, "在吗"),
			bot_reply: { status: "completed", revision: 3, updated_at: ago(20) },
		}),
	]);
	await page.getByRole("button", { name: "Mofu 的资料" }).click();
	const card = page.getByRole("dialog", { name: "Mofu" });
	await expect(card.getByText("林间 请进来的")).toBeVisible();
	await expect(card.getByText("能看网页、读文件，也能帮忙跑命令")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(card).toHaveCount(0);
});
