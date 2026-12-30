import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { chatFileError, MAX_CHAT_FILE_BYTES } from "../../lib/chat-file";
import { resolveStandaloneChatMedia } from "../../lib/chat-media-layout";
import type { ChatMessage } from "../../model/types";
import { ChatFile } from "../ChatFile";
import { ConversationMessageSearch } from "../ConversationMessageSearch";
import { MessageReplyPreview } from "../MessageReplyPreview";

afterEach(cleanup);

const media = {
	id: "f",
	url: "/api/v1/chat/conversations/c/messages/m/files/f",
	mime_type: "application/pdf",
	size: 1536,
	name: "季度报告.pdf",
};
const sender = { id: "a", username: "alice", display_name: "Alice", avatar_url: "" };
const message: ChatMessage = {
	id: "m",
	conversation_id: "c",
	sender,
	type: "file",
	content: "请查收",
	media: [media],
	reactions: [],
	is_deleted: false,
	created_at: "2026-08-25T08:00:00Z",
};

it("文件卡片显示名称、类型和大小，点击按原名下载", () => {
	render(<ChatFile media={media} />);
	const link = screen.getByRole("link", { name: "下载 季度报告.pdf" });
	expect(link.getAttribute("href")).toBe(media.url);
	expect(link.getAttribute("download")).toBe("季度报告.pdf");
	expect(link.textContent).toBe("PDF季度报告.pdf1.5 KB");
});

it("还没发出去的文件只显示信息，不能下载", () => {
	render(<ChatFile media={{ ...media, url: "blob:local" }} />);
	expect(screen.queryByRole("link")).toBeNull();
	expect(screen.getByTitle("季度报告.pdf")).toBeTruthy();
});

it("上传时写出进度，失败时说明没传上去", () => {
	const local = { ...media, url: "blob:local" };
	const { rerender } = render(
		<ChatFile media={local} sending={{ status: "uploading", progress: 40 }} />,
	);
	expect(screen.getByText("正在上传 40%")).toBeTruthy();
	rerender(<ChatFile media={local} sending={{ status: "failed", progress: 40 }} />);
	expect(screen.getByText("没传上去")).toBeTruthy();
});

it("文件消息以卡片呈现，说明附在下方，删除后不再显示", () => {
	expect(resolveStandaloneChatMedia(message)).toEqual({ kind: "file", media, caption: "请查收" });
	expect(resolveStandaloneChatMedia({ ...message, is_deleted: true })).toBeNull();
});

it("引用没有说明的文件时显示文件名", () => {
	render(
		<MessageReplyPreview
			reference={{ id: "m", sender, type: "file", media, is_deleted: false }}
		/>,
	);
	expect(screen.getByText("季度报告.pdf")).toBeTruthy();
});

it("可以按文件名搜到文件消息，跳过已删除的", () => {
	const onSelect = vi.fn();
	render(
		<ConversationMessageSearch
			messages={[message, { ...message, id: "deleted", is_deleted: true }]}
			hasNextPage={false}
			loading={false}
			onLoadMore={() => {}}
			onSelect={onSelect}
			onClose={() => {}}
		/>,
	);
	fireEvent.change(screen.getByLabelText("搜索这个会话"), { target: { value: "报告.PDF" } });
	expect(onSelect).toHaveBeenCalledExactlyOnceWith(message.id);
	expect(screen.getByRole("status").textContent).toBe("1 / 1");
});

it("发送前检查类型和大小", () => {
	expect(chatFileError({ name: "a.PDF", size: 1 })).toBeUndefined();
	expect(chatFileError({ name: "a.html", size: 1 })).toContain("压缩成 zip");
	expect(chatFileError({ name: "README", size: 1 })).toContain("压缩成 zip");
	expect(chatFileError({ name: "a.pdf", size: 0 })).toBe("不能发送空文件");
	expect(chatFileError({ name: "a.pdf", size: MAX_CHAT_FILE_BYTES + 1 })).toContain("50MB");
});
