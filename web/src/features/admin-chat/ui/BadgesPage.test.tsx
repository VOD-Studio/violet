import { apiDelete, apiGet, apiGetPaged, apiPost } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BadgesPage } from "./BadgesPage";

vi.mock("@shared/api/request", () => ({
	apiGet: vi.fn(),
	apiPost: vi.fn(),
	apiPatch: vi.fn(),
	apiPut: vi.fn(),
	apiGetPaged: vi.fn(),
	apiDelete: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./ChatAdminPage", () => ({
	SHEET: "",
	AdminNote: ({ title }: { title: string }) => <div>{title}</div>,
	ChatAdminPage: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const people = [
	{ id: "u1", username: "lin", display_name: "小林" },
	{ id: "u2", username: "mu", display_name: "木木" },
];
let grants: { badge_id: string; awarded_at: string }[];

beforeEach(() => {
	vi.clearAllMocks();
	grants = [{ badge_id: "autumn-story", awarded_at: "2026-01-01T00:00:00Z" }];
	vi.mocked(apiGetPaged).mockResolvedValue({ data: people } as never);
	vi.mocked(apiGet).mockImplementation(async (path) =>
		String(path).includes("grants") ? grants : {},
	);
	vi.mocked(apiPost).mockResolvedValue({});
	vi.mocked(apiDelete).mockResolvedValue({});
});
afterEach(cleanup);

it("点一下给，已有的再点收回，提示里能撤销", async () => {
	const onSelect = vi.fn();
	render(
		<QueryClientProvider client={new QueryClient()}>
			<BadgesPage onSelect={onSelect} />
		</QueryClientProvider>,
	);
	fireEvent.click(await screen.findByRole("button", { name: "相遇纪念", pressed: false }));
	await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
	expect(apiPost).toHaveBeenCalledOnce();

	const options = vi.mocked(toast.success).mock.calls[0][1] as unknown as {
		action: { onClick: () => void };
	};
	options.action.onClick();
	await waitFor(() => expect(apiDelete).toHaveBeenCalledOnce());
	expect(String(vi.mocked(apiDelete).mock.calls[0][0])).toContain("u1/anniversary");

	const owned = screen.getByRole("button", { name: "秋日絮语", pressed: true });
	await waitFor(() => expect(owned.getAttribute("aria-disabled")).toBe("false"));
	fireEvent.click(owned);
	await waitFor(() => expect(apiDelete).toHaveBeenCalledTimes(2));

	fireEvent.click(screen.getByRole("button", { name: /木木/ }));
	expect(onSelect).toHaveBeenCalledWith("u2");
});
