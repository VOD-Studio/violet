import { apiGetPaged, apiPost } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InviteDTO } from "../../model/invite";
import { InviteDialog, inviteLink } from "../InviteDialog";

vi.mock("@/shared/api/request", () => ({
	apiGetPaged: vi.fn(),
	apiPost: vi.fn(),
	apiGet: vi.fn(),
}));
vi.mock("@shared/api/request", () => ({
	apiGetPaged: vi.fn(),
	apiPost: vi.fn(),
	apiGet: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

function invite(overrides: Partial<InviteDTO>): InviteDTO {
	return {
		id: "i1",
		role: "user",
		max_uses: null,
		used_count: 0,
		expires_at: "2026-12-26T00:00:00Z",
		revoked_at: null,
		status: "active",
		note: "",
		created_at: "2026-12-19T00:00:00Z",
		redemptions: [],
		...overrides,
	};
}

const writeText = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
	vi.clearAllMocks();
	Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(cleanup);

function renderDialog() {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(
		<QueryClientProvider client={qc}>
			<InviteDialog open onOpenChange={vi.fn()} />
		</QueryClientProvider>,
	);
}

describe("InviteDialog", () => {
	it("邀请链接指向注册页并带上令牌", () => {
		expect(inviteLink("AB CD", "https://violet.example")).toBe(
			"https://violet.example/register?invite=AB%20CD",
		);
	});

	it("按默认值生成链接并自动复制", async () => {
		vi.mocked(apiGetPaged).mockResolvedValue({ data: [], pagination: {} } as never);
		vi.mocked(apiPost).mockResolvedValue({ ...invite({}), token: "TOKEN123" });
		renderDialog();
		expect(await screen.findByText("还没有生成过邀请链接")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "生成并复制链接" }));
		await waitFor(() =>
			expect(apiPost).toHaveBeenCalledWith("/admin/invites", {
				role: "user",
				expires_in_days: 7,
				max_uses: undefined,
				note: undefined,
			}),
		);
		const link = `${window.location.origin}/register?invite=TOKEN123`;
		await waitFor(() => expect(writeText).toHaveBeenCalledWith(link));
		expect(toast.success).toHaveBeenCalledWith("已复制邀请链接", {
			description: "7 天内有效，注册后默认是读者",
		});
		expect(screen.getByLabelText("邀请链接")).toHaveProperty("value", link);
	});

	it("有效期越界时不提交", () => {
		vi.mocked(apiGetPaged).mockResolvedValue({ data: [], pagination: {} } as never);
		renderDialog();
		fireEvent.change(screen.getByLabelText("有效期（天）"), { target: { value: "120" } });
		expect(screen.getByText("有效期填 1 到 90 天")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "生成并复制链接" }));
		expect(apiPost).not.toHaveBeenCalled();
	});

	it("列出状态与注册的人，只有有效链接能撤销", async () => {
		vi.mocked(apiGetPaged).mockResolvedValue({
			data: [
				invite({
					id: "a",
					max_uses: 3,
					used_count: 1,
					note: "给小林",
					redemptions: [{ user_id: "u1", username: "lin", created_at: "" }],
				}),
				invite({ id: "b", status: "revoked", role: "author" }),
			],
			pagination: {},
		} as never);
		vi.mocked(apiPost).mockResolvedValue(null);
		renderDialog();

		const list = await screen.findByRole("list");
		const rows = within(list).getAllByRole("listitem");
		expect(within(rows[0]).getByText("有效")).toBeTruthy();
		expect(within(rows[0]).getByText(/已用 1 \/ 3 次/)).toBeTruthy();
		expect(within(rows[0]).getByText("注册的人：lin")).toBeTruthy();
		expect(within(rows[1]).getByText("已撤销")).toBeTruthy();
		expect(within(rows[1]).queryByRole("button", { name: "撤销" })).toBeNull();

		fireEvent.click(within(rows[0]).getByRole("button", { name: "撤销" }));
		fireEvent.click(await screen.findByRole("button", { name: "撤销" }));
		await waitFor(() => expect(apiPost).toHaveBeenCalledWith("/admin/invites/a/revoke"));
	});
});
