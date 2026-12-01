import { httpClient } from "@shared/api/http";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it } from "vitest";
import { useNavigationSummary } from "../navigation";

const originalAdapter = httpClient.defaults.adapter;
afterEach(() => {
	httpClient.defaults.adapter = originalAdapter;
});

it("切换角色或账号时不复用上一身份的私有草稿；无后台权限不请求", async () => {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	let calls = 0;
	httpClient.defaults.adapter = async (config) => {
		calls++;
		const data = {
			counts: {},
			pending: {},
			...(calls === 1 ? { draft: { id: "private-draft", title: "未公开手稿" } } : {}),
		};
		return { config, status: 200, statusText: "OK", headers: {}, data: { data } };
	};
	const { result, rerender, unmount } = renderHook(
		({ user, grants }) => useNavigationSummary("content", user, grants),
		{
			initialProps: { user: "editor", grants: ["*"] },
			wrapper: ({ children }: PropsWithChildren) => (
				<QueryClientProvider client={client}>{children}</QueryClientProvider>
			),
		},
	);
	await waitFor(() => expect(result.current.data?.draft?.title).toBe("未公开手稿"));
	rerender({ user: "editor", grants: ["admin:access", "series:view"] });
	expect(result.current.data).toBeUndefined();
	await waitFor(() => expect(result.current.isSuccess).toBe(true));
	expect(result.current.data?.draft).toBeUndefined();
	rerender({ user: "different-editor", grants: ["*"] });
	expect(result.current.data).toBeUndefined();
	await waitFor(() => expect(result.current.isSuccess).toBe(true));
	rerender({ user: "visitor", grants: [] });
	expect(result.current.fetchStatus).toBe("idle");
	expect(result.current.data).toBeUndefined();
	expect(calls).toBe(3);
	unmount();
	client.clear();
});
