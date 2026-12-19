import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const csrf = vi.hoisted(() => ({ token: "" }));
vi.mock("@shared/api/csrf", () => ({
	CSRF_HEADER: "X-CSRF-Token",
	getCSRFToken: () => csrf.token,
}));
vi.mock("@shared/api/request", () => ({
	apiGet: vi.fn(),
	apiPost: vi.fn(),
	apiPatch: vi.fn(),
	apiDelete: vi.fn(),
	apiPut: vi.fn(),
	apiGetPaged: vi.fn(),
}));

import { apiGet, apiPost } from "@shared/api/request";
import { useInvitePreview } from "../queries";

function wrapper({ children }: { children: ReactNode }) {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return createElement(QueryClientProvider, { client: qc }, children);
}

describe("useInvitePreview", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		csrf.token = "";
		vi.mocked(apiGet).mockImplementation(async () => {
			csrf.token = "fresh";
			return { csrf_token: "fresh" };
		});
		vi.mocked(apiPost).mockResolvedValue({ valid: true });
	});

	it("没有 CSRF cookie 时先取 token 再校验邀请", async () => {
		const order: string[] = [];
		vi.mocked(apiGet).mockImplementation(async (url: string) => {
			order.push(url);
			csrf.token = "fresh";
			return { csrf_token: "fresh" };
		});
		vi.mocked(apiPost).mockImplementation(async (url: string) => {
			order.push(url);
			return { valid: true };
		});
		const { result } = renderHook(() => useInvitePreview("tok"), { wrapper });
		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(order).toEqual(["/auth/csrf-token", "/auth/invites/preview"]);
	});

	it("已有 CSRF cookie 时直接校验", async () => {
		csrf.token = "existing";
		const { result } = renderHook(() => useInvitePreview("tok"), { wrapper });
		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(apiGet).not.toHaveBeenCalled();
		expect(apiPost).toHaveBeenCalledWith(
			"/auth/invites/preview",
			{ token: "tok" },
			{ __skipAuthDialog: true },
		);
	});
});
