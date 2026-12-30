import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { ChatConversation, ChatUser } from "../../model/types";
import { ConversationIndex } from "../ConversationIndex";

const me: ChatUser = { id: "me", username: "me", display_name: "我", avatar_url: "" };

const conversation = (id: string, unread: number): ChatConversation => ({
	id,
	kind: "room",
	title: id,
	owner: me,
	members: [],
	unread_count: unread,
	created_at: "2026-11-14T00:00:00Z",
	updated_at: "2026-11-14T00:00:00Z",
});

afterEach(cleanup);

it("未读筛选只留有未读的会话，点开后变成已读也留在原处", () => {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const view = (selectedID: string | null, unread: number) => (
		<QueryClientProvider client={qc}>
			<ConversationIndex
				hostRef={createRef()}
				currentUser={me}
				conversations={[conversation("湖边", unread), conversation("山里", 0)]}
				currentUserID="me"
				loading={false}
				selectedID={selectedID}
				search=""
				appearanceOpen={false}
				onOpenAppearance={vi.fn()}
				showNew={false}
				onSearch={vi.fn()}
				onToggleNew={vi.fn()}
				onSelect={vi.fn()}
				onCreated={vi.fn()}
			/>
		</QueryClientProvider>
	);
	const { rerender } = render(view(null, 2));
	expect(screen.getByRole("button", { name: "山里" })).toBeTruthy();
	fireEvent.click(screen.getByRole("radio", { name: "未读" }));
	expect(screen.getByRole("button", { name: /^湖边/ })).toBeTruthy();
	expect(screen.queryByRole("button", { name: "山里" })).toBeNull();

	rerender(view("湖边", 0));
	expect(screen.getByRole("button", { name: "湖边" })).toBeTruthy();
	rerender(view("山里", 0));
	expect(screen.queryByRole("button", { name: "湖边" })).toBeNull();
});
