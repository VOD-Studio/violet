import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useChatPresenceStore } from "../../model/chat-presence-store";
import { useChatStreamStore } from "../../model/chat-stream-store";
import { useChatTypingStore } from "../../model/chat-typing-store";
import type { ChatConversation, ChatMember, ChatUser } from "../../model/types";
import { ConversationStatusLine } from "../ConversationStatusLine";

const user = (id: string, overrides: Partial<ChatUser> = {}): ChatUser => ({
	id,
	username: id,
	display_name: id,
	avatar_url: "",
	...overrides,
});

const member = (
	id: string,
	overrides: Partial<ChatMember> & { bot?: boolean } = {},
): ChatMember => ({
	user: user(id, { is_bot: overrides.bot }),
	role: "member",
	joined_at: "2026-11-14T00:00:00Z",
	is_muted: false,
	online: false,
	can_speak: true,
	...overrides,
});

const conversation = (kind: "room" | "direct"): ChatConversation => ({
	id: "c1",
	kind,
	title: kind === "room" ? "大厅" : "",
	owner: user("me"),
	unread_count: 0,
	created_at: "2026-11-14T00:00:00Z",
	updated_at: "2026-11-14T00:00:00Z",
});

beforeEach(() => {
	useChatPresenceStore.getState().reset();
	useChatStreamStore.getState().setStatus("idle");
});
afterEach(() => {
	cleanup();
	useChatStreamStore.getState().setStatus("idle");
	useChatTypingStore.getState().clearTyping("c1", "amy");
	useChatTypingStore.getState().clearTyping("c1", "bob");
	useChatTypingStore.getState().clearTyping("c1", "carol");
});

it("群聊显示在线人数与在场角色数，角色不计入在线", () => {
	render(
		<ConversationStatusLine
			conversation={conversation("room")}
			currentUserID="me"
			members={[
				member("me", { online: true, can_speak: true }),
				member("amy", { online: true, can_speak: true }),
				member("bob"),
				member("rua", { bot: true }),
				member("saber", { bot: true }),
			]}
		/>,
	);
	expect(screen.getByText("2 人在线 · 2 个角色在场")).toBeTruthy();
});

it("没有角色时不显示角色段，静音时追加已静音", () => {
	render(
		<ConversationStatusLine
			conversation={conversation("room")}
			currentUserID="me"
			members={[
				member("me", { online: true, can_speak: true, is_muted: true }),
				member("amy"),
			]}
		/>,
	);
	expect(screen.getByText("1 人在线 · 已静音")).toBeTruthy();
});

it("私信按对方状态显示在线或离线，对方是角色时显示角色", () => {
	const { rerender } = render(
		<ConversationStatusLine
			conversation={conversation("direct")}
			currentUserID="me"
			members={[
				member("me", { online: true, can_speak: true }),
				member("amy", { online: true, can_speak: true }),
			]}
		/>,
	);
	expect(screen.getByText("在线")).toBeTruthy();
	rerender(
		<ConversationStatusLine
			conversation={conversation("direct")}
			currentUserID="me"
			members={[member("me", { online: true, can_speak: true }), member("amy")]}
		/>,
	);
	expect(screen.getByText("离线")).toBeTruthy();
	rerender(
		<ConversationStatusLine
			conversation={conversation("direct")}
			currentUserID="me"
			members={[
				member("me", { online: true, can_speak: true }),
				member("rua", { bot: true }),
			]}
		/>,
	);
	expect(screen.getByText("角色")).toBeTruthy();
});

it("实时事件覆盖成员读模型里的在线状态", () => {
	render(
		<ConversationStatusLine
			conversation={conversation("room")}
			currentUserID="me"
			members={[member("me", { online: true, can_speak: true }), member("amy")]}
		/>,
	);
	expect(screen.getByText("1 人在线")).toBeTruthy();
	act(() => useChatPresenceStore.getState().setOnline("amy", true));
	expect(screen.getByText("2 人在线")).toBeTruthy();
});

it("当前用户自己总是在线：重连快照早于服务端登记连接时也不少算", () => {
	render(
		<ConversationStatusLine
			conversation={conversation("room")}
			currentUserID="me"
			members={[member("me"), member("amy", { online: true })]}
		/>,
	);
	expect(screen.getByText("2 人在线")).toBeTruthy();
});

it("有人输入时在顶栏副标题展示输入中状态，过期后恢复在线人数", () => {
	vi.useFakeTimers();
	try {
		render(
			<ConversationStatusLine
				conversation={conversation("room")}
				currentUserID="me"
				members={[
					member("me", { online: true }),
					member("amy"),
					member("bob"),
					member("carol"),
				]}
			/>,
		);
		expect(screen.getByText("1 人在线")).toBeTruthy();
		act(() => useChatTypingStore.getState().setTyping("c1", "amy"));
		expect(screen.getByRole("status").textContent).toBe("amy正在输入…");
		act(() => {
			useChatTypingStore.getState().setTyping("c1", "bob");
			useChatTypingStore.getState().setTyping("c1", "carol");
		});
		expect(screen.getByRole("status").textContent).toBe("amy、bob等 3 人正在输入…");
		act(() => vi.advanceTimersByTime(6000));
		expect(screen.getByText("1 人在线")).toBeTruthy();
	} finally {
		vi.useRealTimers();
	}
});

it("连接中立即提示，更新持续一会儿才提示", () => {
	vi.useFakeTimers();
	try {
		const line = (syncing: boolean) => (
			<ConversationStatusLine
				conversation={conversation("room")}
				currentUserID="me"
				members={[member("me", { online: true })]}
				syncing={syncing}
			/>
		);
		const { rerender } = render(line(false));
		act(() => useChatStreamStore.getState().setStatus("reconnecting"));
		expect(screen.getByText("连接中…")).toBeTruthy();
		act(() => useChatStreamStore.getState().setStatus("open"));

		rerender(line(true));
		act(() => vi.advanceTimersByTime(500));
		expect(screen.queryByText("更新中…")).toBeNull();
		rerender(line(false));
		act(() => vi.advanceTimersByTime(1000));
		rerender(line(true));
		expect(screen.queryByText("更新中…")).toBeNull();
		act(() => vi.advanceTimersByTime(800));
		expect(screen.getByText("更新中…")).toBeTruthy();
		rerender(line(false));
		expect(screen.queryByText("更新中…")).toBeNull();
	} finally {
		vi.useRealTimers();
	}
});
