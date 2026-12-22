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
	it("切到后台标签页期间收到他人新消息与 @ 提及：不自动滚到底部，保留未读分隔线与提及队列", () => {
		const m1 = makeMessage("m1", me, "旧消息", 1);
		const m2 = makeMessage("m2", bob, "也大幅度优化了", 2);
		const { result, rerender } = renderHook(
			({ messages }) =>
				useConversationScroll({
					conversationID: "c_1",
					currentUserID: me.id,
					messages,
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

	it("首屏全部消息均未读（未读数超过首屏条数）时锚定第一条未读而不跳到底部", () => {
		const msgs = [
			makeMessage("m1", bob, "第 1 条未读", 1),
			makeMessage("m2", bob, "第 2 条未读", 2),
			makeMessage("m3", bob, "第 3 条未读", 3),
			makeMessage("m4", bob, "第 4 条未读", 4),
		];
		const { result } = renderHook(
			() =>
				useConversationScroll({
					conversationID: "c_all_unread",
					currentUserID: me.id,
					messages: msgs,
					unreadCount: 10,
					unreadMentionCount: 1,
					active: true,
					showDetails: false,
					hasNextPage: true,
					isFetchingNextPage: false,
					fetchNextPage: async () => {},
				}),
			{ wrapper },
		);

		expect(result.current.unreadDividerAfterID).toBe("__start__");
		expect(result.current.unseenNewCount).toBe(10);
		expect(result.current.unseenMentionCount).toBe(1);
	});
});
