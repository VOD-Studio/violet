import { apiPatch, apiPost } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChannelDialog } from "../ChannelDialog";

vi.mock("@shared/api/request", () => ({
	apiGet: vi.fn(),
	apiPost: vi.fn(),
	apiPatch: vi.fn(),
	apiGetPaged: vi.fn(),
	apiDelete: vi.fn(),
}));
vi.mock("@features/admin-bots/api/queries", () => ({
	useBots: () => ({
		isLoading: false,
		data: {
			data: [
				{ id: "b1", name: "Rua", enabled: true },
				{ id: "b2", name: "旧助手", enabled: false },
			],
		},
	}),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

function renderDialog(channel: Parameters<typeof ChannelDialog>[0]["channel"]) {
	const onOpenChange = vi.fn();
	render(
		<QueryClientProvider client={new QueryClient()}>
			<ChannelDialog open onOpenChange={onOpenChange} channel={channel} />
		</QueryClientProvider>,
	);
	return onOpenChange;
}

describe("ChannelDialog", () => {
	it("新建频道时提交名称、简介与勾选的 Bot", async () => {
		vi.mocked(apiPost).mockResolvedValue({});
		const onOpenChange = renderDialog(null);
		fireEvent.change(screen.getByLabelText("名称"), { target: { value: " 大厅 " } });
		fireEvent.change(screen.getByLabelText(/简介/), { target: { value: "随便聊" } });
		fireEvent.click(screen.getByLabelText("Rua"));
		expect(screen.getByText("（已停用）")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "创建" }));
		await waitFor(() =>
			expect(apiPost).toHaveBeenCalledWith("/admin/chat-channels", {
				title: "大厅",
				description: "随便聊",
				bot_ids: ["b1"],
			}),
		);
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
	});

	it("编辑时带出现有资料，取消勾选会移出 Bot", async () => {
		vi.mocked(apiPatch).mockResolvedValue({});
		renderDialog({
			id: "c1",
			title: "大厅",
			description: "",
			member_count: 3,
			joined: false,
			muted: false,
			archived_at: null,
			created_at: "",
			bots: [{ id: "b1", name: "Rua" }],
		});
		expect(screen.getByLabelText("名称")).toHaveProperty("value", "大厅");
		fireEvent.click(screen.getByLabelText("Rua"));
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() =>
			expect(apiPatch).toHaveBeenCalledWith("/admin/chat-channels/c1", {
				title: "大厅",
				description: "",
				bot_ids: [],
			}),
		);
	});
});
