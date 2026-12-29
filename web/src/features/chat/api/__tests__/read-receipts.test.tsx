import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useChatUnreadTitle } from "../../hooks/use-chat-unread-title";
import { useChatStream } from "../../hooks/useChatStream";
import type { ChatMessage } from "../../model/types";
import {
	addChatMessageReaction,
	fetchChatMessageReactions,
	fetchChatMessages,
	fetchChatUnreadCount,
	markChatRead,
	sendChatMessage,
} from "../client";
import { chatKeys } from "../keys";
import {
	refreshLatestChatReadStates,
	syncChatMessageReactions,
	useAddChatMessageReaction,
	useChatUnreadCount,
	useMarkChatRead,
	useSendChatMessage,
} from "../queries";

vi.mock("../client", () => ({
	addChatMessageReaction: vi.fn(),
	sendChatMessage: vi.fn(),
	fetchChatMessages: vi.fn(),
	fetchChatMessageReactions: vi.fn(),
	fetchChatUnreadCount: vi.fn(),
	markChatRead: vi.fn(),
	chatEventStreamURL: "/chat/events",
}));
vi.mock("@shared/api/session", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@shared/api/session")>();
	actual.useSessionStore.setState({ sessionActive: true });
	return actual;
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	document.title = "";
});

it("新消息经 SSE 刷新标签页未读提示，阅读成功后恢复原标题", async () => {
	const { qc, wrapper } = setup();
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
	vi.mocked(fetchChatUnreadCount).mockResolvedValue({ unread_count: 0 });
	vi.mocked(markChatRead).mockResolvedValue({ conversation_id: "c1", unread_count: 0 });
	document.title = "Violet";
	const { result, rerender, unmount } = renderHook(
		({ loggedIn }) => {
			const { data } = useChatUnreadCount(loggedIn);
			useChatUnreadTitle(loggedIn ? (data?.unread_count ?? 0) : 0);
			useChatStream();
			return useMarkChatRead();
		},
		{ wrapper, initialProps: { loggedIn: true } },
	);
	await waitFor(() => expect(qc.getQueryState(chatKeys.unreadCount())?.status).toBe("success"));
	expect(document.title).toBe("Violet");
	vi.mocked(fetchChatUnreadCount).mockResolvedValue({ unread_count: 3 });
	act(() => {
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({ type: "message.created", data: { conversation_id: "c1" } }),
			}),
		);
	});
	await waitFor(() => expect(document.title).toBe("(3 条未读) Violet"));
	rerender({ loggedIn: false });
	expect(document.title).toBe("Violet");
	rerender({ loggedIn: true });
	await waitFor(() => expect(document.title).toBe("(3 条未读) Violet"));
	vi.mocked(fetchChatUnreadCount).mockResolvedValue({ unread_count: 0 });
	await act(() => result.current.mutateAsync({ id: "c1", messageId: "m1" }));
	await waitFor(() => expect(document.title).toBe("Violet"));
	unmount();
	qc.clear();
});

function setup() {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={qc}>{children}</QueryClientProvider>
	);
	return { qc, wrapper };
}

it("发送响应晚于已读刷新时保留最新回执且不插入重复消息", async () => {
	const { qc, wrapper } = setup();
	const message = {
		id: "m1",
		conversation_id: "c1",
		read_state: { read_count: 1, member_count: 1 },
	} as ChatMessage;
	const page = { data: [message], pagination: { has_more: false } };
	qc.setQueryData(chatKeys.messages("c1"), { pages: [page], pageParams: [""] });
	vi.mocked(sendChatMessage).mockResolvedValue({
		...message,
		read_state: { read_count: 0, member_count: 1 },
	});
	const { result } = renderHook(useSendChatMessage, { wrapper });
	await act(async () => {
		await result.current.mutateAsync({
			id: "c1",
			input: { type: "text", content: "hello" },
			idempotencyKey: "k",
			draft: {
				sender: { id: "self", username: "self", display_name: "Self", avatar_url: "" },
			},
		});
	});
	const data = qc.getQueryData<{ pages: (typeof page)[] }>(chatKeys.messages("c1"));
	expect(data?.pages.flatMap((p) => p.data)).toEqual([message]);
});

it("已读与反应事件定点同步而不全量失效消息分页，重连重新核对消息", async () => {
	const { qc, wrapper } = setup();
	const listeners = new Map<string, (event: MessageEvent) => void>();
	let stream: { onopen?: () => void };
	vi.stubGlobal(
		"EventSource",
		class {
			onopen?: () => void;
			constructor() {
				stream = this;
			}
			addEventListener(name: string, callback: (event: MessageEvent) => void) {
				listeners.set(name, callback);
			}
			close() {}
		},
	);
	qc.setQueryData(chatKeys.messages("c1"), {
		pages: [
			{
				data: [
					{
						id: "m1",
						conversation_id: "c1",
						type: "text",
						content: "hi",
						created_at: "2026-08-21T00:00:00Z",
						read_state: { read_count: 0, member_count: 1 },
						reactions: [],
					},
				],
				pagination: { has_more: false, limit: 50 },
			},
		],
		pageParams: [""],
	});
	qc.setQueryData(chatKeys.messageReaders("c1", "m1"), []);
	vi.mocked(fetchChatMessages).mockResolvedValue({
		data: [
			{
				id: "m1",
				conversation_id: "c1",
				sender: { id: "u1", username: "u1", display_name: "U1", avatar_url: "" },
				type: "text",
				content: "hi",
				reactions: [],
				is_deleted: false,
				created_at: "2026-08-21T00:00:00Z",
				read_state: { read_count: 1, member_count: 1 },
			},
		],
		pagination: { has_more: false, limit: 50 },
	});
	vi.mocked(fetchChatMessageReactions).mockResolvedValue([
		{
			emoji_id: 24,
			emoji_name: "赞",
			emoji_url: "/e/24.svg",
			count: 1,
			self: false,
			recent_users: [{ id: "u2", name: "Bob" }],
		},
	]);
	renderHook(useChatStream, { wrapper });
	act(() =>
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({ type: "read.advanced", data: { conversation_id: "c1" } }),
			}),
		),
	);
	expect(qc.getQueryState(chatKeys.messages("c1"))?.isInvalidated).toBe(false);
	expect(qc.getQueryState(chatKeys.messageReaders("c1", "m1"))?.isInvalidated).toBe(true);
	await waitFor(() =>
		expect(
			qc.getQueryData<{ pages: Array<{ data: ChatMessage[] }> }>(chatKeys.messages("c1"))
				?.pages[0]?.data[0]?.read_state?.read_count,
		).toBe(1),
	);

	act(() =>
		listeners.get("chat")?.(
			new MessageEvent("chat", {
				data: JSON.stringify({
					type: "message.reaction.updated",
					data: { conversation_id: "c1", message_id: "m1" },
				}),
			}),
		),
	);
	expect(qc.getQueryState(chatKeys.messages("c1"))?.isInvalidated).toBe(false);
	await waitFor(() =>
		expect(
			qc.getQueryData<{ pages: Array<{ data: ChatMessage[] }> }>(chatKeys.messages("c1"))
				?.pages[0]?.data[0]?.reactions,
		).toHaveLength(1),
	);

	qc.setQueryData(chatKeys.messages("c1"), {});
	act(() => stream.onopen?.());
	expect(qc.getQueryState(chatKeys.messages("c1"))?.isInvalidated).toBe(true);
});

it("标记已读成功时取消在途旧查询并同步清空会话列表与全局未读数", async () => {
	const { qc, wrapper } = setup();
	qc.setQueryData(chatKeys.conversation("c1"), {
		id: "c1",
		unread_count: 1,
	});
	qc.setQueryData(chatKeys.conversations(), {
		data: [{ id: "c1", unread_count: 1 }],
		pagination: { has_more: false },
	});
	qc.setQueryData(chatKeys.unreadCount(), { unread_count: 2 });
	const cancelSpy = vi.spyOn(qc, "cancelQueries");
	vi.mocked(markChatRead).mockResolvedValue({ conversation_id: "c1", unread_count: 0 });

	const { result } = renderHook(useMarkChatRead, { wrapper });
	await act(async () => {
		await result.current.mutateAsync({ id: "c1", messageId: "m1" });
	});

	expect(cancelSpy).toHaveBeenCalledWith({ queryKey: chatKeys.conversations() });
	expect(cancelSpy).toHaveBeenCalledWith({ queryKey: chatKeys.conversation("c1") });
	expect(cancelSpy).toHaveBeenCalledWith({ queryKey: chatKeys.unreadCount() });
	expect(
		qc.getQueryData<{ data: { id: string; unread_count: number }[] }>(chatKeys.conversations())
			?.data[0]?.unread_count,
	).toBe(0);
	expect(
		qc.getQueryData<{ id: string; unread_count: number }>(chatKeys.conversation("c1"))
			?.unread_count,
	).toBe(0);
	expect(qc.getQueryData<{ unread_count: number }>(chatKeys.unreadCount())?.unread_count).toBe(1);
});

it("read.advanced 同时刷新缓存中仍有未读回执的较早页，并跳过已全员已读的历史页", async () => {
	const { qc } = setup();
	vi.mocked(fetchChatMessages).mockReset();
	qc.setQueryData(chatKeys.messages("c1"), {
		pages: [
			{
				data: [
					{
						id: "m-new",
						conversation_id: "c1",
						sender: { id: "u1", username: "u1", display_name: "U1", avatar_url: "" },
						type: "text",
						content: "new",
						reactions: [],
						is_deleted: false,
						created_at: "2026-08-21T00:02:00Z",
						read_state: { read_count: 0, member_count: 2 },
					},
				],
				pagination: { has_more: true, next_cursor: "cur-1", limit: 50 },
			},
			{
				data: [
					{
						id: "m-older-pending",
						conversation_id: "c1",
						sender: { id: "u1", username: "u1", display_name: "U1", avatar_url: "" },
						type: "text",
						content: "older pending",
						reactions: [],
						is_deleted: false,
						created_at: "2026-08-21T00:01:00Z",
						read_state: { read_count: 1, member_count: 2 },
					},
				],
				pagination: { has_more: true, next_cursor: "cur-2", limit: 50 },
			},
			{
				data: [
					{
						id: "m-oldest-done",
						conversation_id: "c1",
						sender: { id: "u1", username: "u1", display_name: "U1", avatar_url: "" },
						type: "text",
						content: "oldest done",
						reactions: [],
						is_deleted: false,
						created_at: "2026-08-21T00:00:00Z",
						read_state: { read_count: 2, member_count: 2 },
					},
				],
				pagination: { has_more: false, limit: 50 },
			},
		],
		pageParams: ["", "cur-1", "cur-2"],
	});

	vi.mocked(fetchChatMessages).mockImplementation(async (_id, cursor) => {
		if (!cursor) {
			return {
				data: [
					{
						id: "m-new",
						conversation_id: "c1",
						sender: { id: "u1", username: "u1", display_name: "U1", avatar_url: "" },
						type: "text",
						content: "new",
						reactions: [],
						is_deleted: false,
						created_at: "2026-08-21T00:02:00Z",
						read_state: { read_count: 2, member_count: 2 },
					},
				],
				pagination: { has_more: true, next_cursor: "cur-1", limit: 50 },
			};
		}
		return {
			data: [
				{
					id: "m-older-pending",
					conversation_id: "c1",
					sender: { id: "u1", username: "u1", display_name: "U1", avatar_url: "" },
					type: "text",
					content: "older pending",
					reactions: [],
					is_deleted: false,
					created_at: "2026-08-21T00:01:00Z",
					read_state: { read_count: 2, member_count: 2 },
				},
			],
			pagination: { has_more: true, next_cursor: "cur-2", limit: 50 },
		};
	});

	await refreshLatestChatReadStates(qc, "c1");

	expect(fetchChatMessages).toHaveBeenCalledTimes(2);
	expect(fetchChatMessages).toHaveBeenCalledWith("c1", undefined, 50);
	expect(fetchChatMessages).toHaveBeenCalledWith("c1", "cur-1", 50);
	expect(fetchChatMessages).not.toHaveBeenCalledWith("c1", "cur-2", 50);
	const cached = qc.getQueryData<{ pages: Array<{ data: ChatMessage[] }> }>(
		chatKeys.messages("c1"),
	);
	expect(cached?.pages[0]?.data[0]?.read_state?.read_count).toBe(2);
	expect(cached?.pages[1]?.data[0]?.read_state?.read_count).toBe(2);
});

it("回应写入前取消在途消息查询，且回声窗口内的 SSE 回应事件安排尾随同步", async () => {
	vi.useFakeTimers();
	try {
		const { qc, wrapper } = setup();
		vi.mocked(addChatMessageReaction).mockResolvedValue(null);
		vi.mocked(fetchChatMessageReactions).mockReset();
		qc.setQueryData(chatKeys.messages("c1"), {
			pages: [
				{
					data: [
						{
							id: "m1",
							conversation_id: "c1",
							sender: {
								id: "u1",
								username: "u1",
								display_name: "U1",
								avatar_url: "",
							},
							type: "text",
							content: "hi",
							reactions: [],
							is_deleted: false,
							created_at: "2026-08-21T00:00:00Z",
						},
					],
					pagination: { has_more: false, limit: 50 },
				},
			],
			pageParams: [""],
		});
		const cancelSpy = vi.spyOn(qc, "cancelQueries");

		vi.mocked(fetchChatMessageReactions)
			.mockResolvedValueOnce([
				{
					emoji_id: 24,
					emoji_name: "赞",
					emoji_url: "/e/24.svg",
					count: 1,
					self: true,
					recent_users: [{ id: "u1", name: "Me" }],
				},
			])
			.mockResolvedValueOnce([
				{
					emoji_id: 24,
					emoji_name: "赞",
					emoji_url: "/e/24.svg",
					count: 2,
					self: true,
					recent_users: [
						{ id: "u1", name: "Me" },
						{ id: "u2", name: "Bob" },
					],
				},
			]);

		const { result } = renderHook(() => useAddChatMessageReaction("c1", "m1"), { wrapper });
		await act(async () => {
			await result.current.mutateAsync(24);
		});
		expect(cancelSpy).toHaveBeenCalledWith({ queryKey: chatKeys.messages("c1") });
		expect(fetchChatMessageReactions).toHaveBeenCalledTimes(1);

		// 本地刚落定后 100ms 收到他人的 SSE 回应事件：当下不重拉，但窗口结束后会补一次尾随同步
		await syncChatMessageReactions(qc, "c1", "m1", { fromStream: true });
		expect(fetchChatMessageReactions).toHaveBeenCalledTimes(1);

		await act(async () => {
			await vi.advanceTimersByTimeAsync(900);
		});
		expect(fetchChatMessageReactions).toHaveBeenCalledTimes(2);
		expect(
			qc.getQueryData<{ pages: Array<{ data: ChatMessage[] }> }>(chatKeys.messages("c1"))
				?.pages[0]?.data[0]?.reactions[0]?.count,
		).toBe(2);
	} finally {
		vi.useRealTimers();
	}
});
