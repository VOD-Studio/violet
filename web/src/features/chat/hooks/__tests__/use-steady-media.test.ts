import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../model/types";
import { useSteadyMedia } from "../use-steady-media";

function message(id: string, url: string): ChatMessage {
	return {
		id,
		client_message_id: "key",
		conversation_id: "c_1",
		type: "image",
		sender: { id: "u_1", username: "me", display_name: "我", avatar_url: "" },
		content: `![img:${id}]`,
		media: [{ id, url, mime_type: "image/png", size: 1 }],
		reactions: [],
		is_deleted: false,
		created_at: "2026-01-01T00:00:00Z",
	};
}

afterEach(() => vi.unstubAllGlobals());

it("服务器上的图片载入之前继续显示本机预览", async () => {
	let loaded = () => {};
	vi.stubGlobal(
		"Image",
		class {
			src = "";
			decode = () =>
				new Promise<void>((resolve) => {
					loaded = resolve;
				});
		},
	);
	const local = message("local", "blob:preview");
	const remote = message("m_1", "/uploads/1.png");
	const { result, rerender } = renderHook((value: ChatMessage) => useSteadyMedia(value), {
		initialProps: local,
	});
	rerender(remote);
	expect(result.current).toMatchObject({
		id: "m_1",
		content: local.content,
		media: local.media,
	});
	await act(async () => loaded());
	expect(result.current).toBe(remote);
});

it("撤回的消息立刻更新", () => {
	const { result, rerender } = renderHook((value: ChatMessage) => useSteadyMedia(value), {
		initialProps: message("local", "blob:preview"),
	});
	const removed = { ...message("m_1", "/uploads/1.png"), is_deleted: true };
	rerender(removed);
	expect(result.current).toBe(removed);
});
