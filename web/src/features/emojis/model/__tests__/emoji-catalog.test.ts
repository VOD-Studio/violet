import type { EmojiGroup } from "@entities/emoji/model/types";
import { describe, expect, it } from "vitest";
import {
	createEmojiDirectory,
	getEmojiDensity,
	getEmojiGroupDensity,
	isStickerEmoji,
} from "../emoji-catalog";

describe("emoji-catalog 可拼接表情判定", () => {
	const groups: EmojiGroup[] = [
		{
			id: 6,
			name: "2025年度表情",
			source: "bilibili",
			sort_order: 6,
			is_enabled: true,
			type: 2,
			meta: { size: 1 },
			emojis: [
				{
					id: 1,
					name: "[25年度表情包_一]",
					url: "/uploads/emojis/cat-head.png",
					meta: { alias: "一", size: 2, type: 8 },
				},
				{
					id: 2,
					name: "[25年度表情包_猫]",
					url: "/uploads/emojis/cat-tail.png",
					meta: { alias: "猫", size: 2, type: 8 },
				},
			],
		},
		{
			id: 10,
			name: "自制拼接包",
			source: "custom",
			sort_order: 10,
			is_enabled: true,
			type: 2,
			meta: { size: 2, combinable: true },
			emojis: [
				{
					id: 101,
					name: "[拼图_左]",
					url: "/uploads/emojis/left.png",
					meta: { size: 2 },
				},
			],
		},
		{
			id: 11,
			name: "普通大贴纸",
			source: "bilibili",
			sort_order: 11,
			is_enabled: true,
			type: 2,
			meta: { size: 2, type: 2 },
			emojis: [
				{
					id: 201,
					name: "[大贴纸_好]",
					url: "/uploads/emojis/sticker.png",
					meta: { size: 2, type: 2 },
				},
			],
		},
	];

	it("B站 type=8 与显式 combinable 分组均不按贴纸即发，且归入小格密度", () => {
		const dir = createEmojiDirectory(groups, null);
		const [biliGroup, customCombinableGroup, stickerGroup] = dir.groups;

		expect(getEmojiGroupDensity(biliGroup)).toBe("small");
		expect(getEmojiGroupDensity(customCombinableGroup)).toBe("small");
		expect(getEmojiGroupDensity(stickerGroup)).toBe("large");

		const biliPiece = biliGroup.emojis[0];
		const customPiece = customCombinableGroup.emojis[0];
		const sticker = stickerGroup.emojis[0];

		expect(biliPiece.meta?.combinable).toBe(true);
		expect(customPiece.meta?.combinable).toBe(true);
		expect(isStickerEmoji(biliPiece)).toBe(false);
		expect(isStickerEmoji(customPiece)).toBe(false);
		expect(isStickerEmoji(sticker)).toBe(true);

		expect(getEmojiDensity(biliPiece)).toBe("small");
		expect(getEmojiDensity(customPiece)).toBe("small");
		expect(getEmojiDensity(sticker)).toBe("large");
	});
});
