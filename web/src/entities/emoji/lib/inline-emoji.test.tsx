import {
	type UseRichTextInputReturn,
	useRichTextInput,
} from "@shared/ui/rich-text-input/use-rich-text-input";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Emoji, EmojiGroup } from "../model/types";
import { toInlineEmoji, toInlineEmojis } from "./inline-emoji";

function insertEmoji(emoji: Emoji) {
	let controller: UseRichTextInputReturn;
	const onChange = vi.fn();
	function Editor() {
		controller = useRichTextInput({ value: "", onChange });
		return <div ref={controller.contentRef} contentEditable suppressContentEditableWarning />;
	}
	const view = render(<Editor />);
	act(() => controller.insertEmoji(toInlineEmoji(emoji)));
	return { ...view, onChange };
}

afterEach(() => {
	cleanup();
	window.getSelection()?.removeAllRanges();
});

it.each([
	{ gif: "https://example.com/smile.gif", expected: "https://example.com/smile.gif" },
	{ gif: "", expected: "https://example.com/smile.png" },
])("图片表情优先显示动图，空地址时使用静态图：$gif", ({ gif, expected }) => {
	const { container, onChange } = insertEmoji({
		id: 1,
		name: "[smile]",
		url: "https://example.com/smile.png",
		gif_url: gif,
	});
	expect(container.querySelector("img")?.getAttribute("src")).toBe(expected);
	expect(onChange).toHaveBeenLastCalledWith("[smile]");
});

it("颜文字忽略附带图片，保留带方括号的原文", () => {
	const { container, onChange } = insertEmoji({
		id: 2,
		name: "哭泣",
		url: "https://example.com/cry.png",
		gif_url: "https://example.com/cry.gif",
		text_content: "[T_T]",
		meta: { type: 4 },
	});
	expect(container.textContent).toBe("[T_T]");
	expect(container.querySelector("img")).toBeNull();
	expect(onChange).toHaveBeenLastCalledWith("[T_T]");
});

it("图片地址缺失时仍保留自定义表情身份，不把显示名写入正文", () => {
	const { onChange } = insertEmoji({
		id: 3,
		name: "招手",
		custom_emoji_id: "00000000-0000-0000-0000-000000000001",
		url: "",
	});
	expect(onChange).toHaveBeenLastCalledWith("[招手:00000000-0000-0000-0000-000000000001]");
});

it("toInlineEmojis 按分组排序保留先出现项，并为未冲突的内置默认表情补充历史短名", () => {
	const groups: EmojiGroup[] = [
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
			id: 2,
			name: "小黄脸",
			source: "bilibili",
			sort_order: 2,
			is_enabled: true,
			type: 2,
			emojis: [
				{ id: 62, name: "[点赞]", url: "/uploads/emojis/bili-like.png" },
				{ id: 63, name: "[重名]", url: "/uploads/emojis/first.png" },
			],
		},
		{
			id: 7,
			name: "喵",
			source: "bilibili",
			sort_order: 7,
			is_enabled: true,
			type: 2,
			emojis: [{ id: 458, name: "[重名]", url: "/uploads/emojis/second.png" }],
		},
	];
	const byToken = new Map(toInlineEmojis(groups).map((item) => [item.token, item.src]));
	expect(byToken.get("[默认_点赞]")).toBe("/emoji-defaults/1f44d.svg");
	expect(byToken.get("[点赞]")).toBe("/uploads/emojis/bili-like.png");
	expect(byToken.get("[默认_小丑]")).toBe("/emoji-defaults/1f921.svg");
	expect(byToken.get("[小丑]")).toBe("/emoji-defaults/1f921.svg");
	expect(byToken.get("[重名]")).toBe("/uploads/emojis/first.png");
});

it("可拼接表情（type=8 或分组 combinable=true）在编辑器内联渲染为无缝等高图片", () => {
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
					url: "/uploads/emojis/head.png",
					meta: { alias: "一", size: 2, type: 8 },
				},
				{
					id: 2,
					name: "[25年度表情包_起]",
					url: "/uploads/emojis/body.png",
					meta: { alias: "起", size: 2, type: 8 },
				},
			],
		},
		{
			id: 99,
			name: "自制拼接",
			source: "custom",
			sort_order: 99,
			is_enabled: true,
			type: 2,
			meta: { size: 2, combinable: true },
			emojis: [{ id: 3, name: "[拼_左]", url: "/uploads/emojis/left.png" }],
		},
	];
	const inline = toInlineEmojis(groups);
	expect(inline.every((item) => item.combinable === true)).toBe(true);

	const { container, onChange } = insertEmoji(groups[0].emojis[0]);
	const img = container.querySelector("img");
	expect(img?.dataset.emojiCombinable).toBe("true");
	expect(img?.className).toContain("h-10");
	expect(img?.className).toContain("w-auto");
	expect(onChange).toHaveBeenLastCalledWith("[25年度表情包_一]");
});
