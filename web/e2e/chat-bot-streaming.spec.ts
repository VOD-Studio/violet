import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Route, test } from "@playwright/test";
import { handle } from "./mock-data.mjs";

const clientDir = join(import.meta.dirname, "..", "dist", "client");

const self = {
	id: "30000000-0000-0000-0000-000000000001",
	username: "contract",
	display_name: "Contract",
	avatar_url: "",
};
const bot = {
	id: "30000000-0000-0000-0000-000000000002",
	username: "bot",
	display_name: "Bot",
	avatar_url: "",
	is_bot: true,
};
const createdAt = "2026-09-23T10:00:00Z";

type MockStep = {
	id: string;
	kind?: "think";
	name: string;
	icon?: string;
	detail?: string;
	text?: string;
	status: "running" | "completed" | "failed";
	sources?: { title: string; url: string }[];
	duration_ms?: number;
};

const thinking: MockStep = {
	id: "step_1",
	kind: "think",
	name: "思考",
	text: "先看看有没有新资料",
	status: "completed",
	duration_ms: 8200,
};
const searching: MockStep = {
	id: "step_2",
	name: "联网检索",
	icon: "web",
	detail: "虎尾兰 养护",
	status: "running",
};
const searched: MockStep = {
	...searching,
	status: "completed",
	sources: [
		{ title: "虎尾兰怎么养", url: "https://www.example.com/care" },
		{ title: "多久浇一次水", url: "https://example.org/water" },
	],
};

test("自动账号的回复随生成更新，断线后回查最新内容", async ({ page, context }) => {
	await page.clock.setFixedTime(new Date(createdAt));
	await context.addCookies([
		{ name: "contract_admin", value: "1", url: "http://127.0.0.1:4173" },
	]);
	await page.addInitScript(() => {
		const listeners = new Set<EventListenerOrEventListenerObject>();
		class ControlledEventSource {
			addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
				if (type === "chat") listeners.add(listener);
			}
			close() {
				listeners.clear();
			}
		}
		Object.defineProperty(window, "EventSource", { value: ControlledEventSource });
		(window as Window & { emitChat?: (payload: unknown) => void }).emitChat = (payload) => {
			const event = new MessageEvent("chat", { data: JSON.stringify(payload) });
			for (const listener of listeners) {
				if (typeof listener === "function") listener(event);
				else listener.handleEvent(event);
			}
		};
	});
	let savedContent = "";
	let savedStatus = "pending";
	let savedRevision = 0;
	let savedToolCalls: MockStep[] = [];
	let messageReads = 0;
	const message = () => ({
		id: "m1",
		conversation_id: "c1",
		sender: bot,
		type: "text",
		content: savedContent,
		bot_reply: {
			status: savedStatus,
			revision: savedRevision,
			updated_at: createdAt,
			tool_calls: savedToolCalls,
		},
		reactions: [],
		is_deleted: false,
		created_at: createdAt,
	});
	const conversation = () => ({
		id: "c1",
		kind: "direct",
		title: "Bot",
		owner: self,
		members: [self, bot].map((user) => ({
			user,
			role: "member",
			joined_at: createdAt,
			is_muted: false,
		})),
		last_message: message(),
		unread_count: 0,
		created_at: createdAt,
		updated_at: createdAt,
	});
	const reply = (route: Route, data: unknown, paged = false) =>
		route.fulfill({
			json: {
				data,
				...(paged ? { meta: { pagination: { limit: 50, has_more: false } } } : {}),
			},
		});
	await page.route("**/*", async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const path = url.pathname;
		if (path.startsWith("/assets/")) {
			const file = join(clientDir, path);
			if (!existsSync(file)) return route.abort();
			return route.fulfill({
				contentType: path.endsWith(".css")
					? "text/css"
					: path.endsWith(".woff2")
						? "font/woff2"
						: "application/javascript",
				body: readFileSync(file),
			});
		}
		if (!path.startsWith("/api/")) return route.continue();
		if (path === "/api/v1/chat/conversations") return reply(route, [conversation()], true);
		if (path === "/api/v1/chat/conversations/c1") return reply(route, conversation());
		if (path === "/api/v1/chat/conversations/c1/members")
			return reply(route, conversation().members);
		if (path === "/api/v1/chat/conversations/c1/messages") {
			messageReads++;
			return reply(route, [message()], true);
		}
		if (path === "/api/v1/chat/unread-count") return reply(route, { unread_count: 0 });
		const result = handle(request.method(), path, url.search, "contract_admin=1");
		return route.fulfill({
			status: result.status,
			contentType: "application/json",
			body: result.body,
		});
	});
	await page.goto("/chat?c=c1");
	const bubble = page.getByTestId("chat-message-m1");
	await expect(bubble).toContainText("正在想");
	await page.waitForLoadState("networkidle");
	const initialReads = messageReads;
	const line = bubble.getByRole("button", { name: /看了 2 个来源/ });
	/** 动画进行中连续量几次高度，返回有几种结果。 */
	const jumps = async () => {
		await page.waitForTimeout(400);
		return bubble.evaluate(async (node) => {
			const seen = new Set<number>();
			for (let i = 0; i < 20; i++) {
				await new Promise(requestAnimationFrame);
				seen.add(Math.round(node.getBoundingClientRect().height));
			}
			return seen.size;
		});
	};
	for (const [id, status, content, steps, summary] of [
		["", "thinking", "", [{ ...thinking, status: "running" }], "正在想"],
		["", "thinking", "", [thinking, searching], "联网检索"],
		["", "streaming", "第一段", [thinking, searched], "想了 8 秒 · 看了 2 个来源"],
		["1", "completed", "完整回复", [thinking, searched], "想了 8 秒 · 看了 2 个来源"],
	] as [string, string, string, MockStep[], string][]) {
		savedStatus = status;
		savedContent = content;
		savedRevision++;
		savedToolCalls = steps;
		await page.evaluate(
			(payload) =>
				(window as Window & { emitChat?: (payload: unknown) => void }).emitChat?.(payload),
			{
				id,
				type: "message.updated",
				data: {
					conversation_id: "c1",
					message_id: "m1",
					content,
					bot_reply: message().bot_reply,
				},
			},
		);
		if (content) {
			await expect(line).toHaveText(summary);
			await expect(line).toHaveAttribute("aria-expanded", "false");
			await expect(bubble).toContainText(content);
			await expect(bubble.locator("[data-running]")).toHaveCount(0);
		} else {
			await expect(bubble.getByText(summary)).toBeVisible();
			await expect(bubble.locator("[data-running]")).toHaveCount(1);
			expect(await jumps(), "图标在动时气泡不跟着变高").toBe(1);
		}
		await expect(bubble.getByRole("status")).toHaveText(
			status === "completed" ? "" : "正在回复",
		);
	}
	const bodyBounds = () => bubble.getByText("完整回复").boundingBox();
	const collapsed = await bodyBounds();
	await line.click();
	await expect(bubble.getByText("先看看有没有新资料")).toBeVisible();
	await expect(bubble.getByRole("link", { name: /虎尾兰怎么养/ }).first()).toHaveAttribute(
		"href",
		"https://www.example.com/care",
	);
	const expanded = await bodyBounds();
	expect(expanded?.x, "展开过程不改变正文的左边缘").toBe(collapsed?.x);
	expect(messageReads).toBe(initialReads);
	savedContent = "断线后的最终正文";
	await page.evaluate(
		(payload) =>
			(window as Window & { emitChat?: (payload: unknown) => void }).emitChat?.(payload),
		{ id: "4", type: "message.updated", data: { conversation_id: "c1", message_id: "m1" } },
	);
	await expect(bubble).toContainText(savedContent);
	expect(messageReads).toBeGreaterThan(initialReads);
	await page.reload();
	await expect(page.getByTestId("chat-message-m1")).toContainText(savedContent);
	const reloaded = page.getByTestId("bot-reply");
	const replyWidth = await reloaded.evaluate((node) => node.clientWidth);
	const messageWidth = await page
		.getByTestId("chat-message-m1")
		.evaluate((node) => node.clientWidth);
	expect(replyWidth, "短回复随内容收缩，不占满消息列").toBeLessThan(messageWidth * 0.75);
	await page.setViewportSize({ width: 375, height: 812 });
	await reloaded.getByRole("button", { name: /看了 2 个来源/ }).click();
	await expect(reloaded.getByText("多久浇一次水").first()).toBeVisible();
	await reloaded.getByRole("button", { name: "2 个来源", exact: true }).click();
	await expect(reloaded.getByText("多久浇一次水").last()).toBeInViewport();
	const bounds = await reloaded.boundingBox();
	expect(bounds).not.toBeNull();
	expect(bounds?.x ?? -1).toBeGreaterThanOrEqual(0);
	expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(375);
});
