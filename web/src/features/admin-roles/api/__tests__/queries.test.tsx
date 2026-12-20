import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../client";
import { adminRolesKeys } from "../keys";
import { useEveryRole, useUpdateRolePermissions } from "../queries";

vi.mock("../client", () => ({ listRoles: vi.fn(), updateRolePermissions: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function wrapper(client: QueryClient) {
	return ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={client}>{children}</QueryClientProvider>
	);
}

describe("admin-roles 查询", () => {
	beforeEach(() => vi.mocked(api.listRoles).mockReset());

	it("授权对照逐页读完全部角色", async () => {
		vi.mocked(api.listRoles).mockImplementation(async (query) => ({
			data: [{ id: query?.page, name: `r${query?.page}` }],
			pagination: { page: query?.page, limit: 100, total: 2, total_pages: 2 },
		}));
		const { result } = renderHook(() => useEveryRole(), {
			wrapper: wrapper(new QueryClient()),
		});
		await waitFor(() => expect(result.current.data).toHaveLength(2));
		expect(api.listRoles).toHaveBeenCalledWith({ page: 2, limit: 100 });
	});

	it("保存角色权限后刷新角色列表", async () => {
		vi.mocked(api.updateRolePermissions).mockResolvedValue(undefined as never);
		const client = new QueryClient();
		const invalidate = vi.spyOn(client, "invalidateQueries");
		const { result } = renderHook(() => useUpdateRolePermissions(), {
			wrapper: wrapper(client),
		});
		await act(() =>
			result.current.mutateAsync({
				id: 3,
				data: { permission_codes: ["post:view"] } as never,
			}),
		);
		expect(invalidate).toHaveBeenCalledWith({ queryKey: adminRolesKeys.lists() });
	});
});
