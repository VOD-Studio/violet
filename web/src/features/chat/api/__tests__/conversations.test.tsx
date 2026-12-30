import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { fetchChatConversations } from "../client";
import { useChatConversations } from "../queries";

vi.mock("../client", async (original) => ({
	...(await original<typeof import("../client")>()),
	fetchChatConversations: vi.fn(),
}));

it("把每一页都取回来，跨页重复的会话只留一个", async () => {
	const page = (ids: string[], next?: string) => ({
		data: ids.map((id) => ({ id })),
		pagination: { has_more: Boolean(next), next_cursor: next },
	});
	const request = vi.mocked(fetchChatConversations) as unknown as ReturnType<typeof vi.fn>;
	request.mockResolvedValueOnce(page(["a", "b"], "next")).mockResolvedValueOnce(page(["b", "c"]));
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const { result } = renderHook(() => useChatConversations(), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={client}>{children}</QueryClientProvider>
		),
	});
	await waitFor(() => expect(result.current.isSuccess).toBe(true));
	expect(result.current.data?.data.map(({ id }) => id)).toEqual(["a", "b", "c"]);
	expect(request.mock.calls.map(([cursor]) => cursor)).toEqual([undefined, "next"]);
});
