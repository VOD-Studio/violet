import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const groups = [
	{
		id: 25,
		name: "默认表情",
		source: "system",
		sort_order: -100,
		is_enabled: true,
		type: 2,
		emojis: [
			{
				id: 790,
				name: "[默认_点赞]",
				url: "/emoji-defaults/1f44d.svg",
				meta: { alias: "点赞", size: 1 },
			},
			{
				id: 854,
				name: "[默认_小丑]",
				url: "/emoji-defaults/1f921.svg",
				meta: { alias: "小丑", size: 1 },
			},
		],
	},
	{
		id: 1,
		name: "小黄脸",
		source: "bilibili",
		sort_order: 2,
		is_enabled: true,
		type: 2,
		emojis: [
			{ id: 1, name: "doge", url: "/uploads/emojis/doge.png" },
			{ id: 62, name: "[点赞]", url: "/uploads/emojis/bili-like.png" },
			{
				id: 2,
				name: "[大会员专属身份表情包_撒花]",
				url: "/uploads/emojis/member.png",
				gif_url: "/uploads/emojis/member.gif",
				meta: { size: 2 },
			},
		],
	},
	{
		id: 7,
		name: "后序分组",
		source: "bilibili",
		sort_order: 7,
		is_enabled: true,
		type: 2,
		emojis: [{ id: 99, name: "[doge]", url: "/uploads/emojis/later-doge.png" }],
	},
	{
		id: 9,
		name: "季节",
		source: "custom",
		sort_order: 9,
		is_enabled: false,
		type: 2,
		emojis: [{ id: 120, name: "peach", url: "/uploads/emojis/peach.png", meta: { size: 2 } }],
	},
];
vi.mock("@features/emojis/api/queries", () => ({
	useEmojiCatalog: () => ({ data: groups, isLoading: false }),
}));

import { useEmojiEmoteMap } from "../use-emoji-emote-map";

afterEach(() => cleanup());

describe("useEmojiEmoteMap", () => {
	it("普通与已带方括号的系统表情都使用单层 token 作为 key", () => {
		const { result } = renderHook(() => useEmojiEmoteMap());

		expect(result.current["[doge]"]).toMatchObject({
			url: "/uploads/emojis/doge.png",
		});
		expect(result.current["[大会员专属身份表情包_撒花]"]).toEqual({
			url: "/uploads/emojis/member.png",
			gif_url: "/uploads/emojis/member.gif",
			size: 2,
		});
		expect(result.current).not.toHaveProperty("[[大会员专属身份表情包_撒花]]");
	});

	it("同名 token 按分组顺序保留先出现项，默认表情与小黄脸互不覆盖且兼容历史短名", () => {
		const { result } = renderHook(() => useEmojiEmoteMap());

		expect(result.current["[默认_点赞]"]?.url).toBe("/emoji-defaults/1f44d.svg");
		expect(result.current["[点赞]"]?.url).toBe("/uploads/emojis/bili-like.png");
		expect(result.current["[默认_小丑]"]?.url).toBe("/emoji-defaults/1f921.svg");
		expect(result.current["[小丑]"]?.url).toBe("/emoji-defaults/1f921.svg");
		expect(result.current["[doge]"]?.url).toBe("/uploads/emojis/doge.png");
	});

	it("停用分组的表情仍能在旧消息里显示", () => {
		const { result } = renderHook(() => useEmojiEmoteMap());
		expect(result.current["[peach]"]).toMatchObject({
			url: "/uploads/emojis/peach.png",
			size: 2,
		});
	});
});
