import { expect, it } from "vitest";
import type { ChatMessage } from "../model/types";
import { canForward, emojiToSave } from "./message-tools";

const message = (patch: Partial<ChatMessage> = {}): ChatMessage => ({
	id: "m",
	conversation_id: "c",
	sender: { id: "a", username: "a", display_name: "A", avatar_url: "" },
	type: "text",
	content: "你好",
	reactions: [],
	is_deleted: false,
	created_at: "",
	...patch,
});
const media = [{ id: "f", url: "/f.png", mime_type: "image/png", size: 1 }];

it("系统消息、已删除的和别的站点发来的图片不能转发", () => {
	expect(canForward(message())).toBe(true);
	expect(canForward(message({ type: "image", media }))).toBe(true);
	expect(canForward(message({ type: "system" }))).toBe(false);
	expect(canForward(message({ is_deleted: true }))).toBe(false);
	const remote = { ...message().sender, federation_id: "a@peer.example" };
	expect(canForward(message({ sender: remote }))).toBe(true);
	expect(canForward(message({ sender: remote, type: "image", media }))).toBe(false);
});

it("只有单独一个别人的自定义表情能收进自己的表情", () => {
	const custom_emote = {
		"[猫]": { url: "/cat.png", custom_emoji_id: "e1", relation: "none" as const },
	};
	expect(emojiToSave(message({ content: "[猫]", custom_emote }))).toBe("e1");
	expect(emojiToSave(message({ content: "看[猫]", custom_emote }))).toBeUndefined();
	const owned = { "[猫]": { ...custom_emote["[猫]"], relation: "owned" as const } };
	expect(emojiToSave(message({ content: "[猫]", custom_emote: owned }))).toBeUndefined();
});
