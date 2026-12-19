import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@entities/media/ui/MediaPicker", async () => {
	const { StubMediaPicker } = await import("../../../admin-bots/__tests__/fixtures");
	return { MediaPicker: StubMediaPicker };
});
vi.mock("@shared/api/request", () => ({
	apiGet: vi.fn(),
	apiGetPaged: vi.fn(),
	apiPost: vi.fn(),
	apiPatch: vi.fn(),
	apiDelete: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import type { BotDTO } from "@features/admin-bots/model/types";
import { apiDelete, apiGet, apiGetPaged, apiPatch, apiPost } from "@shared/api/request";
import { BotPane, type RevealedBot } from "../BotPane";

function bot(overrides: Partial<BotDTO> = {}): BotDTO {
	return {
		id: "b1",
		user_id: "u1",
		username: "saber",
		name: "Saber",
		description: "陪你聊天",
		enabled: true,
		show_thinking: false,
		thinking_default_expanded: false,
		token_viewable: true,
		created_at: "2026-09-22T10:00:00Z",
		updated_at: "2026-09-22T10:00:00Z",
		...overrides,
	};
}

function renderPane(revealed: RevealedBot | null = null) {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(
		<QueryClientProvider client={qc}>
			<BotPane revealed={revealed} />
		</QueryClientProvider>,
	);
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(apiGetPaged).mockResolvedValue({
		data: [
			bot(),
			bot({ id: "b2", user_id: "u2", username: "rua", name: "Rua", enabled: false }),
		],
		pagination: { page: 1, limit: 100, total: 2 },
	} as never);
	vi.mocked(apiGet).mockImplementation(
		(url: string) =>
			Promise.resolve(
				url.endsWith("/b1/commands")
					? {
							revision: "abcdef1234",
							updated_at: "2026-12-01T00:00:00Z",
							commands: [
								{
									id: "song",
									path: ["song"],
									description: "点一首歌",
									arguments: [{ name: "关键词", type: "string", required: true }],
									scope: "conversation",
								},
							],
						}
					: { revision: "", updated_at: null, commands: [] },
			) as never,
	);
});
afterEach(cleanup);

describe("BotPane", () => {
	it("左列列出 Bot 与启停状态，右侧显示所选 Bot 的命令目录", async () => {
		renderPane();
		const list = await screen.findByRole("list", { name: "聊天 Bot" });
		expect(within(list).getByText("Saber")).toBeTruthy();
		expect(within(list).getByText("已停用")).toBeTruthy();
		const detail = screen.getByRole("region", { name: "Saber 详情" });
		expect(await within(detail).findByText("/song")).toBeTruthy();
		expect(within(detail).getByText("<关键词>")).toBeTruthy();
		expect(within(detail).getByText("点一首歌")).toBeTruthy();

		fireEvent.click(within(list).getByRole("button", { name: /Rua/ }));
		const other = screen.getByRole("region", { name: "Rua 详情" });
		expect(await within(other).findByText("这个 Bot 还没有发布命令目录。")).toBeTruthy();
	});

	it("思考展示开关只提交对应字段，关闭展示时默认展开不可用", async () => {
		vi.mocked(apiPatch).mockResolvedValue(bot());
		renderPane();
		const detail = await screen.findByRole("region", { name: "Saber 详情" });
		expect(within(detail).getByRole("switch", { name: "默认展开思考过程" })).toHaveProperty(
			"disabled",
			true,
		);
		fireEvent.click(within(detail).getByRole("switch", { name: "展示思考" }));
		await waitFor(() =>
			expect(apiPatch).toHaveBeenCalledWith("/admin/chat-bots/b1", { show_thinking: true }),
		);
	});

	it("查看 token 后显示凭据卡，吊销要先确认", async () => {
		vi.mocked(apiPost).mockResolvedValue(bot({ token: "violet_bot_secret" }));
		vi.mocked(apiDelete).mockResolvedValue(null);
		renderPane();
		const detail = await screen.findByRole("region", { name: "Saber 详情" });
		fireEvent.click(within(detail).getByRole("button", { name: "查看 token" }));
		expect(await screen.findByText("violet_bot_secret")).toBeTruthy();
		expect(apiPost).toHaveBeenCalledWith("/admin/chat-bots/b1/token");

		fireEvent.click(within(detail).getByRole("button", { name: "吊销 Bot" }));
		expect(apiDelete).not.toHaveBeenCalled();
		const dialog = await screen.findByRole("alertdialog");
		fireEvent.click(within(dialog).getByRole("button", { name: "吊销 Bot" }));
		await waitFor(() => expect(apiDelete).toHaveBeenCalledWith("/admin/chat-bots/b1"));
	});

	it("刚注册的 Bot 按返回的 ID 选中，同名旧 Bot 不会拿到新凭据", async () => {
		vi.mocked(apiGetPaged).mockResolvedValue({
			data: [
				bot({
					id: "b3",
					user_id: "u3",
					username: "saber2",
					created_at: "2026-12-01T00:00:00Z",
				}),
				bot(),
			],
			pagination: { page: 1, limit: 100, total: 2 },
		} as never);
		renderPane({ id: "b3", token: "violet_bot_new" });
		const list = await screen.findByRole("list", { name: "聊天 Bot" });
		const current = within(list)
			.getAllByRole("button")
			.find((b) => b.getAttribute("aria-current") === "true");
		expect(current?.textContent).toContain("@saber2");
		expect(await screen.findByText("violet_bot_new")).toBeTruthy();
	});

	it("超过一页时可翻到更早的 Bot", async () => {
		vi.mocked(apiGetPaged).mockResolvedValue({
			data: [bot()],
			pagination: { page: 1, limit: 100, total: 150 },
		} as never);
		renderPane();
		fireEvent.click(await screen.findByRole("button", { name: "第 2 页" }));
		await waitFor(() =>
			expect(apiGetPaged).toHaveBeenLastCalledWith(
				expect.any(String),
				expect.objectContaining({ params: expect.objectContaining({ page: 2 }) }),
			),
		);
	});

	it("命令目录读取失败时如实说明，不当成没有发布", async () => {
		vi.mocked(apiGet).mockRejectedValue(new Error("boom"));
		renderPane();
		const detail = await screen.findByRole("region", { name: "Saber 详情" });
		expect(await within(detail).findByText("命令目录读取失败，稍后再试。")).toBeTruthy();
		expect(within(detail).queryByText("这个 Bot 还没有发布命令目录。")).toBeNull();
	});

	it("关掉新凭据卡时通知上层清掉明文", async () => {
		const onRevealedDismiss = vi.fn();
		const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		render(
			<QueryClientProvider client={qc}>
				<BotPane
					revealed={{ id: "b1", token: "violet_bot_new" }}
					onRevealedDismiss={onRevealedDismiss}
				/>
			</QueryClientProvider>,
		);
		expect(await screen.findByText("violet_bot_new")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "完成" }));
		expect(onRevealedDismiss).toHaveBeenCalledTimes(1);
	});
});
