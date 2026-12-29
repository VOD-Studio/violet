import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../model/types";
import { useConversationScroll } from "../useConversationScroll";

vi.mock("../../api/queries", () => ({
	useMarkChatRead: () => ({ mutate: vi.fn(), isPending: false }),
}));

const me = { id: "u_me", username: "me", display_name: "Me", avatar_url: "" };
const bob = { id: "u_bob", username: "bob", display_name: "Bob", avatar_url: "" };

function makeMessage(id: string, sender = bob, content = "hi", minute = 0): ChatMessage {
	return {
		id,
		conversation_id: "c_1",
		sender,
		type: "text",
		content,
		reactions: [],
		is_deleted: false,
		created_at: new Date(Date.UTC(2026, 11, 22, 12, minute)).toISOString(),
	};
}

function wrapper({ children }: { children: ReactNode }) {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
	cleanup();
	Object.defineProperty(document, "visibilityState", {
		configurable: true,
		value: "visible",
	});
});

describe("useConversationScroll 后台标签页锚定与提及跳转", () => {
	it("首次加载、换会话和向前翻页不重播，空会话的第一条新消息也能入场", () => {
		const initialProps = {
			conversationID: "c_1",
			messages: [] as ChatMessage[],
			historyLoaded: false,
		};
		const { result, rerender } = renderHook(
			(props: typeof initialProps) =>
				useConversationScroll({
					...props,
					currentUserID: me.id,
					unreadCount: 0,
					active: true,
					showDetails: false,
					hasNextPage: false,
					isFetchingNextPage: false,
					fetchNextPage: vi.fn(),
				}),
			{ initialProps, wrapper },
		);
		const first = makeMessage("a", bob, "首屏", 1);
		const loaded = { ...initialProps, historyLoaded: true };
		rerender({ ...loaded, messages: [first] });
		expect(result.current.animateInIds.size).toBe(0);
		const fresh = makeMessage("b", bob, "刚收到", 2);
		rerender({ ...loaded, messages: [makeMessage("older"), first, fresh] });
		expect([...result.current.animateInIds]).toEqual(["b"]);
		const cached = { ...makeMessage("c", bob, "另一会话", 5), conversation_id: "c_2" };
		rerender({ ...loaded, conversationID: "c_2", messages: [cached] });
		expect(result.current.animateInIds.size).toBe(0);
		rerender(loaded);
		rerender({ ...loaded, messages: [first] });
		expect([...result.current.animateInIds]).toEqual(["a"]);
	});

	it("切到后台标签页期间收到他人新消息与 @ 提及：不自动滚到底部，保留未读分隔线与提及队列", () => {
		const m1 = makeMessage("m1", me, "旧消息", 1);
		const m2 = makeMessage("m2", bob, "也大幅度优化了", 2);
		const { result, rerender } = renderHook(
			({ messages }) =>
				useConversationScroll({
					conversationID: "c_1",
					currentUserID: me.id,
					messages,
					historyLoaded: true,
					unreadCount: 0,
					active: true,
					showDetails: false,
					hasNextPage: false,
					isFetchingNextPage: false,
					fetchNextPage: async () => {},
				}),
			{ initialProps: { messages: [m1, m2] }, wrapper },
		);

		const scrollTo = vi.fn();
		const container = document.createElement("div");
		Object.defineProperty(container, "scrollHeight", { value: 1000, configurable: true });
		Object.defineProperty(container, "clientHeight", { value: 400, configurable: true });
		container.scrollTo = scrollTo;
		result.current.scrollContainerRef.current = container;

		// 切走浏览器标签页
		Object.defineProperty(document, "visibilityState", {
			configurable: true,
			value: "hidden",
		});
		act(() => {
			document.dispatchEvent(new Event("visibilitychange"));
		});

		scrollTo.mockClear();
		const m3 = makeMessage("m3", bob, "你在吗", 3);
		const m4 = makeMessage("m4", bob, "@(me:u_me) 看看这个", 4);
		rerender({ messages: [m1, m2, m3, m4] });

		expect(scrollTo).not.toHaveBeenCalled();
		expect(result.current.unreadDividerAfterID).toBe("m2");
		expect(result.current.unseenNewCount).toBe(2);
		expect(result.current.unseenMentionIDs).toEqual(["m4"]);

		// 切回标签页后仍然锚定在离开时的位置，直到主动点跳转或滚到底部
		Object.defineProperty(document, "visibilityState", {
			configurable: true,
			value: "visible",
		});
		act(() => {
			document.dispatchEvent(new Event("visibilitychange"));
		});
		expect(scrollTo).not.toHaveBeenCalled();

		// 点击 @ 提及跳转按钮
		const m4Node = document.createElement("article");
		result.current.messageRefs.current.m4 = m4Node;
		act(() => {
			result.current.jumpToNextMention();
		});
		expect(result.current.unseenMentionIDs).toEqual([]);
		expect(result.current.unseenMentionCount).toBe(0);
		expect(result.current.highlightedID).toBe("m4");
	});

	it("首屏未读数超过已加载条数时自动向前回拉更早分页，找到真实边界前不提前标已读", () => {
		const page1 = [
			makeMessage("m4", bob, "第 4 条未读", 4),
			makeMessage("m5", bob, "第 5 条未读", 5),
			makeMessage("m6", bob, "第 6 条未读", 6),
			makeMessage("m7", bob, "第 7 条未读", 7),
		];
		const fetchNextPage = vi.fn().mockResolvedValue(undefined);
		const { result, rerender } = renderHook(
			({ messages, hasNextPage }) =>
				useConversationScroll({
					conversationID: "c_all_unread",
					currentUserID: me.id,
					messages,
					historyLoaded: true,
					unreadCount: 5,
					unreadMentionCount: 1,
					active: true,
					showDetails: false,
					hasNextPage,
					isFetchingNextPage: false,
					fetchNextPage,
				}),
			{ initialProps: { messages: page1, hasNextPage: true }, wrapper },
		);

		expect(fetchNextPage).toHaveBeenCalledTimes(1);
		expect(result.current.unreadDividerAfterID).toBe("__start__");
		expect(result.current.unseenNewCount).toBe(5);
		expect(result.current.unseenMentionCount).toBe(1);

		// 更早分页返回后定位到真正的首条未读（m3）并在 m2 后放置分隔线
		const page2And1 = [
			makeMessage("m1", bob, "已读 1", 1),
			makeMessage("m2", bob, "已读 2", 2),
			makeMessage("m3", bob, "第 3 条（首条未读）", 3),
			...page1,
		];
		const m3Node = document.createElement("article");
		result.current.messageRefs.current.m3 = m3Node;
		rerender({ messages: page2And1, hasNextPage: false });

		expect(result.current.unreadDividerAfterID).toBe("m2");
		expect(result.current.highlightedID).toBe("m3");
	});

	it("首屏历史消息不触发入场动画，后续新到达的消息才播入场动画", () => {
		const m1 = makeMessage("m1", bob, "历史 1", 1);
		const m2 = makeMessage("m2", bob, "历史 2", 2);
		const { result, rerender } = renderHook(
			({ messages }) =>
				useConversationScroll({
					conversationID: "c_anim",
					currentUserID: me.id,
					messages,
					historyLoaded: true,
					unreadCount: 0,
					active: true,
					showDetails: false,
					hasNextPage: false,
					isFetchingNextPage: false,
					fetchNextPage: async () => {},
				}),
			{ initialProps: { messages: [m1, m2] }, wrapper },
		);

		expect(result.current.animateInIds.size).toBe(0);

		const m3 = makeMessage("m3", bob, "新消息", 3);
		rerender({ messages: [m1, m2, m3] });
		expect(result.current.animateInIds.has("m3")).toBe(true);
		expect(result.current.animateInIds.has("m1")).toBe(false);

		const optimistic = makeMessage("local:pending", me, "正在发送", 3);
		rerender({ messages: [m1, m2, m3, optimistic] });
		expect([...result.current.animateInIds]).toEqual(["local:pending"]);
	});

	it("底部新消息按钮始终向下滚到底部，不反向往上跳到旧未读", () => {
		const initial = [
			makeMessage("m1", bob, "1", 1),
			makeMessage("m2", bob, "2", 2),
			makeMessage("m3", bob, "3", 3),
			makeMessage("m4", bob, "4", 4),
			makeMessage("m5", bob, "5", 5),
		];
		const { result } = renderHook(
			() =>
				useConversationScroll({
					conversationID: "c_jump",
					currentUserID: me.id,
					messages: initial,
					historyLoaded: true,
					unreadCount: 5,
					active: true,
					showDetails: false,
					hasNextPage: false,
					isFetchingNextPage: false,
					fetchNextPage: async () => {},
				}),
			{ wrapper },
		);

		const scrollTo = vi.fn();
		const container = document.createElement("div");
		Object.defineProperty(container, "scrollHeight", { value: 2000, configurable: true });
		Object.defineProperty(container, "clientHeight", { value: 500, configurable: true });
		container.scrollTo = scrollTo;
		result.current.scrollContainerRef.current = container;

		scrollTo.mockClear();
		act(() => {
			result.current.jumpToUnreadOrBottom();
		});
		expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 1500 }));
		expect(result.current.unseenNewCount).toBe(0);
	});

	it("滚到底部后未读分隔线原地保留不卸载抖动，浮动未读与提及计数清空，新一轮后台未读再迁移分隔线", () => {
		const m1 = makeMessage("m1", me, "旧消息", 1);
		const m2 = makeMessage("m2", bob, "已读末条", 2);
		const m3 = makeMessage("m3", bob, "@(me:u_me) 未读消息", 3);
		const { result, rerender } = renderHook(
			({ conversationID, messages, unreadCount }) =>
				useConversationScroll({
					conversationID,
					currentUserID: me.id,
					messages,
					historyLoaded: true,
					unreadCount,
					active: true,
					showDetails: false,
					hasNextPage: false,
					isFetchingNextPage: false,
					fetchNextPage: async () => {},
				}),
			{
				initialProps: {
					conversationID: "c_divider",
					messages: [m1, m2, m3],
					unreadCount: 1,
				},
				wrapper,
			},
		);

		expect(result.current.unreadDividerAfterID).toBe("m2");
		expect(result.current.unseenMentionIDs).toEqual(["m3"]);

		const container = document.createElement("div");
		let top = 100;
		Object.defineProperty(container, "scrollHeight", { value: 1000, configurable: true });
		Object.defineProperty(container, "clientHeight", { value: 400, configurable: true });
		Object.defineProperty(container, "scrollTop", {
			get: () => top,
			set: (v: number) => {
				top = v;
			},
			configurable: true,
		});
		container.scrollTo = vi.fn();
		result.current.scrollContainerRef.current = container;

		// 先停在距底较远位置，再滑到底部
		act(() => {
			result.current.handleScroll();
		});
		top = 600;
		act(() => {
			result.current.handleScroll();
		});

		// 分隔线仍保留在 m2 后（不硬卸载导致消息跳动），但浮动提示与 @ 计数均已清零
		expect(result.current.unreadDividerAfterID).toBe("m2");
		expect(result.current.unseenNewCount).toBe(0);
		expect(result.current.unseenMentionIDs).toEqual([]);

		// 再次切后台收到新一轮他人消息，分隔线迁移到新一轮边界（m3 后）
		Object.defineProperty(document, "visibilityState", {
			configurable: true,
			value: "hidden",
		});
		act(() => {
			document.dispatchEvent(new Event("visibilitychange"));
		});
		const m4 = makeMessage("m4", bob, "新一轮未读", 4);
		rerender({ conversationID: "c_divider", messages: [m1, m2, m3, m4], unreadCount: 1 });
		expect(result.current.unreadDividerAfterID).toBe("m3");

		// 切走再回到已读会话时分隔线自然消失
		rerender({ conversationID: "c_other", messages: [m1], unreadCount: 0 });
		expect(result.current.unreadDividerAfterID).toBeNull();
	});
});
