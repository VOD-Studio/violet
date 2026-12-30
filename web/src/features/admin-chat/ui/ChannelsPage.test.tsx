import type { ChatChannel } from "@features/chat/model/types";
import { apiGet, apiPatch, apiPost } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChannelsPage } from "./ChannelsPage";

vi.mock("@shared/api/request", () => ({
	apiGet: vi.fn(),
	apiPost: vi.fn(),
	apiPatch: vi.fn(),
	apiGetPaged: vi.fn(),
	apiDelete: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("./ChatAdminPage", async () => ({
	SHEET: "",
	AdminNote: ({ title, action }: { title: string; action?: ReactNode }) => (
		<div>
			{title}
			{action}
		</div>
	),
	ChatAdminPage: ({ action, children }: { action?: ReactNode; children: ReactNode }) => (
		<div>
			{action}
			{children}
		</div>
	),
}));

const channel: ChatChannel = {
	id: "c1",
	title: "大厅",
	description: "",
	member_count: 3,
	joined: false,
	muted: false,
	archived_at: null,
	created_at: "2026-03-12T00:00:00Z",
	bots: [{ id: "b2", name: "旧伙伴" }],
};
let channels: ChatChannel[];

beforeEach(() => {
	vi.clearAllMocks();
	channels = [];
	vi.mocked(apiGet).mockImplementation(async (path) =>
		path === "/admin/chat-channels" ? channels : [{ id: "b1", name: "Rua" }],
	);
	vi.mocked(apiPost).mockResolvedValue({});
	vi.mocked(apiPatch).mockResolvedValue({});
});
afterEach(cleanup);

function mount() {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<ChannelsPage />
		</QueryClientProvider>,
	);
}

describe("ChannelsPage", () => {
	it("就地新建：没有名称时说明原因，填好后带上简介和灵伴", async () => {
		mount();
		fireEvent.click(await screen.findByRole("button", { name: "新建频道" }));
		fireEvent.click(screen.getByRole("button", { name: "建好" }));
		expect(screen.getByRole("alert").textContent).toBe("起个名字再建");
		expect(apiPost).not.toHaveBeenCalled();

		fireEvent.change(screen.getByLabelText("名称"), { target: { value: " 大厅 " } });
		fireEvent.change(screen.getByLabelText("简介"), { target: { value: "随便聊" } });
		fireEvent.click(await screen.findByRole("checkbox", { name: "Rua" }));
		fireEvent.click(screen.getByRole("button", { name: "建好" }));
		await waitFor(() =>
			expect(apiPost).toHaveBeenCalledWith("/admin/chat-channels", {
				title: "大厅",
				description: "随便聊",
				bot_ids: ["b1"],
			}),
		);
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
	});

	it("编辑时带出现有资料，停用的灵伴仍可移出", async () => {
		channels = [channel];
		mount();
		fireEvent.click(await screen.findByRole("button", { name: "编辑 大厅" }));
		expect(screen.getByLabelText("名称")).toHaveProperty("value", "大厅");
		await screen.findByRole("checkbox", { name: "Rua" });
		fireEvent.click(screen.getByRole("checkbox", { name: /旧伙伴.*停用了/ }));
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() =>
			expect(apiPatch).toHaveBeenCalledWith("/admin/chat-channels/c1", {
				title: "大厅",
				description: "",
				bot_ids: [],
			}),
		);
	});

	it("归档先说明后果，归档的能恢复", async () => {
		channels = [channel, { ...channel, id: "c2", title: "旧屋", archived_at: "2026-04-01" }];
		mount();
		fireEvent.click(await screen.findByRole("button", { name: "编辑 大厅" }));
		fireEvent.click(screen.getByRole("button", { name: "归档" }));
		expect(apiPost).not.toHaveBeenCalled();
		expect(screen.getByRole("alert").textContent).toContain("以后可以恢复");
		fireEvent.click(screen.getByRole("button", { name: "归档" }));
		await waitFor(() =>
			expect(apiPost).toHaveBeenCalledWith("/admin/chat-channels/c1/archive"),
		);
		fireEvent.click(screen.getByRole("button", { name: "恢复" }));
		await waitFor(() =>
			expect(apiPost).toHaveBeenCalledWith("/admin/chat-channels/c2/unarchive"),
		);
	});
});
