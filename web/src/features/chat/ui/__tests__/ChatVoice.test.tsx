import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { resolveStandaloneChatMedia } from "../../lib/chat-media-layout";
import type { ChatMessage } from "../../model/types";
import { ChatVoice } from "../ChatVoice";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

it("开始播放时暂停其他语音，加载失败可重试", () => {
	const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
	const load = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
	const { container } = render(
		<>
			<ChatVoice url="/a.mp3" />
			<ChatVoice url="/b.mp3" />
		</>,
	);
	const [first, second] = container.querySelectorAll("audio");
	fireEvent.play(first);
	expect(pause.mock.instances).toEqual([second]);
	expect(screen.getByRole("button", { name: "暂停语音" })).toBeTruthy();

	fireEvent.error(second);
	fireEvent.click(screen.getByRole("button", { name: "重新加载语音" }));
	expect(load).toHaveBeenCalledOnce();
});

it("Bot 的语音也以播放条呈现，文字作为说明", () => {
	const media = { id: "v", url: "/a.mp3", mime_type: "audio/mpeg", size: 1 };
	const message: ChatMessage = {
		id: "m",
		conversation_id: "c",
		sender: { id: "b", username: "mofu", display_name: "Mofu", avatar_url: "", is_bot: true },
		type: "voice",
		content: "晚安",
		media: [media],
		reactions: [],
		is_deleted: false,
		created_at: "2026-08-25T08:00:00Z",
	};
	expect(resolveStandaloneChatMedia(message)).toEqual({ kind: "voice", media, caption: "晚安" });
	expect(resolveStandaloneChatMedia({ ...message, is_deleted: true })).toBeNull();
});
