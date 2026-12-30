import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiGetPaged: vi.fn() }));
vi.mock("@shared/api/request", async (original) => ({
	...(await original<typeof import("@shared/api/request")>()),
	...request,
}));

import { clearAuthCache } from "@features/auth/api/queries";
import { chatKeys } from "../keys";
import { useAllChatConversations } from "../queries";

const page = (ids: string[], next?: string) => ({
	data: ids.map((id) => ({ id })),
	pagination: { has_more: Boolean(next), next_cursor: next },
});

beforeEach(() => request.apiGetPaged.mockReset());

function renderConversations() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const { result, unmount } = renderHook(() => useAllChatConversations(), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={client}>{children}</QueryClientProvider>
		),
	});
	return { client, result, unmount, ids: () => result.current.data?.map(({ id }) => id) };
}

it("第一页先显示，其余的取到后接在后面，同一个会话以第一页为准", async () => {
	const rest = Promise.withResolvers<ReturnType<typeof page>>();
	request.apiGetPaged
		.mockResolvedValueOnce(page(["b", "a"], "next"))
		.mockResolvedValueOnce(page(["a", "b"], "next"))
		.mockReturnValueOnce(rest.promise);
	const { ids } = renderConversations();
	await waitFor(() => expect(ids()).toEqual(["b", "a"]));
	await waitFor(() => expect(request.apiGetPaged).toHaveBeenCalledTimes(3));
	rest.resolve(page(["b", "c"]));
	await waitFor(() => expect(ids()).toEqual(["b", "a", "c"]));
});

it("只有一页时不再取别的", async () => {
	request.apiGetPaged.mockResolvedValueOnce(page(["a"]));
	const { ids } = renderConversations();
	await waitFor(() => expect(ids()).toEqual(["a"]));
	expect(request.apiGetPaged).toHaveBeenCalledTimes(1);
});

it("后面某一页取失败时留下已取到的", async () => {
	request.apiGetPaged
		.mockResolvedValueOnce(page(["a"], "2"))
		.mockResolvedValueOnce(page(["a", "b"], "2"))
		.mockRejectedValueOnce(new Error("断网"));
	const { result, ids } = renderConversations();
	await waitFor(() => expect(request.apiGetPaged).toHaveBeenCalledTimes(3));
	await waitFor(() => expect(ids()).toEqual(["a", "b"]));
	expect(result.current.isError).toBe(false);
});

it("退出登录后不留下上一个账号的会话", async () => {
	request.apiGetPaged.mockResolvedValue(page(["a"], undefined));
	request.apiGetPaged.mockResolvedValueOnce(page(["a"], "2"));
	const { ids, client, unmount } = renderConversations();
	await waitFor(() => expect(request.apiGetPaged).toHaveBeenCalledTimes(2));
	await waitFor(() => expect(ids()).toEqual(["a"]));
	unmount();
	clearAuthCache(client);
	expect(client.getQueryCache().findAll({ queryKey: chatKeys.root })).toEqual([]);
});
