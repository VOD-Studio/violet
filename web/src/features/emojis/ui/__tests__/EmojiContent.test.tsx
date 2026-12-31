import type { Emoji } from "@entities/emoji/model/types";
import { fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { EmojiContent } from "../EmojiContent";

const emoji = (patch: Partial<Emoji>): Emoji => ({
	id: 1,
	group_id: 1,
	name: "[酸了]",
	url: "/uploads/emojis/a.png",
	sort_order: 1,
	...patch,
});
const image = (node: React.ReactElement) => {
	const element = render(node).container.querySelector("img");
	if (!element) throw new Error("没有图片");
	return element;
};

it("按格子大小取缩图，缩图失败时换回原图", () => {
	const small = image(<EmojiContent emoji={emoji({})} />);
	expect(small.getAttribute("src")).toBe("/uploads/emojis/a.png?w=96&format=webp&quality=80");
	fireEvent.error(small);
	expect(small.getAttribute("src")).toBe("/uploads/emojis/a.png");
	const large = image(<EmojiContent emoji={emoji({})} size="large" />);
	expect(large.getAttribute("src")).toContain("w=160");
});

it("动图和站内自带的图不缩", () => {
	const gif = image(<EmojiContent emoji={emoji({ gif_url: "/uploads/emojis/a.gif" })} />);
	expect(gif.getAttribute("src")).toBe("/uploads/emojis/a.gif");
	const builtin = image(<EmojiContent emoji={emoji({ url: "/emoji-defaults/1f44d.svg" })} />);
	expect(builtin.getAttribute("src")).toBe("/emoji-defaults/1f44d.svg");
});
