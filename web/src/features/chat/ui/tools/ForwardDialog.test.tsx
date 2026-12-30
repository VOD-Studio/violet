import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatConversation, ChatMember, ChatMessage, ChatUser } from "../../model/types";
import { ForwardDialog } from "./ForwardDialog";

const client = vi.hoisted(() => ({
	fetchChatConversations: vi.fn(),
	fetchChatContacts: vi.fn(),
	createChatConversation: vi.fn(),
	deleteChatMessage: vi.fn(),
}));
const forward = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("../../api/client", async (original) => ({
	...(await original<typeof import("../../api/client")>()),
	...client,
}));
vi.mock("../../api/message-tools", () => ({ forwardChatMessage: forward }));
vi.mock("sonner", () => ({ toast }));

const user = (id: string): ChatUser => ({
	id,
	username: id,
	display_name: `名字${id}`,
	avatar_url: "",
});
const member = (id: string, canSpeak = true): ChatMember => ({
	user: user(id),
	role: "member",
	joined_at: "",
	is_muted: false,
	online: false,
	can_speak: canSpeak,
});
const room = (id: string, members: ChatMember[]): ChatConversation => ({
	id,
	kind: "room",
	title: `群${id}`,
	owner: user("o"),
	members,
	unread_count: 0,
	created_at: "",
	updated_at: "",
});
const message: ChatMessage = {
	id: "m",
	conversation_id: "from",
	sender: user("a"),
	type: "text",
	content: "周六去湖边",
	reactions: [],
	is_deleted: false,
	created_at: "2026-12-30T08:00:00Z",
};
const page = <T,>(data: T[]) => ({ data, pagination: { has_more: false, next_cursor: null } });

beforeEach(() => {
	client.fetchChatConversations.mockResolvedValue(
		page([
			room("from", [member("me")]),
			room("1", [member("me")]),
			room("2", [member("me")]),
			room("muted", [member("me", false)]),
		]),
	);
	client.fetchChatContacts.mockResolvedValue(page([user("me"), user("z")]));
	client.createChatConversation.mockResolvedValue({ id: "dm-z" });
	client.deleteChatMessage.mockResolvedValue(null);
	forward.mockResolvedValue([{ id: "n1", conversation_id: "1" }]);
});
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

function open() {
	const onClose = vi.fn();
	render(
		<QueryClientProvider client={new QueryClient()}>
			<ForwardDialog message={message} currentUserID="me" onClose={onClose} />
		</QueryClientProvider>,
	);
	return onClose;
}

it("选几个会话一起发，不列出消息所在的会话，被禁言的不能选", async () => {
	const onClose = open();
	fireEvent.click(await screen.findByRole("button", { name: /群1/ }));
	expect(screen.queryByRole("button", { name: /群from/ })).toBeNull();
	expect(screen.getByRole("button", { name: /群muted.*被禁言/ }).hasAttribute("disabled")).toBe(
		true,
	);
	fireEvent.click(screen.getByRole("button", { name: /群2/ }));
	fireEvent.change(screen.getByLabelText("附一句话"), { target: { value: " 一起吗 " } });
	fireEvent.click(screen.getByRole("checkbox", { name: "带上来源" }));
	fireEvent.click(screen.getByRole("button", { name: "发给 2 个" }));
	await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
	expect(forward).toHaveBeenCalledExactlyOnceWith(
		message,
		{ conversation_ids: ["1", "2"], comment: "一起吗", with_source: false },
		expect.any(String),
	);
	const [text, { action }] = toast.success.mock.calls[0];
	expect(text).toBe("已转发给 群1、群2");
	action.onClick();
	expect(client.deleteChatMessage).toHaveBeenCalledWith("1", "n1");
});

it("搜到没聊过的人时先建私聊，发送失败重试不会再建", async () => {
	forward.mockRejectedValueOnce(new Error("断网了"));
	const onClose = open();
	fireEvent.change(screen.getByLabelText("搜会话和人"), { target: { value: "名字" } });
	fireEvent.click(await screen.findByRole("button", { name: "名字z" }));
	expect(screen.queryByRole("button", { name: "名字me" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "发送" }));
	await waitFor(() => expect(toast.error).toHaveBeenCalled());
	fireEvent.click(screen.getByRole("button", { name: "发送" }));
	await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
	expect(client.createChatConversation).toHaveBeenCalledOnce();
	expect(forward.mock.calls.map(([, input]) => input.conversation_ids)).toEqual([
		["dm-z"],
		["dm-z"],
	]);
});
