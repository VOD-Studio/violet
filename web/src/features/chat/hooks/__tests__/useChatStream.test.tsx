import { authKeys } from "@features/auth/api/keys";
import { useSessionStore } from "@shared/api/session";
import type { PagedResponse } from "@shared/api/types";
import {
	type InfiniteData,
	QueryClient,
	QueryClientProvider,
	QueryObserver,
} from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { chatKeys } from "../../api/keys";
import { useChatAlertStore } from "../../model/chat-alert-store";
import { useChatLiveReplies } from "../../model/chat-live-replies";
import { useChatTypingStore } from "../../model/chat-typing-store";
import type { ChatConversation, ChatMessage } from "../../model/types";
import { useChatStream } from "../useChatStream";

type MessagesCache = InfiniteData<PagedResponse<ChatMessage>>;

const message: ChatMessage = {
	id: "m1",
	conversation_id: "c1",
	sender: { id: "bot", username: "bot", display_name: "Bot", avatar_url: "" },
	type: "text",
	content: "占位",
	reactions: [],
	is_deleted: false,
	created_at: "2026-09-23T10:00:00Z",
};

function cacheWith(content: string): MessagesCache {
	return {
		pages: [{ data: [{ ...message, content }], pagination: { limit: 50 } }],
		pageParams: [""],
	};
}

function setupStream() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const listeners = new Map<string, (event: MessageEvent) => void>();
	vi.stubGlobal(
		"EventSource",
		class {
			addEventListener(name: string, callback: (event: MessageEvent) => void) {
				listeners.set(name, callback);
			}
			close() {}
		},
	);
	useSessionStore.setState({ sessionActive: true });
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={client}>{children}</QueryClientProvider>
	);
	const emit = (id: string, data: Record<string, unknown>) => {
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({ id, type: "message.updated", data }),
			}),
		);
	};
	return { client, wrapper, emit, listeners };
}

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	useSessionStore.setState({ sessionActive: false });
});

it("连续正文快照更新同一气泡，旧帧不会倒退，也不逐段失效查询", async () => {
	const { client, wrapper, emit } = setupStream();
	const key = chatKeys.messages("c1");
	client.setQueryData(key, cacheWith("占位"));
	client.setQueryData(chatKeys.messages("c2"), cacheWith("其他会话"));
	const conversation: ChatConversation = {
		id: "c1",
		kind: "direct",
		title: "",
		owner: message.sender,
		last_message: message,
		unread_count: 0,
		created_at: message.created_at,
		updated_at: message.created_at,
	};
	client.setQueryData(chatKeys.conversations(), {
		data: [conversation],
		pagination: { limit: 20 },
	});
	client.setQueryData(chatKeys.conversation("c1"), conversation);
	const invalidate = vi.spyOn(client, "invalidateQueries");
	renderHook(useChatStream, { wrapper });
	for (const [id, content] of [
		["1", "第一段"],
		["2", "第一段第二段"],
		["3", "完整回复"],
	]) {
		act(() =>
			emit(id, {
				conversation_id: "c1",
				message_id: "m1",
				content,
				edited_at: "2026-09-23T10:00:01Z",
			}),
		);
		await waitFor(() =>
			expect(client.getQueryData<MessagesCache>(key)?.pages[0].data[0].content).toBe(content),
		);
	}
	act(() =>
		emit("2", {
			conversation_id: "c1",
			message_id: "m1",
			content: "过期片段",
			edited_at: "2026-09-23T10:00:01Z",
		}),
	);
	expect(client.getQueryData<MessagesCache>(key)?.pages[0].data[0].content).toBe("完整回复");
	expect(
		client.getQueryData<MessagesCache>(chatKeys.messages("c2"))?.pages[0].data[0].content,
	).toBe("其他会话");
	expect(
		client.getQueryData<PagedResponse<ChatConversation>>(chatKeys.conversations())?.data[0]
			.last_message?.content,
	).toBe("完整回复");
	expect(
		client.getQueryData<ChatConversation>(chatKeys.conversation("c1"))?.last_message?.content,
	).toBe("完整回复");
	expect(invalidate).not.toHaveBeenCalled();
});

it("缺少正文快照时回查消息", () => {
	const { client, wrapper, emit } = setupStream();
	const key = chatKeys.messages("c1");
	client.setQueryData(key, cacheWith("旧正文"));
	renderHook(useChatStream, { wrapper });
	act(() => emit("4", { conversation_id: "c1", message_id: "m1" }));
	expect(client.getQueryState(key)?.isInvalidated).toBe(true);
});

it("Bot 生成快照同步正文、thinking 与完成状态", async () => {
	const { client, wrapper, emit } = setupStream();
	const key = chatKeys.messages("c1");
	client.setQueryData(key, cacheWith(""));
	renderHook(useChatStream, { wrapper });
	for (const [id, status, content] of [
		["1", "thinking", ""],
		["2", "streaming", "第一段"],
		["3", "completed", "最终回复"],
	]) {
		act(() =>
			emit(id, {
				conversation_id: "c1",
				message_id: "m1",
				content,
				bot_reply: {
					status,
					thinking: "已分析",
					revision: Number(id),
					updated_at: "2026-09-23T10:00:01Z",
				},
			}),
		);
		await waitFor(() =>
			expect(
				client.getQueryData<MessagesCache>(key)?.pages[0].data[0].bot_reply?.status,
			).toBe(status),
		);
	}
	const result = client.getQueryData<MessagesCache>(key)?.pages[0].data[0];
	expect(result?.content).toBe("最终回复");
	expect(result?.bot_reply?.thinking).toBe("已分析");
	expect(result?.edited_at).toBeUndefined();
});

it("没有 ID 的生成更新按版本写入，不打断查询也不回查", () => {
	const { client, wrapper, emit } = setupStream();
	const key = chatKeys.messages("c1");
	client.setQueryData(key, cacheWith(""));
	const cancel = vi.spyOn(client, "cancelQueries");
	renderHook(useChatStream, { wrapper });
	const progress = (revision: number, content: string) =>
		act(() =>
			emit("", {
				conversation_id: "c1",
				message_id: "m1",
				content,
				bot_reply: {
					status: "streaming",
					revision,
					updated_at: "2026-09-23T10:00:01Z",
					tool_calls: [
						{ kind: "think", name: "思考", text: "先查一下", status: "completed" },
						{
							name: "联网检索",
							detail: "虎尾兰",
							status: "running",
							sources: [
								{ title: "养护", url: "https://a.example" },
								{ title: "坏的", url: "javascript:alert(1)" },
								null,
							],
						},
					],
				},
			}),
		);
	progress(3, "第一段，第二段");
	progress(2, "第一段");
	const result = client.getQueryData<MessagesCache>(key)?.pages[0].data[0];
	expect(result?.content).toBe("第一段，第二段");
	expect(result?.bot_reply?.tool_calls).toEqual([
		{ kind: "think", name: "思考", text: "先查一下", status: "completed" },
		{
			name: "联网检索",
			detail: "虎尾兰",
			status: "running",
			sources: [{ title: "养护", url: "https://a.example" }],
		},
	]);
	expect(cancel).not.toHaveBeenCalled();
	expect(client.getQueryState(key)?.isInvalidated).toBe(false);
});

it("没打开的会话也跟着写灵伴在做什么，写完从列表上拿掉；排队的状态随推送更新", () => {
	const { client, wrapper, emit } = setupStream();
	const reply = (revision: number, status: string) => ({
		status,
		revision,
		updated_at: "2026-09-23T10:00:00Z",
		tool_calls: [],
	});
	const list = (): ChatConversation | undefined =>
		client.getQueryData<PagedResponse<ChatConversation>>(chatKeys.conversations())?.data[0];
	client.setQueryData(chatKeys.messages("c1"), cacheWith("问题"));
	client.setQueryData(chatKeys.conversations(), {
		data: [
			{
				id: "c2",
				kind: "room",
				title: "",
				unread_count: 0,
				created_at: "",
				updated_at: "",
				active_replies: [{ ...message, id: "a1", bot_reply: reply(1, "pending") }],
			},
		],
		pagination: { limit: 50 },
	});
	renderHook(useChatStream, { wrapper });
	const update = (revision: number, status: string, content: string) =>
		act(() =>
			emit("", {
				conversation_id: "c2",
				message_id: "a1",
				content,
				bot_reply: reply(revision, status),
			}),
		);
	update(3, "streaming", "写到一半");
	update(2, "thinking", "旧的");
	expect(list()?.active_replies?.[0]).toMatchObject({
		content: "写到一半",
		bot_reply: { revision: 3 },
	});
	update(4, "completed", "写完了");
	expect(list()?.active_replies).toEqual([]);

	act(() => emit("", { conversation_id: "c1", message_id: "m1", bot_queued: true }));
	expect(
		client.getQueryData<MessagesCache>(chatKeys.messages("c1"))?.pages[0].data[0].bot_queued,
	).toBe(true);
});

it("工具调用快照写入查询缓存并丢弃畸形条目", async () => {
	const { client, wrapper, emit } = setupStream();
	const key = chatKeys.messages("c1");
	client.setQueryData(key, cacheWith(""));
	renderHook(useChatStream, { wrapper });
	act(() =>
		emit("2", {
			conversation_id: "c1",
			message_id: "m1",
			content: "最终回复",
			bot_reply: {
				status: "completed",
				revision: 2,
				updated_at: "2026-09-23T10:00:01Z",
				tool_calls: [
					{
						id: "call-1",
						name: "web_search",
						status: "completed",
						arguments: '{"q":"violet"}',
						result: "三条结果",
						duration_ms: 3100,
					},
					"not-an-object",
					{ name: "" },
					{ status: "completed" },
					{ name: "web_fetch", status: "bogus" },
					{
						name: "js_sandbox",
						status: "failed",
						error: "语法错误",
						duration_ms: -1,
						id: 42,
						arguments: 12,
					},
				],
			},
		}),
	);
	await waitFor(() =>
		expect(
			client.getQueryData<MessagesCache>(key)?.pages[0].data[0].bot_reply?.tool_calls,
		).toBeDefined(),
	);
	expect(client.getQueryData<MessagesCache>(key)?.pages[0].data[0].bot_reply?.tool_calls).toEqual(
		[
			{
				id: "call-1",
				name: "web_search",
				status: "completed",
				arguments: '{"q":"violet"}',
				result: "三条结果",
				duration_ms: 3100,
			},
			{ name: "js_sandbox", status: "failed", error: "语法错误" },
		],
	);
});

it("含自定义表情的编辑回查按查看者解析的映射", () => {
	const { client, wrapper, emit } = setupStream();
	const key = chatKeys.messages("c1");
	client.setQueryData(key, cacheWith("旧正文"));
	renderHook(useChatStream, { wrapper });
	act(() =>
		emit("4", {
			conversation_id: "c1",
			message_id: "m1",
			content: "[cat:30000000-0000-0000-0000-000000000003]",
			edited_at: "2026-09-23T10:00:01Z",
		}),
	);
	expect(client.getQueryState(key)?.isInvalidated).toBe(true);
	expect(client.getQueryData<MessagesCache>(key)?.pages[0].data[0].content).toBe("旧正文");
});

it("取消在途的旧查询后应用实时正文", async () => {
	const { client, wrapper, emit } = setupStream();
	const key = chatKeys.messages("c1");
	client.setQueryData(key, cacheWith("占位"));
	renderHook(useChatStream, { wrapper });
	let release: (value: MessagesCache) => void = () => {};
	let aborted = false;
	const pending = client.fetchQuery({
		queryKey: key,
		queryFn: ({ signal }) =>
			new Promise<MessagesCache>((resolve) => {
				release = resolve;
				signal.addEventListener("abort", () => {
					aborted = true;
				});
			}),
	});
	act(() =>
		emit("5", {
			conversation_id: "c1",
			message_id: "m1",
			content: "新正文",
			edited_at: "2026-09-23T10:00:02Z",
		}),
	);
	await waitFor(() => expect(aborted).toBe(true));
	await waitFor(() =>
		expect(client.getQueryData<MessagesCache>(key)?.pages[0].data[0].content).toBe("新正文"),
	);
	release(cacheWith("过期响应"));
	await pending.catch(() => {});
	expect(client.getQueryData<MessagesCache>(key)?.pages[0].data[0].content).toBe("新正文");
});

it("首轮消息查询未完成时保留查询并应用最新片段", async () => {
	const { client, wrapper, emit } = setupStream();
	const key = chatKeys.messages("c1");
	let release: ((value: MessagesCache) => void) | undefined;
	let aborted = false;
	let reads = 0;
	const observer = new QueryObserver(client, {
		queryKey: key,
		queryFn: ({ signal }) => {
			reads++;
			return new Promise<MessagesCache>((resolve) => {
				release = resolve;
				signal.addEventListener("abort", () => {
					aborted = true;
				});
			});
		},
	});
	const unsubscribe = observer.subscribe(() => {});
	renderHook(useChatStream, { wrapper });
	for (const [id, content] of [
		["1", "第一段"],
		["2", "第一段第二段"],
		["3", "完整回复"],
	]) {
		act(() =>
			emit(id, {
				conversation_id: "c1",
				message_id: "m1",
				content,
				edited_at: "2026-09-23T10:00:01Z",
			}),
		);
	}
	expect(aborted).toBe(false);
	expect(reads).toBe(1);
	release?.(cacheWith("占位"));
	await waitFor(() =>
		expect(client.getQueryData<MessagesCache>(key)?.pages[0].data[0].content).toBe("完整回复"),
	);
	unsubscribe();
});

it("刚发生的新消息记入轻提示候选；重连补发的旧消息不记", () => {
	useChatAlertStore.getState().clear();
	const listeners = new Map<string, (event: MessageEvent) => void>();
	vi.stubGlobal(
		"EventSource",
		class {
			addEventListener(name: string, callback: (event: MessageEvent) => void) {
				listeners.set(name, callback);
			}
			close() {}
		},
	);
	useSessionStore.setState({ sessionActive: true });
	const client = new QueryClient();
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={client}>{children}</QueryClientProvider>
	);
	renderHook(useChatStream, { wrapper });
	const emit = (occurredAt: string) =>
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({
					id: "9",
					type: "message.created",
					occurred_at: occurredAt,
					data: { conversation_id: "c1", message_id: "m9", sender_id: "bot" },
				}),
			}),
		);
	act(() => emit(new Date(Date.now() - 10 * 60_000).toISOString()));
	expect(useChatAlertStore.getState().incoming).toBeNull();
	act(() => emit(new Date().toISOString()));
	expect(useChatAlertStore.getState().incoming).toEqual({
		conversationID: "c1",
		messageID: "m9",
		senderID: "bot",
	});
	useChatAlertStore.getState().clear();
});

it("message.created 附带消息快照时零延迟直插缓存、更新未读与提及数，不触发整页失效", () => {
	const listeners = new Map<string, (event: MessageEvent) => void>();
	vi.stubGlobal(
		"EventSource",
		class {
			readyState = 1;
			addEventListener(name: string, callback: (event: MessageEvent) => void) {
				listeners.set(name, callback);
			}
			close() {}
		},
	);
	useSessionStore.setState({ sessionActive: true });
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	client.setQueryData(authKeys.me(), { id: "u_me" });
	const existingConv: ChatConversation = {
		id: "c1",
		kind: "room",
		title: "永无止境",
		owner: message.sender,
		last_message: message,
		unread_count: 1,
		unread_mention_count: 0,
		created_at: message.created_at,
		updated_at: message.created_at,
	};
	client.setQueryData(chatKeys.messages("c1"), cacheWith("旧消息"));
	client.setQueryData(chatKeys.conversations(), {
		data: [existingConv],
		pagination: { limit: 20 },
	});
	client.setQueryData(chatKeys.unreadCount(), { unread_count: 1 });

	const invalidate = vi.spyOn(client, "invalidateQueries");
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={client}>{children}</QueryClientProvider>
	);
	renderHook(useChatStream, { wrapper });

	const incoming: ChatMessage = {
		...message,
		id: "m_new",
		content: "@(me:u_me) 实时直达",
		created_at: "2026-12-22T12:30:00Z",
	};
	act(() => {
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({
					id: "42",
					type: "message.created",
					occurred_at: new Date().toISOString(),
					data: {
						conversation_id: "c1",
						message_id: "m_new",
						sender_id: "bot",
						mentions: ["u_me"],
					},
					message: incoming,
				}),
			}),
		);
	});

	expect(invalidate).not.toHaveBeenCalled();
	expect(client.getQueryData<MessagesCache>(chatKeys.messages("c1"))?.pages[0].data[0].id).toBe(
		"m_new",
	);
	const list = client.getQueryData<PagedResponse<ChatConversation>>(chatKeys.conversations());
	expect(list?.data[0].last_message?.id).toBe("m_new");
	expect(list?.data[0].unread_count).toBe(2);
	expect(list?.data[0].unread_mention_count).toBe(1);
	expect(
		client.getQueryData<{ unread_count: number; unread_mention_count?: number }>(
			chatKeys.unreadCount(),
		),
	).toEqual({
		unread_count: 2,
		unread_mention_count: 1,
	});
	expect(useChatAlertStore.getState().hasUnreadMention).toBe(true);

	// 乱序重放更早的旧消息不应回滚 last_message 或重复累加未读/提及数
	const olderReplay: ChatMessage = {
		...message,
		id: "m_older",
		content: "@(me:u_me) 补发旧消息",
		created_at: "2026-12-22T12:15:00Z",
	};
	act(() => {
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({
					id: "43",
					type: "message.created",
					occurred_at: new Date().toISOString(),
					data: {
						conversation_id: "c1",
						message_id: "m_older",
						sender_id: "bot",
						mentions: ["u_me"],
					},
					message: olderReplay,
				}),
			}),
		);
	});
	const afterReplay = client.getQueryData<PagedResponse<ChatConversation>>(
		chatKeys.conversations(),
	);
	expect(afterReplay?.data[0].last_message?.id).toBe("m_new");
	expect(afterReplay?.data[0].unread_count).toBe(2);
	expect(afterReplay?.data[0].unread_mention_count).toBe(1);
	expect(
		client.getQueryData<{ unread_count: number; unread_mention_count?: number }>(
			chatKeys.unreadCount(),
		),
	).toEqual({
		unread_count: 2,
		unread_mention_count: 1,
	});
	// 乱序重放应按时间顺序插在 m_new 与 m1 之间，绝不冒充最新消息排到索引 0
	const orderedIds = client
		.getQueryData<MessagesCache>(chatKeys.messages("c1"))
		?.pages[0].data.map((m) => m.id);
	expect(orderedIds).toEqual(["m_new", "m_older", "m1"]);

	// 即使消息页已通过预取提前写入了 m_prefetched，只要会话摘要仍停在更旧消息，也必须照常累加未读与 @ 数
	const prefetched: ChatMessage = {
		...message,
		id: "m_prefetched",
		content: "@(me:u_me) 预取先到的消息",
		created_at: "2026-12-22T12:40:00Z",
	};
	client.setQueryData<MessagesCache>(chatKeys.messages("c1"), (current) =>
		current
			? {
					...current,
					pages: [
						{ ...current.pages[0], data: [prefetched, ...current.pages[0].data] },
						...current.pages.slice(1),
					],
				}
			: current,
	);
	act(() => {
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({
					id: "44",
					type: "message.created",
					occurred_at: new Date().toISOString(),
					data: {
						conversation_id: "c1",
						message_id: "m_prefetched",
						sender_id: "bot",
						mentions: ["u_me"],
					},
					message: prefetched,
				}),
			}),
		);
	});
	const afterPrefetched = client.getQueryData<PagedResponse<ChatConversation>>(
		chatKeys.conversations(),
	);
	expect(afterPrefetched?.data[0].last_message?.id).toBe("m_prefetched");
	expect(afterPrefetched?.data[0].unread_count).toBe(3);
	expect(afterPrefetched?.data[0].unread_mention_count).toBe(2);
	expect(
		client.getQueryData<{ unread_count: number; unread_mention_count?: number }>(
			chatKeys.unreadCount(),
		),
	).toEqual({
		unread_count: 3,
		unread_mention_count: 2,
	});

	// 同毫秒内 ID 更小的重放消息应判为旧消息（与仓储 created_at DESC, id DESC 一致），不回滚摘要也不重复加未读
	const sameMsLowerID: ChatMessage = {
		...prefetched,
		id: "m_000_earlier_same_ms",
		content: "同毫秒更早 ID",
	};
	act(() => {
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({
					id: "45",
					type: "message.created",
					occurred_at: new Date().toISOString(),
					data: {
						conversation_id: "c1",
						message_id: sameMsLowerID.id,
						sender_id: "bot",
					},
					message: sameMsLowerID,
				}),
			}),
		);
	});
	const afterSameMs = client.getQueryData<PagedResponse<ChatConversation>>(
		chatKeys.conversations(),
	);
	expect(afterSameMs?.data[0].last_message?.id).toBe("m_prefetched");
	expect(afterSameMs?.data[0].unread_count).toBe(3);

	// 尚无消息页缓存（首屏查询在途）时应标记该会话消息查询失效，防止漏显示新消息
	act(() => {
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({
					id: "46",
					type: "message.created",
					occurred_at: new Date().toISOString(),
					data: {
						conversation_id: "c_uncached",
						message_id: "m_u1",
						sender_id: "bot",
					},
					message: { ...message, id: "m_u1", conversation_id: "c_uncached" },
				}),
			}),
		);
	});
	expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.messages("c_uncached") });
	useChatAlertStore.getState().clear();
	useChatAlertStore.getState().setHasUnreadMention(false);
});

it("在途回查期间到达 message.created 时触发失效重拉，防止旧快照覆盖实时缓存", async () => {
	const listeners = new Map<string, (event: MessageEvent) => void>();
	vi.stubGlobal(
		"EventSource",
		class {
			readyState = 1;
			addEventListener(name: string, callback: (event: MessageEvent) => void) {
				listeners.set(name, callback);
			}
			close() {}
		},
	);
	useSessionStore.setState({ sessionActive: true });
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const key = chatKeys.messages("c1");
	client.setQueryData(key, cacheWith("旧消息"));

	let aborted = false;
	const pending = client.fetchQuery({
		queryKey: key,
		queryFn: ({ signal }) =>
			new Promise<MessagesCache>((_resolve, reject) => {
				signal.addEventListener("abort", () => {
					aborted = true;
					reject(new Error("aborted"));
				});
			}),
	});
	const invalidate = vi.spyOn(client, "invalidateQueries");
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={client}>{children}</QueryClientProvider>
	);
	renderHook(useChatStream, { wrapper });

	const incoming: ChatMessage = {
		...message,
		id: "m_live_during_fetch",
		content: "在途回查期间到达",
		created_at: "2026-12-22T12:50:00Z",
	};
	act(() => {
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({
					id: "50",
					type: "message.created",
					occurred_at: new Date().toISOString(),
					data: { conversation_id: "c1", message_id: incoming.id, sender_id: "bot" },
					message: incoming,
				}),
			}),
		);
	});

	expect(invalidate).toHaveBeenCalledWith({ queryKey: key });
	await waitFor(() => expect(aborted).toBe(true));
	await pending.catch(() => {});
});

it("message.updated 新增或移除 @ 提及时刷新会话摘要以同步未读提及计数", async () => {
	const { client, wrapper, emit } = setupStream();
	client.setQueryData(authKeys.me(), { id: "u_me" });
	client.setQueryData(chatKeys.messages("c1"), cacheWith("普通消息"));
	const invalidate = vi.spyOn(client, "invalidateQueries");
	renderHook(useChatStream, { wrapper });

	act(() =>
		emit("10", {
			conversation_id: "c1",
			message_id: "m1",
			content: "@(me:u_me) 改完加上提及",
			edited_at: "2026-12-22T12:31:00Z",
		}),
	);
	await waitFor(() =>
		expect(
			client.getQueryData<MessagesCache>(chatKeys.messages("c1"))?.pages[0].data[0].content,
		).toBe("@(me:u_me) 改完加上提及"),
	);
	expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.conversations() });
	expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.conversation("c1") });

	// 被编辑消息不在当前缓存页时也应刷新会话摘要，避免更早未读页增删 @ 提及后角标陈旧
	invalidate.mockClear();
	act(() =>
		emit("11", {
			conversation_id: "c1",
			message_id: "m_older_page",
			content: "@(me:u_me) 更早分页里的编辑",
			edited_at: "2026-12-22T12:32:00Z",
		}),
	);
	await waitFor(() =>
		expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.conversations() }),
	);
	expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.conversation("c1") });
});

it("其他站点的草稿逐次更新，由相同事务 ID 的正式消息取代", () => {
	const { client, wrapper, listeners } = setupStream();
	client.setQueryData(chatKeys.messages("c1"), cacheWith("旧消息"));
	const send = (type: string, data: Record<string, unknown>, extra = {}) =>
		act(() =>
			listeners.get("chat")?.(
				new MessageEvent("chat", {
					data: JSON.stringify({
						type,
						occurred_at: new Date().toISOString(),
						data: { conversation_id: "c1", ...data },
						...extra,
					}),
				}),
			),
		);
	renderHook(useChatStream, { wrapper });
	useChatTypingStore.getState().setTyping("c1", "bot");
	const draft = { user_id: "bot", txn_id: "t1", cancelled: false, ttl_ms: 60_000 };
	send("message.draft", { ...draft, rev: 1, content: "你" });
	send("message.draft", { ...draft, rev: 2, content: "你好" });
	const [reply] = Object.values(useChatLiveReplies.getState().replies.c1);
	expect(reply.content).toBe("你好");
	expect(useChatTypingStore.getState().typing.c1).toEqual({});

	send(
		"message.created",
		{ message_id: "final", sender_id: "bot", txn_id: "t1" },
		{ id: "9", message: { ...message, id: "final", content: "你好。" } },
	);
	expect(useChatLiveReplies.getState().replies.c1[reply.id].messageID).toBe("final");
});

it("成员的消息被整批清掉后重新读取这个会话", async () => {
	const { client, wrapper, listeners } = setupStream();
	const fetched = vi.fn(async () => cacheWith("新历史"));
	client.setQueryData(chatKeys.messages("c1"), cacheWith("被清掉的话"));
	client.setQueryData(chatKeys.pins("c1"), []);
	client.setQueryData(chatKeys.conversations(), []);
	const observer = new QueryObserver(client, {
		queryKey: chatKeys.messages("c1"),
		queryFn: fetched,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const stop = observer.subscribe(() => {});
	renderHook(useChatStream, { wrapper });
	act(() =>
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({
					id: "12",
					type: "messages.cleared",
					data: { conversation_id: "c1", user_id: "bot" },
				}),
			}),
		),
	);
	await waitFor(() =>
		expect(client.getQueryData(chatKeys.messages("c1"))).toEqual(cacheWith("新历史")),
	);
	expect(client.getQueryState(chatKeys.pins("c1"))?.isInvalidated).toBe(true);
	expect(client.getQueryState(chatKeys.conversations())?.isInvalidated).toBe(true);
	stop();
});
