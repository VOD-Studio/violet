import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mergeLiveReplies } from "../../lib/live-messages";
import { isMessageJustArrived, useChatLiveReplies } from "../chat-live-replies";
import type { ChatDraftEventData, ChatMember, ChatMessage } from "../types";

const at = "2026-12-25T00:00:00Z";
const bot = { id: "bot", username: "remote", display_name: "Mofu", avatar_url: "", is_bot: true };
const members = [{ user: bot }] as ChatMember[];
const final: ChatMessage = {
	id: "m1",
	conversation_id: "c1",
	sender: bot,
	type: "text",
	content: "你好，世界。",
	reactions: [],
	is_deleted: false,
	created_at: at,
};

const receive = (data: Partial<ChatDraftEventData>) =>
	useChatLiveReplies.getState().receive(
		{
			conversation_id: "c1",
			user_id: "bot",
			txn_id: "t1",
			rev: 1,
			cancelled: false,
			...data,
		},
		at,
	);
const merge = (messages: ChatMessage[] = []) =>
	mergeLiveReplies("c1", messages, useChatLiveReplies.getState().replies.c1, members);
const contents = () => merge().live.map((message) => message.content);

beforeEach(() => {
	vi.useFakeTimers();
	useChatLiveReplies.setState({ replies: {} });
});
afterEach(() => vi.useRealTimers());

it("按修订号更新同一条草稿，晚到的旧快照不会倒退", () => {
	receive({ rev: 2, content: "你好" });
	receive({ rev: 1, content: "你" });
	expect(contents()).toEqual(["你好"]);
	receive({ rev: 3, content: "你好，" });
	receive({ txn_id: "t2", content: "另一条" });
	expect(contents()).toEqual(["你好，", "另一条"]);
});

it("撤回后不再显示，之前的快照也不能让它回来", () => {
	receive({ rev: 2, content: "你好" });
	receive({ rev: 3, cancelled: true });
	receive({ rev: 2, content: "你好" });
	expect(contents()).toEqual([]);
});

it("没有后续更新时到期清理", () => {
	receive({ content: "你好", ttl_ms: 1000 });
	vi.advanceTimersByTime(900);
	receive({ rev: 2, content: "你好，", ttl_ms: 1000 });
	vi.advanceTimersByTime(900);
	expect(contents()).toEqual(["你好，"]);
	vi.advanceTimersByTime(200);
	expect(contents()).toEqual([]);
});

it("正式消息出现在列表里才取代草稿，并沿用它的 key", () => {
	receive({ content: "你好" });
	const [draft] = merge().live;
	useChatLiveReplies.getState().settle("c1", "bot", "t1", "m1");
	expect(contents()).toEqual(["你好"]);

	const merged = merge([final]);
	expect(merged.live).toEqual([]);
	expect(merged.settled[0]).toEqual({ ...final, client_message_id: draft.id });

	receive({ rev: 9, content: "晚到的草稿" });
	expect(merge([final]).live).toEqual([]);
	vi.advanceTimersByTime(60_000);
	expect(contents()).toEqual([]);
	expect(merge([final]).settled[0].client_message_id).toBe(draft.id);
});

it("发送者不在成员里时不显示", () => {
	receive({ user_id: "stranger", content: "你好" });
	expect(contents()).toEqual([]);
});

it("正式消息先到达后，迟到的草稿不会再造出幽灵气泡，且墓碑到期后会清理", () => {
	useChatLiveReplies.getState().settle("c1", "bot", "t-late", "m1");
	receive({ txn_id: "t-late", rev: 5, content: "迟到的草稿" });
	const merged = merge([final]);
	expect(merged.live).toEqual([]);
	expect(merged.settled[0].client_message_id).toBeUndefined();
	vi.advanceTimersByTime(60_000);
	expect(useChatLiveReplies.getState().replies.c1).toBeUndefined();
});

it("刷新页面半途接上草稿（rev > 1）时不再从头重打", () => {
	receive({ txn_id: "t-mid", rev: 6, content: "已经写了一半" });
	const [draft] = merge().live;
	expect(isMessageJustArrived(draft.id)).toBe(false);
});
