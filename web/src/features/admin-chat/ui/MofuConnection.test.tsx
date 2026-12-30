import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MofuConnection } from "./MofuConnection";

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), allowed: true }));
vi.mock("@shared/api/request", () => ({ apiGet: mocks.get, apiPost: mocks.post }));
vi.mock("@features/auth/hooks/usePermissions", () => ({ useHasPermission: () => mocks.allowed }));

let status: { chat_configured: boolean; site_model: string } | null;

function mount() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(
		<QueryClientProvider client={client}>
			<MofuConnection scriptURL="/mofubot/widget.js" />
		</QueryClientProvider>,
	);
}

beforeEach(() => {
	mocks.allowed = true;
	status = { chat_configured: false, site_model: "deepseek-chat" };
	mocks.get.mockImplementation(async (path: string) =>
		path === "/admin/mofubot" ? status : { name: "Mofu", avatar_url: "" },
	);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	mocks.get.mockReset();
	mocks.post.mockReset();
});

it("一键用上网站的模型，完成后不再提示", async () => {
	mocks.post.mockImplementation(async () => {
		status = { chat_configured: true, site_model: "" };
	});
	mount();
	fireEvent.click(await screen.findByRole("button", { name: "用网站的模型" }));
	await waitFor(() => expect(screen.queryByText("连上了，还不会说话")).toBeNull());
	expect(mocks.post).toHaveBeenCalledExactlyOnceWith("/admin/mofubot/model");
});

it("点击时就打开后台，再交给它一次性登录码，失败时关闭", async () => {
	const tab = { opener: window, location: { replace: vi.fn() }, close: vi.fn() };
	const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
	let issue = (_: { url: string }) => {};
	mocks.post.mockReturnValueOnce(new Promise((resolve) => (issue = resolve)));
	mount();
	const button = await screen.findByRole("button", { name: /MofuBot 后台/ });
	fireEvent.click(button);
	await waitFor(() => expect(open).toHaveBeenCalledOnce());
	expect(String(open.mock.calls[0][0])).toBe(
		`${window.location.origin}/mofubot/admin/#login=wait`,
	);
	expect(tab.location.replace).not.toHaveBeenCalled();
	issue({ url: "/mofubot/admin/#login=abc" });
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
	await screen.findByText(/要有系统管理权限才能进/);
	expect(screen.queryByRole("button")).toBeNull();
	expect(mocks.get).not.toHaveBeenCalledWith("/admin/mofubot");
});
