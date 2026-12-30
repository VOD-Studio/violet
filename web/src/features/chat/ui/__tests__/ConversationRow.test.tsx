import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ChatDraftProvider, useChatDraftField } from "../../hooks/use-chat-draft";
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

it("与灵伴的私信在名字旁标出“灵伴”，真人私信不标", () => {
	const { rerenderRow } = renderRow(
		direct(user("claude", { is_bot: true, display_name: "Claude" })),
	);
	expect(screen.getByText("灵伴")).toBeTruthy();
	rerenderRow(direct(user("momo", { display_name: "Momo" })));
	expect(screen.queryByText("灵伴")).toBeNull();
});

it("有未读提及消息时标出 @", () => {
	const peer = user("momo", { display_name: "Momo" });
	const { rerenderRow } = renderRow(
		direct(peer, {
			kind: "room",
			title: "永无止境",
			unread_count: 3,
			unread_mention_count: 1,
		}),
	);
	expect(screen.getByText("@")).toBeTruthy();
	expect(screen.getByRole("button", { name: /有人提及你/ })).toBeTruthy();

	rerenderRow(
		direct(peer, {
			kind: "room",
			title: "永无止境",
			unread_count: 3,
			unread_mention_count: 0,
		}),
	);
	expect(screen.queryByText("@")).toBeNull();
});

function DraftField({ conversationID }: { conversationID: string }) {
	const [content, setContent] = useChatDraftField(conversationID, "content");
	return (
		<input
			aria-label="草稿"
			value={content}
			onChange={(event) => setContent(event.target.value)}
		/>
	);
}

it("别的会话有没发出的文字时显示草稿，正在看的会话不显示", () => {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const view = (active: boolean) => (
		<QueryClientProvider client={qc}>
			<ChatDraftProvider>
				<DraftField conversationID="c1" />
				<ConversationRow
					active={active}
					conversation={direct(user("momo", { display_name: "Momo" }))}
					currentUserID="me"
				/>
			</ChatDraftProvider>
		</QueryClientProvider>
	);
	const { rerender } = render(view(false));
	expect(screen.queryByText("草稿：")).toBeNull();
	fireEvent.change(screen.getByLabelText("草稿"), { target: { value: "周六见" } });
	expect(screen.getByText("草稿：").parentElement?.textContent).toBe("草稿：周六见");
	rerender(view(true));
	expect(screen.queryByText("草稿：")).toBeNull();
	expect(screen.getByRole("button").getAttribute("aria-current")).toBe("true");
	rerender(view(false));
	fireEvent.change(screen.getByLabelText("草稿"), { target: { value: "" } });
	expect(screen.queryByText("草稿：")).toBeNull();
});
