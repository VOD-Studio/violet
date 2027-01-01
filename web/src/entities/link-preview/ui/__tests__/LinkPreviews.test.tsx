import { LinkPreviews } from "@entities/link-preview/ui/LinkPreviews";
import { ApiError } from "@shared/api/error";
import { apiPost } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@shared/api/request", () => ({
	apiPost: vi.fn(),
	ensureCSRFToken: vi.fn().mockResolvedValue(undefined),
}));

const readyURL = "https://example.com/article";
const blockedURL = "https://blocked.example.com/";
const card = {
	url: readyURL,
	title: "后台抓取完成的页面",
	description: "等待中的链接会直接出现卡片。",
	site_name: "Example",
	image_url: "",
};

function mountPreviews(urls: string[]) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
	const view = render(
		<QueryClientProvider client={client}>
			<StrictMode>
				<LinkPreviews urls={urls} />
				<LinkPreviews urls={[urls[0]]} />
			</StrictMode>
		</QueryClientProvider>,
	);
	return { ...view, client };
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.useFakeTimers();
});

afterEach(() => {
	cleanup();
	vi.clearAllTimers();
	vi.useRealTimers();
});

describe("链接预览异步回填", () => {
	it("共享同一链接的抓取状态，完成与拒绝读取后都停止轮询", async () => {
		vi.mocked(apiPost)
			.mockResolvedValueOnce({ cards: {}, pending: [readyURL, blockedURL], unavailable: [] })
			.mockResolvedValue({
				cards: { [readyURL]: card },
				pending: [],
				unavailable: [blockedURL],
			});
		const { client } = mountPreviews([readyURL, blockedURL]);
		await act(() => vi.advanceTimersByTimeAsync(50));
		expect(apiPost).toHaveBeenCalledTimes(1);
		await act(() => vi.advanceTimersByTimeAsync(2_050));
		expect(apiPost).toHaveBeenCalledTimes(2);
		expect(screen.getByText(blockedURL).closest("a")?.getAttribute("href")).toBe(blockedURL);
		expect(
			screen
				.getAllByRole("link", { name: new RegExp(card.title) })
				.map((link) => link.getAttribute("href")),
		).toEqual([readyURL, readyURL]);
		const settledRequests = vi.mocked(apiPost).mock.calls.length;
		await act(() => vi.advanceTimersByTimeAsync(10_000));
		expect(apiPost).toHaveBeenCalledTimes(settledRequests);
		client.clear();
	});

	it("相邻任务发起的链接预览合并查询，限流后按 Retry-After 恢复", async () => {
		vi.mocked(apiPost)
			.mockRejectedValueOnce(
				new ApiError({
					error: "RATE_LIMITED",
					message: "稍后再试",
					status: 429,
					retryAt: Date.now() + 3_000,
				}),
			)
			.mockResolvedValue({
				cards: { [readyURL]: card },
				pending: [],
				unavailable: [blockedURL],
			});
		const { client } = mountPreviews([readyURL]);
		await act(() => vi.advanceTimersByTimeAsync(5));
		render(
			<QueryClientProvider client={client}>
				<LinkPreviews urls={[`${blockedURL}#details`]} />
			</QueryClientProvider>,
		);
		await act(() => vi.advanceTimersByTimeAsync(2_990));
		expect(apiPost).toHaveBeenCalledTimes(1);
		expect(apiPost).toHaveBeenCalledWith("/link-cards/lookup", {
			urls: [readyURL, blockedURL],
		});
		expect(screen.queryByText(`${blockedURL}#details`)).toBeNull();
		await act(() => vi.advanceTimersByTimeAsync(100));
		expect(apiPost).toHaveBeenCalledTimes(2);
		expect(screen.getAllByText(card.title)).toHaveLength(2);
		const original = `${blockedURL}#details`;
		expect(screen.getByText(original).closest("a")?.getAttribute("href")).toBe(original);
		client.clear();
	});

	it("轮询途中失败就退回原链接，不一直显示加载", async () => {
		vi.mocked(apiPost)
			.mockResolvedValueOnce({ cards: {}, pending: [readyURL], unavailable: [] })
			.mockRejectedValue(new ApiError({ error: "INTERNAL", message: "出错了", status: 500 }));
		const { client, container } = mountPreviews([readyURL]);
		await act(() => vi.advanceTimersByTimeAsync(50));
		expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
		await act(() => vi.advanceTimersByTimeAsync(2_050));
		expect(container.querySelector('[aria-busy="true"]')).toBeNull();
		expect(screen.getAllByText(readyURL)[0].closest("a")?.getAttribute("href")).toBe(readyURL);
		client.clear();
	});

	it("离开页面后停止等待链接的查询", async () => {
		vi.mocked(apiPost).mockResolvedValue({ cards: {}, pending: [readyURL], unavailable: [] });
		const { unmount, client } = mountPreviews([readyURL]);
		await act(() => vi.advanceTimersByTimeAsync(50));
		unmount();
		await act(() => vi.advanceTimersByTimeAsync(10_000));
		expect(apiPost).toHaveBeenCalledTimes(1);
		client.clear();
	});
});
