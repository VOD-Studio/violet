import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiGetPaged: vi.fn() }));
vi.mock("@shared/api/request", async (original) => ({
	...(await original<typeof import("@shared/api/request")>()),
	...request,
}));

import { useChatConversations } from "../queries";

const page = (ids: string[], next?: string) => ({
	data: ids.map((id) => ({ id })),
	pagination: { has_more: Boolean(next), next_cursor: next },
});

beforeEach(() => request.apiGetPaged.mockReset());

function renderConversations() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const { result } = renderHook(() => useChatConversations(), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={client}>{children}</QueryClientProvider>
		),
	});
	return { result, ids: () => result.current.data?.data.map(({ id }) => id) };
}

it("把每一页都取回来，跨页重复的会话只留一个", async () => {
	request.apiGetPaged
		.mockResolvedValueOnce(page(["a", "b"], "next"))
		.mockResolvedValueOnce(page(["b", "c"]));
	const { ids } = renderConversations();
	await waitFor(() => expect(ids()).toEqual(["a", "b", "c"]));
	expect(request.apiGetPaged.mock.calls.map(([, config]) => config.params.cursor)).toEqual([
		undefined,
		"next",
	]);
});

it("后面的页取失败时留下已取到的，其余沿用上次的", async () => {
	request.apiGetPaged
		.mockResolvedValueOnce(page(["a"], "next"))
		.mockResolvedValueOnce(page(["b"]))
		.mockResolvedValueOnce(page(["c", "a"], "next"))
		.mockRejectedValueOnce(new Error("断网"));
	const { result, ids } = renderConversations();
	await waitFor(() => expect(ids()).toEqual(["a", "b"]));
	await act(async () => {
		await result.current.refetch();
	});
	await waitFor(() => expect(ids()).toEqual(["c", "a", "b"]));
	expect(result.current.isError).toBe(false);
});
