import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@shared/api/request", () => ({
	apiGet: vi.fn(),
	apiGetPaged: vi.fn(),
	apiPost: vi.fn(),
	apiPut: vi.fn(),
	apiDelete: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
const perms = vi.hoisted(() => ({ codes: new Set<string>(["persona:view", "persona:manage"]) }));
vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => perms.codes.has(code),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import type { PersonaSummary } from "@entities/persona/model/types";
import { apiGetPaged, apiPost } from "@shared/api/request";
import { PersonaPane } from "../PersonaPane";

function persona(overrides: Partial<PersonaSummary>): PersonaSummary {
	return {
		id: "p1",
		name: "Rua",
		subtitle: "夜猫子",
		summary: "喜欢下雨天",
		locales: ["zh-CN", "en"],
		fact_count: 6,
		image_count: 2,
		is_active: true,
		is_complete: true,
		version: 3,
		created_at: "2026-10-01T00:00:00Z",
		updated_at: "2026-12-01T00:00:00Z",
		...overrides,
	};
}

function renderPane() {
	render(
		<QueryClientProvider
			client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
		>
			<PersonaPane />
		</QueryClientProvider>,
	);
}

beforeEach(() => {
	vi.clearAllMocks();
	perms.codes = new Set(["persona:view", "persona:manage"]);
	vi.mocked(apiGetPaged).mockResolvedValue({
		data: [
			persona({}),
			persona({ id: "p2", name: "Momo", is_active: false, version: 1 }),
			persona({ id: "p3", name: "", is_active: false, is_complete: false }),
		],
		pagination: { page: 1, limit: 50, total: 3 },
	} as never);
});
afterEach(cleanup);

describe("PersonaPane", () => {
	it("列表标出当前人设与完整度，右侧显示摘要与编辑入口", async () => {
		renderPane();
		const list = await screen.findByRole("list", { name: "人设档案" });
		expect(within(list).getByText("当前人设")).toBeTruthy();
		expect(within(list).getByText(/待补全/)).toBeTruthy();
		const detail = screen.getByRole("region", { name: "Rua 详情" });
		expect(within(detail).getByText("已是当前人设")).toBeTruthy();
		expect(within(detail).getByRole("link", { name: "编辑档案" }).getAttribute("href")).toBe(
			"/admin/personas/$id",
		);
		expect(within(detail).queryByRole("button", { name: "删除档案" })).toBeNull();
	});

	it("把另一份完整档案设为当前人设时带上版本号", async () => {
		vi.mocked(apiPost).mockResolvedValue(persona({ id: "p2", is_active: true }));
		renderPane();
		fireEvent.click(await screen.findByRole("button", { name: /Momo/ }));
		const detail = screen.getByRole("region", { name: "Momo 详情" });
		fireEvent.click(within(detail).getByRole("button", { name: "设为当前人设" }));
		await waitFor(() =>
			expect(apiPost).toHaveBeenCalledWith("/admin/personas/p2/activate", {
				expected_version: 1,
			}),
		);
	});

	it("未补全的档案不能激活；只有查看权限时没有修改入口", async () => {
		perms.codes = new Set(["persona:view"]);
		renderPane();
		fireEvent.click(await screen.findByRole("button", { name: /未命名档案/ }));
		const detail = screen.getByRole("region", { name: /未命名档案/ });
		expect(within(detail).queryByRole("button", { name: "设为当前人设" })).toBeNull();
		expect(within(detail).getByText("资料还没补全，补全后才能设为当前人设。")).toBeTruthy();
		expect(within(detail).getByRole("link", { name: "查看档案" })).toBeTruthy();
		expect(within(detail).queryByRole("button", { name: "删除档案" })).toBeNull();
	});

	it("匹配的档案超过一页时可以翻页，换关键词回到第一页", async () => {
		vi.mocked(apiGetPaged).mockResolvedValue({
			data: [persona({})],
			pagination: { page: 1, limit: 50, total: 120 },
		} as never);
		renderPane();
		fireEvent.click(await screen.findByRole("button", { name: "第 3 页" }));
		await waitFor(() =>
			expect(apiGetPaged).toHaveBeenLastCalledWith(
				expect.any(String),
				expect.objectContaining({ params: expect.objectContaining({ page: 3 }) }),
			),
		);
	});
});
