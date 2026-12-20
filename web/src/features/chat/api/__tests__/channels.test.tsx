import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiGetPaged: vi.fn() }));
vi.mock("@shared/api/request", () => request);

import { CHANNEL_DIRECTORY_REFRESH_MS, useChatChannels, useJoinChatChannel } from "../channels";
import { chatKeys } from "../keys";

function wrapperFor(qc: QueryClient) {
	return ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={qc}>{children}</QueryClientProvider>
	);
}

afterEach(() => {
	vi.useRealTimers();
	vi.clearAllMocks();
});

describe("公开频道目录", () => {
	it("目录开着时定时重新读取，未加入的人也能看到改名与归档", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		request.apiGet.mockResolvedValue([]);
		const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		renderHook(() => useChatChannels(), { wrapper: wrapperFor(qc) });
		await waitFor(() => expect(request.apiGet).toHaveBeenCalledTimes(1));

		await act(async () => {
			await vi.advanceTimersByTimeAsync(CHANNEL_DIRECTORY_REFRESH_MS + 10);
		});
		await waitFor(() => expect(request.apiGet).toHaveBeenCalledTimes(2));
	});

	it("加入失败时让目录重新读取", async () => {
		request.apiPost.mockRejectedValue(new Error("频道已归档"));
		const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		qc.setQueryData(chatKeys.channels(), []);
		const { result } = renderHook(() => useJoinChatChannel(), { wrapper: wrapperFor(qc) });

		await act(async () => {
			await result.current.mutateAsync("c1").catch(() => undefined);
		});

		expect(qc.getQueryState(chatKeys.channels())?.isInvalidated).toBe(true);
	});
});
