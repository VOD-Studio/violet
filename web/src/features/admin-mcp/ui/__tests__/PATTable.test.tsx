import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@shared/api/request", () => ({
	apiGetPaged: vi.fn(),
	apiPost: vi.fn(),
	apiPatch: vi.fn(),
	apiDelete: vi.fn(),
}));

import type { PATDTO } from "@features/admin-mcp/model/types";
import { apiDelete, apiPost } from "@shared/api/request";
import type { DataTablePagination } from "@violet/ui";
import { PATTable } from "../PATTable";

const pagination: DataTablePagination = { page: 1, pageSize: 20, total: 1, onChange: vi.fn() };

function pat(overrides: Partial<PATDTO> = {}): PATDTO {
	return {
		id: "pat-1",
		name: "resume",
		scopes: ["resumes:read", "resumes:write"],
		created_at: "2026-12-06T09:18:00Z",
		interactive: true,
		token_viewable: true,
		...overrides,
	};
}

function renderTable(
	tokens: PATDTO[],
	callbacks?: { onReveal?: (t: PATDTO) => void; onDeleted?: (id: string) => void },
) {
	const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
	const onConnect = vi.fn();
	const onReveal = callbacks?.onReveal ?? vi.fn();
	const onEdit = vi.fn();
	const onDeleted = callbacks?.onDeleted ?? vi.fn();
	render(
		<QueryClientProvider client={qc}>
			<PATTable
				tokens={tokens}
				pagination={pagination}
				loading={false}
				onConnect={onConnect}
				onReveal={onReveal}
				onEdit={onEdit}
				onDeleted={onDeleted}
			/>
		</QueryClientProvider>,
	);
	return { qc, onConnect, onReveal, onEdit, onDeleted };
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(apiPost).mockResolvedValue(pat({ token: "violet_pat_revealed" }));
	vi.mocked(apiDelete).mockResolvedValue(null);
});

afterEach(() => cleanup());

describe("PATTable", () => {
	it("点击查看令牌调用 POST /admin/api-tokens/{id}/token、回传明文并清空 mutation 缓存", async () => {
		const { qc, onReveal } = renderTable([pat()]);
		fireEvent.click(screen.getByRole("button", { name: "查看令牌 resume" }));
		await waitFor(() => expect(apiPost).toHaveBeenCalledWith("/admin/api-tokens/pat-1/token"));
		await waitFor(() => expect(onReveal).toHaveBeenCalledOnce());
		expect(onReveal).toHaveBeenCalledWith(
			expect.objectContaining({ token: "violet_pat_revealed" }),
		);
		await waitFor(() => {
			const cached = JSON.stringify(
				qc
					.getMutationCache()
					.getAll()
					.map((m) => m.state.data),
			);
			expect(cached).not.toContain("violet_pat_revealed");
		});
	});

	it("查看请求在途时触发吊销，迟到的明文响应被丢弃且不滞留缓存", async () => {
		let resolveReveal!: (value: PATDTO) => void;
		vi.mocked(apiPost).mockImplementation(
			() =>
				new Promise<PATDTO>((resolve) => {
					resolveReveal = resolve;
				}),
		);
		const { qc, onReveal, onDeleted } = renderTable([pat()]);
		fireEvent.click(screen.getByRole("button", { name: "查看令牌 resume" }));
		fireEvent.click(screen.getByRole("button", { name: "吊销令牌 resume" }));
		await waitFor(() => expect(onDeleted).toHaveBeenCalledWith("pat-1"));

		resolveReveal(pat({ token: "violet_pat_stale" }));
		await waitFor(() => {
			const cached = JSON.stringify(
				qc
					.getMutationCache()
					.getAll()
					.map((m) => m.state.data),
			);
			expect(cached).not.toContain("violet_pat_stale");
		});
		expect(onReveal).not.toHaveBeenCalled();
	});

	it("历史未加密令牌（token_viewable=false）查看入口置灰且不发请求", () => {
		const { onReveal } = renderTable([
			pat({ id: "pat-old", name: "old", token_viewable: false }),
		]);
		const button = screen.getByRole("button", { name: "查看令牌 old" });
		expect(button.hasAttribute("disabled")).toBe(true);
		fireEvent.click(button);
		expect(apiPost).not.toHaveBeenCalled();
		expect(onReveal).not.toHaveBeenCalled();
	});

	it("吊销成功后调用 onDeleted 清理已展开的令牌上下文", async () => {
		const { onDeleted } = renderTable([pat()]);
		fireEvent.click(screen.getByRole("button", { name: "吊销令牌 resume" }));
		await waitFor(() => expect(apiDelete).toHaveBeenCalledWith("/admin/api-tokens/pat-1"));
		await waitFor(() => expect(onDeleted).toHaveBeenCalledWith("pat-1"));
	});

	it("后面一页的令牌吊销光了、前面还有时回到上一页", async () => {
		const onChange = vi.fn();
		const qc = new QueryClient();
		render(
			<QueryClientProvider client={qc}>
				<PATTable
					tokens={[]}
					pagination={{ page: 3, pageSize: 20, total: 40, onChange }}
					loading={false}
					onConnect={vi.fn()}
					onReveal={vi.fn()}
					onEdit={vi.fn()}
				/>
			</QueryClientProvider>,
		);
		await waitFor(() => expect(onChange).toHaveBeenCalledWith(2, 20));
		expect(screen.queryByText("还没有令牌")).toBeNull();
	});
});
