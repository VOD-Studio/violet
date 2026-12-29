import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { ChatConversation, ChatUser } from "../../model/types";
import { ConversationRow } from "../ConversationIndex";

const user = (id: string, overrides: Partial<ChatUser> = {}): ChatUser => ({
	id,
	username: id,
	display_name: id,
	avatar_url: "",
	...overrides,
});

const direct = (peer: ChatUser, overrides: Partial<ChatConversation> = {}): ChatConversation => ({
	id: "c1",
	kind: "direct",
	title: "",
	owner: user("me"),
	members: [
		{
			user: user("me"),
			role: "owner",
			joined_at: "2026-11-14T00:00:00Z",
			is_muted: false,
			online: false,
			can_speak: true,
		},
		{
			user: peer,
			role: "member",
			joined_at: "2026-11-14T00:00:00Z",
			is_muted: false,
			online: false,
			can_speak: true,
		},
	],
	unread_count: 0,
	created_at: "2026-11-14T00:00:00Z",
	updated_at: "2026-11-14T00:00:00Z",
	...overrides,
});

function renderRow(conversation: ChatConversation) {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const view = render(
		<QueryClientProvider client={qc}>
			<ConversationRow
				active={false}
				conversation={conversation}
				currentUserID="me"
				onClick={() => {}}
			/>
		</QueryClientProvider>,
	);
	return {
		...view,
		rerenderRow: (next: ChatConversation) =>
			view.rerender(
				<QueryClientProvider client={qc}>
					<ConversationRow
						active={false}
						conversation={next}
						currentUserID="me"
						onClick={() => {}}
					/>
				</QueryClientProvider>,
			),
	};
}

afterEach(cleanup);

it("与角色的私信在名字旁标出“角色”，真人私信不标", () => {
	const { rerenderRow } = renderRow(
		direct(user("claude", { is_bot: true, display_name: "Claude" })),
	);
	expect(screen.getByText("角色")).toBeTruthy();
	rerenderRow(direct(user("momo", { display_name: "Momo" })));
	expect(screen.queryByText("角色")).toBeNull();
});

it("有未读提及消息时在会话摘要前高亮标出 [有人@我]", () => {
	const peer = user("momo", { display_name: "Momo" });
	const { rerenderRow } = renderRow(
		direct(peer, {
			kind: "room",
			title: "永无止境",
			unread_count: 3,
			unread_mention_count: 1,
		}),
	);
	expect(screen.getByText("[有人@我]")).toBeTruthy();
	expect(screen.getByRole("button", { name: /有人提及你/ })).toBeTruthy();

	rerenderRow(
		direct(peer, {
			kind: "room",
			title: "永无止境",
			unread_count: 3,
			unread_mention_count: 0,
		}),
	);
	expect(screen.queryByText("[有人@我]")).toBeNull();
});

it("选中的会话项固定为 selected，不随 hover 滑走", () => {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(
		<QueryClientProvider client={qc}>
			<ConversationRow
				active
				conversation={direct(user("momo", { display_name: "Momo" }))}
				currentUserID="me"
				onClick={() => {}}
			/>
		</QueryClientProvider>,
	);
	const button = screen.getByRole("button");
	expect(button.getAttribute("data-list-highlight-selected")).toBe("true");
	expect(button.getAttribute("data-list-highlight-active")).toBeNull();
});
