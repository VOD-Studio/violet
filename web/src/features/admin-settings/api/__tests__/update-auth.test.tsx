import { settingsKeys as publicSettingsKeys } from "@features/settings/api/keys";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../client", () => ({
	updateAuth: vi.fn(async (body: Record<string, unknown>) => body),
}));

import { useUpdateAuth } from "../queries";

describe("useUpdateAuth", () => {
	it("保存后让公开设置重新读取，注册页拿到新的邀请注册开关", async () => {
		const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		qc.setQueryData(publicSettingsKeys.public(), { registration_invite_only: false });
		const wrapper = ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={qc}>{children}</QueryClientProvider>
		);
		const { result } = renderHook(useUpdateAuth, { wrapper });

		await act(() => result.current.mutateAsync({ registration_invite_only: true }));

		expect(qc.getQueryState(publicSettingsKeys.public())?.isInvalidated).toBe(true);
	});
});
