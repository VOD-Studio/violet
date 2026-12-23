import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MofuBotConnection } from "../MofuBotConnection";

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), allowed: true }));
vi.mock("@shared/api/request", () => ({ apiGet: mocks.get, apiPost: mocks.post }));
vi.mock("@features/auth/hooks/usePermissions", () => ({ useHasPermission: () => mocks.allowed }));

let status: { chat_configured: boolean; site_model: string } | null;

function mount() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(
		<QueryClientProvider client={client}>
			<MofuBotConnection />
		</QueryClientProvider>,
	);
}

beforeEach(() => {
	mocks.allowed = true;
	status = { chat_configured: false, site_model: "deepseek-chat" };
	mocks.get.mockImplementation(async (path: string) =>
		path === "/mofubot" ? { site_id: "s", script_url: "/mofubot/widget.js" } : status,
	);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	mocks.get.mockReset();
	mocks.post.mockReset();
});

it("一键沿用网站的模型，完成后不再提示", async () => {
	mocks.post.mockImplementation(async () => {
		status = { chat_configured: true, site_model: "" };
	});
	mount();
	fireEvent.click(await screen.findByRole("button", { name: "沿用网站的模型" }));
	await waitFor(() => expect(screen.queryByText("还没有对话模型")).toBeNull());
	expect(mocks.post).toHaveBeenCalledExactlyOnceWith("/admin/mofubot/model");
});

it("打开后台时使用一次性地址，失败时关闭空白页", async () => {
	const tab = { opener: window, location: { replace: vi.fn() }, close: vi.fn() };
	vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
	mocks.post.mockResolvedValueOnce({ url: "/mofubot/admin/#login=abc" });
	mount();
	const button = await screen.findByRole("button", { name: "打开 MofuBot 后台" });
	fireEvent.click(button);
	await waitFor(() => expect(tab.location.replace).toHaveBeenCalled());
	expect(String(tab.location.replace.mock.calls[0][0])).toBe(
		`${window.location.origin}/mofubot/admin/#login=abc`,
	);
	expect(tab.opener).toBeNull();

	mocks.post.mockRejectedValueOnce(new Error("x"));
	await waitFor(() => expect(button).toHaveProperty("disabled", false));
	fireEvent.click(button);
	await waitFor(() => expect(tab.close).toHaveBeenCalledOnce());
});

it("没有系统管理权限时不读取配置，也不能进入后台", async () => {
	mocks.allowed = false;
	mount();
	await screen.findByText("进入 MofuBot 后台需要系统管理权限。");
	expect(screen.queryByRole("button")).toBeNull();
	expect(mocks.get).not.toHaveBeenCalledWith("/admin/mofubot");
});
