import { describe, expect, it } from "vitest";
import { isLaterPosition, readerMarkers, readersOf } from "../read-positions";
import type { ChatMessage, ChatReadPosition } from "../types";

const user = (id: string) => ({ id, username: id, display_name: id, avatar_url: "" });
const message = (id: string, sender: string, at: string, deleted = false): ChatMessage => ({
	id,
	conversation_id: "c",
	sender: user(sender),
	type: "text",
	content: id,
	reactions: [],
	is_deleted: deleted,
	created_at: at,
});
const position = (id: string, messageID: string, at: string): ChatReadPosition => ({
	user: user(id),
	last_message_id: messageID,
	last_message_at: at,
	read_at: at,
});

describe("阅读位置", () => {
	it("同一毫秒内按微秒比较，时间完全相同再比消息 ID", () => {
		const early = position("bob", "z", "2026-01-01T00:00:00.123400Z");
		const late = position("bob", "a", "2026-01-01T00:00:00.1235Z");
		expect(isLaterPosition(late, early)).toBe(true);
		expect(isLaterPosition(early, late)).toBe(false);
		expect(isLaterPosition({ ...early, last_message_id: "zz" }, early)).toBe(true);
		expect(isLaterPosition(early, early)).toBe(false);
	});

	it("从未读过的成员不算读者，有新位置就采用", () => {
		const never: ChatReadPosition = { user: user("bob") };
		const next = position("bob", "m1", "2026-01-01T00:00:00Z");
		expect(readersOf(message("m1", "me", "2026-01-01T00:00:00Z"), [never])).toEqual([]);
		expect(isLaterPosition(next, never)).toBe(true);
	});

	it("读者停在读到的最后一条自己的消息旁，跳过别人的和已删除的", () => {
		const messages = [
			message("m1", "me", "2026-01-01T00:01:00Z"),
			message("m2", "me", "2026-01-01T00:02:00Z", true),
			message("m3", "bob", "2026-01-01T00:03:00Z"),
			message("m4", "me", "2026-01-01T00:04:00Z"),
		];
		const markers = readerMarkers(
			messages,
			[
				position("bob", "m3", "2026-01-01T00:03:00Z"),
				position("amy", "m4", "2026-01-01T00:04:00Z"),
				position("me", "m4", "2026-01-01T00:04:00Z"),
			],
			"me",
		);
		expect([...markers].map(([id, here]) => [id, here.map((item) => item.user.id)])).toEqual([
			["m1", ["bob"]],
			["m4", ["amy"]],
		]);
	});
});
