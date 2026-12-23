import { ApiError } from "@shared/api/error";
import { useSessionStore } from "@shared/api/session";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MofuBot from "..";
import type { MofuBotWindow } from "../types";

const mocks = vi.hoisted(() => ({
	get: vi.fn(),
	post: vi.fn(),
	navigate: vi.fn(),
	switchAppearance: vi.fn(),
}));

vi.mock("@shared/api/request", () => ({ apiGet: mocks.get, apiPost: mocks.post }));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ navigate: mocks.navigate }) }));
vi.mock("next-themes", () => ({ useTheme: () => ({ resolvedTheme: "dark" }) }));
vi.mock("@features/appearance/hooks/useAppearanceSwitcher", () => ({
	useAppearanceSwitcher: () => ({ switchAppearance: mocks.switchAppearance }),
}));

const client = new QueryClient();

function mount(hidden = false) {
	return render(
		<QueryClientProvider client={client}>
			<MofuBot hidden={hidden} />
		</QueryClientProvider>,
	);
}

/** 模拟聊天窗口脚本加载完成，返回页面交给它的全部处理函数。 */
async function connect() {
	await waitFor(() => expect(document.querySelector("script[data-mofubot]")).not.toBeNull());
	const functions = new Map<string, (args: never) => unknown>();
	const bot = {
		identity: vi.fn(),
		confirm: vi.fn(),
		navigate: vi.fn(),
		refresh: vi.fn(),
		theme: vi.fn(),
		on: vi.fn((name: string, handler: (args: never) => unknown) => {
			functions.set(name, handler);
			return () => functions.delete(name);
		}),
	};
	window.MofuBot = bot as unknown as MofuBotWindow;
	act(() => {
		window.dispatchEvent(new CustomEvent("mofubot:ready", { detail: window.MofuBot }));
	});
	return { bot, functions };
}

beforeEach(() => {
	mocks.get.mockResolvedValue({ site_id: "site_1", script_url: "/mofubot/widget.js" });
	useSessionStore.setState({ sessionActive: false, sessionVersion: 0 });
});

afterEach(() => {
	cleanup();
	client.clear();
	vi.resetAllMocks();
	document.head.innerHTML = "";
	delete window.MofuBot;
});

it("没有启用时不加载脚本", async () => {
	mocks.get.mockResolvedValue(null);
	mount();
	await waitFor(() => expect(client.getQueryData(["mofubot", "embed"])).toBeNull());
	expect(document.querySelector("script")).toBeNull();
});

it("尚未连接时，过一会儿回到页面会重新查询", async () => {
	mocks.get.mockResolvedValueOnce(null);
	const now = vi.spyOn(Date, "now");
	mount();
	await waitFor(() => expect(client.getQueryData(["mofubot", "embed"])).toBeNull());
	now.mockReturnValue(Date.now() + 60_000);
	act(() => void window.dispatchEvent(new Event("visibilitychange")));
	await connect();
	expect(mocks.get).toHaveBeenCalledTimes(2);
	act(() => void window.dispatchEvent(new Event("visibilitychange")));
	expect(mocks.get).toHaveBeenCalledTimes(2);
	now.mockRestore();
});

it("重复挂载只加载一次脚本", async () => {
	mount();
	await connect();
	mount();
	const scripts = document.querySelectorAll<HTMLScriptElement>("script[data-mofubot]");
	expect(scripts).toHaveLength(1);
	expect(scripts[0].dataset.site).toBe("site_1");
	expect(scripts[0].getAttribute("src")).toBe("/mofubot/widget.js");
});

it("访客不请求身份，登录用户取得令牌，会话过期按访客处理", async () => {
	mount();
	const { bot } = await connect();
	const identity = bot.identity.mock.calls[0][0] as () => Promise<string | null>;
	await expect(identity()).resolves.toBeNull();
	expect(mocks.post).not.toHaveBeenCalled();

	act(() => useSessionStore.getState().markSessionActive());
	expect(bot.refresh).toHaveBeenCalledOnce();
	mocks.post.mockResolvedValueOnce({ token: "t" });
	await expect(identity()).resolves.toBe("t");
	mocks.post.mockRejectedValueOnce(
		new ApiError({ error: "unauthorized", message: "", status: 401 }),
	);
	await expect(identity()).resolves.toBeNull();
	mocks.post.mockRejectedValueOnce(new ApiError({ error: "x", message: "", status: 500 }));
	await expect(identity()).rejects.toThrow();
});

it("批准后刷新页面数据，取消时不刷新", async () => {
	mount();
	const { bot } = await connect();
	const invalidate = vi.spyOn(client, "invalidateQueries");
	const confirm = bot.confirm.mock.calls[0][0] as (id: string, ok: boolean) => Promise<void>;
	await confirm("a/b", false);
	expect(mocks.post).toHaveBeenCalledWith("/mofubot/confirmations/a%2Fb", { approve: false });
	expect(invalidate).not.toHaveBeenCalled();
	await confirm("c", true);
	expect(invalidate).toHaveBeenCalledOnce();
});

it("页面功能只打开站内地址，并同步明暗外观", async () => {
	mount();
	const { bot, functions } = await connect();
	expect(functions.get("open_page")?.({ path: "/blog" } as never)).toEqual({ opened: "/blog" });
	expect(mocks.navigate).toHaveBeenCalledWith({ href: "/blog" });
	expect(() => functions.get("open_page")?.({ path: "https://evil.test" } as never)).toThrow();
	functions.get("set_theme")?.({ mode: "light" } as never);
	expect(mocks.switchAppearance).toHaveBeenCalledWith("light");
	expect(bot.theme).toHaveBeenCalledWith("dark");
});
