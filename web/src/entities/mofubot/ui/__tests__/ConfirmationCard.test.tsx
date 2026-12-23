import { ApiError } from "@shared/api/error";
import * as request from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmationCard } from "../ConfirmationCard";

function card(client = new QueryClient()) {
	return render(
		<QueryClientProvider client={client}>
			<ConfirmationCard id="c1" />
		</QueryClientProvider>,
	);
}

const pending = {
	id: "c1",
	title: "删除文章",
	details: [{ label: "对象", value: "文章：旧文" }],
	danger: true,
	expires_at: "2030-01-01T00:00:00Z",
};

describe("ConfirmationCard", () => {
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it("同意前显示操作对象，处理后显示结果，重新挂载仍然保留", async () => {
		const get = vi.spyOn(request, "apiGet").mockResolvedValue(pending);
		const post = vi
			.spyOn(request, "apiPost")
			.mockResolvedValue({ status: "error", message: "当前用户没有权限执行这个操作" });
		const client = new QueryClient();
		const view = card(client);
		expect(await screen.findByText("文章：旧文")).toBeTruthy();
		expect(screen.getByRole("status").textContent).toContain("很难撤销");
		fireEvent.click(screen.getByRole("button", { name: "同意" }));
		await screen.findByText("没有完成：当前用户没有权限执行这个操作");
		expect(post).toHaveBeenCalledWith("/mofubot/confirmations/c1", { approve: true });
		expect(screen.queryByRole("button")).toBeNull();

		view.unmount();
		card(client);
		expect(screen.getByRole("status").textContent).toContain("没有完成");
		expect(get).toHaveBeenCalledTimes(1);
	});

	it("到期后自动撤下按钮", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		try {
			vi.spyOn(request, "apiGet")
				.mockResolvedValueOnce({
					...pending,
					expires_at: new Date(Date.now() + 60_000).toISOString(),
				})
				.mockRejectedValue(new ApiError({ error: "NOT_FOUND", message: "x", status: 404 }));
			card();
			expect(await screen.findByRole("button", { name: "同意" })).toBeTruthy();
			await vi.advanceTimersByTimeAsync(61_000);
			expect(await screen.findByText("这次确认已处理或已过期")).toBeTruthy();
			expect(screen.queryByRole("button")).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});

	it("换账号后不显示上一个人的内容", async () => {
		vi.spyOn(request, "apiGet")
			.mockResolvedValueOnce(pending)
			.mockRejectedValue(new ApiError({ error: "FORBIDDEN", message: "x", status: 403 }));
		const client = new QueryClient();
		card(client);
		expect(await screen.findByText("文章：旧文")).toBeTruthy();
		await client.resetQueries({ predicate: (query) => query.meta?.viewerDependent === true });
		expect(await screen.findByText("只有提出要求的人可以确认")).toBeTruthy();
		expect(screen.queryByText("文章：旧文")).toBeNull();
	});

	it.each([
		[403, "只有提出要求的人可以确认"],
		[404, "这次确认已处理或已过期"],
	])("读取返回 %i 时不提供操作", async (status, text) => {
		vi.spyOn(request, "apiGet").mockRejectedValue(
			new ApiError({ error: "X", message: "x", status }),
		);
		card();
		expect(await screen.findByText(text)).toBeTruthy();
		expect(screen.queryByRole("button")).toBeNull();
	});

	it("在别处处理过时不再显示按钮", async () => {
		vi.spyOn(request, "apiGet").mockResolvedValue(pending);
		vi.spyOn(request, "apiPost").mockRejectedValue(
			new ApiError({ error: "NOT_FOUND", message: "已处理", status: 404 }),
		);
		card();
		fireEvent.click(await screen.findByRole("button", { name: "取消" }));
		await waitFor(() => expect(screen.getByText("这次确认已处理或已过期")).toBeTruthy());
	});
});
