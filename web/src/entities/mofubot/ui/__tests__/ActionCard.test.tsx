import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MofuBotActionCard } from "../../api/actions";
import { ActionCard } from "../ActionCard";

const apiMocks = vi.hoisted(() => ({
	get: vi.fn(),
	post: vi.fn(),
}));

vi.mock("@shared/api/request", () => ({
	apiGet: apiMocks.get,
	apiPost: apiMocks.post,
}));

const sendCard = (over: Partial<MofuBotActionCard> = {}): MofuBotActionCard => ({
	id: "0123456789abcdef0123456789abcdef",
	kind: "pick_send",
	title: "选择要发送消息的群",
	description: "选择一个群聊并确认内容，将由机器人发送到该群",
	options: [
		{ id: "r1", label: "永无止境", badge: "跨站 · peer.example", meta: "站长" },
		{ id: "r2", label: "测试群", badge: "本站群", meta: "群主" },
	],
	message: "晚上八点开会",
	needs_message: true,
	submit_text: "发送到选中群",
	expires_at: "2999-01-01T00:00:00Z",
	...over,
});

function renderCard(id = "0123456789abcdef0123456789abcdef") {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(
		<QueryClientProvider client={client}>
			<ActionCard id={id} />
		</QueryClientProvider>,
	);
}

beforeEach(() => {
	apiMocks.get.mockReset();
	apiMocks.post.mockReset();
});
afterEach(cleanup);

describe("ActionCard", () => {
	it("列出所有可选群聊，选择后提交并展示完成态", async () => {
		const card = sendCard();
		apiMocks.get.mockResolvedValueOnce(card);
		apiMocks.post.mockResolvedValueOnce({
			...card,
			result: { status: "ok", message: "已发送到「永无止境」", at: "2026-12-29T14:00:00Z" },
		});

		renderCard(card.id);
		await waitFor(() => expect(screen.getByText("永无止境")).toBeTruthy());
		expect(screen.getByText("测试群")).toBeTruthy();

		const submitBtn = screen.getByRole("button", { name: "发送到选中群" });
		expect((submitBtn as HTMLButtonElement).disabled).toBe(true);

		fireEvent.click(screen.getByRole("radio", { name: /永无止境/ }));
		expect((submitBtn as HTMLButtonElement).disabled).toBe(false);

		fireEvent.click(submitBtn);
		await waitFor(() =>
			expect(apiMocks.post).toHaveBeenCalledWith(`/mofubot/actions/${card.id}`, {
				option_id: "r1",
				message: "晚上八点开会",
				triggers: undefined,
			}),
		);
		await waitFor(() => expect(screen.getByText("已发送到「永无止境」")).toBeTruthy());
	});

	it("支持守护任务卡片勾选触发器并提交", async () => {
		const card = sendCard({
			kind: "pick_task",
			title: "设置群自动守护任务",
			needs_message: false,
			message: "",
			default_option: "r1",
			triggers: ["on_muted", "on_kicked"],
			submit_text: "创建守护任务",
		});
		apiMocks.get.mockResolvedValueOnce(card);
		apiMocks.post.mockResolvedValueOnce({
			...card,
			result: {
				status: "ok",
				message: "已为「永无止境」开启：被禁言自动解禁",
				at: "2026-12-29T14:00:00Z",
			},
		});

		renderCard(card.id);
		await waitFor(() => expect(screen.getByText("被禁言时自动解禁")).toBeTruthy());

		// 取消“被踢出时自动邀请回群”，只保留“被禁言时自动解禁”。
		fireEvent.click(screen.getByRole("checkbox", { name: /被踢出时自动邀请回群/ }));
		fireEvent.click(screen.getByRole("button", { name: "创建守护任务" }));

		await waitFor(() =>
			expect(apiMocks.post).toHaveBeenCalledWith(`/mofubot/actions/${card.id}`, {
				option_id: "r1",
				message: undefined,
				triggers: ["on_muted"],
			}),
		);
	});
});
