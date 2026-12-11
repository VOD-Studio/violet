import { describe, expect, it } from "vitest";
import { defaultEmojiLegacyToken, emojiDisplayName, toEmojiToken } from "./token";

describe("toEmojiToken", () => {
	it("颜文字插入原文而不是占位符", () => {
		expect(
			toEmojiToken({
				id: 3,
				name: "开心",
				url: "",
				text_content: "(・ω・)",
				meta: { type: 4 },
			}),
		).toBe("(・ω・)");
	});
	it("为自定义表情追加 ID", () => {
		expect(
			toEmojiToken({
				id: -1,
				name: "mycat",
				url: "/mycat.png",
				custom_emoji_id: "emoji-1",
				relation: "owned",
			}),
		).toBe("[mycat:emoji-1]");
	});

	it("保留已带方括号的系统表情名称", () => {
		expect(toEmojiToken({ id: 1, name: "[doge]", url: "/doge.png" })).toBe("[doge]");
	});

	it("为普通系统表情名称补方括号", () => {
		expect(toEmojiToken({ id: 2, name: "doge", url: "/doge.png" })).toBe("[doge]");
	});
});

describe("defaultEmojiLegacyToken & emojiDisplayName", () => {
	it("内置默认表情展示短名并提供历史别名 token，非默认表情保持原名", () => {
		const builtin = {
			id: 790,
			name: "[默认_点赞]",
			url: "/emoji-defaults/1f44d.svg",
			meta: { alias: "点赞", size: 1 },
		};
		expect(emojiDisplayName(builtin)).toBe("点赞");
		expect(defaultEmojiLegacyToken(builtin)).toBe("[点赞]");

		const bilibili = {
			id: 62,
			name: "[小电视_赞]",
			url: "/uploads/emojis/tv.png",
			meta: { alias: "赞" },
		};
		expect(emojiDisplayName(bilibili)).toBe("小电视_赞");
		expect(defaultEmojiLegacyToken(bilibili)).toBeUndefined();
	});
});
